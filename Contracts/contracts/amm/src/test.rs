#![cfg(test)]

use shared::circuit_breaker::CircuitBreakerConfig;
use shared::governance::ProposalStatus;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
    vec, Address, Env,
};
use crate::{
    AmmContract, AmmContractClient, PoolKey,
    fees::{
        record_price_sample, FEE_TIER_HIGH, FEE_TIER_LOW, FEE_TIER_MID,
        MAX_FEE_TIER_BPS, MIN_FEE_TIER_BPS,
    },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

fn default_cb() -> CircuitBreakerConfig {
    CircuitBreakerConfig {
        max_volume_per_period: 1_000_000_000i128,
        max_tx_count_per_period: 1000u64,
        period_duration: 3600u64,
    }
}

fn setup(env: &Env) -> (AmmContractClient<'_>, Address, Address, Address) {
    let id = env.register_contract(None, AmmContract);
    let client = AmmContractClient::new(env, &id);
    let admin = Address::generate(env);
    let approver = Address::generate(env);
    let executor = Address::generate(env);
    env.mock_all_auths();
    client.init(&admin, &vec![env, approver.clone()], &executor, &default_cb());
    (client, admin, approver, executor)
}

/// Create real SAC token contracts; return (token_a, token_b).
fn make_tokens(env: &Env, admin: &Address) -> (Address, Address) {
    let ta = env.register_stellar_asset_contract(admin.clone());
    let tb = env.register_stellar_asset_contract(admin.clone());
    // Enforce canonical ordering so pool key is consistent
    if ta < tb { (ta, tb) } else { (tb, ta) }
}

/// Mint `amount` of both tokens to `recipient`.
fn mint(env: &Env, ta: &Address, tb: &Address, recipient: &Address, amount: i128) {
    StellarAssetClient::new(env, ta).mint(recipient, &amount);
    StellarAssetClient::new(env, tb).mint(recipient, &amount);
}

/// Create a pool and return (token_a, token_b).
fn make_pool(env: &Env, client: &AmmContractClient<'_>, admin: &Address) -> (Address, Address) {
    let (ta, tb) = make_tokens(env, admin);
    let init_sqrt: i128 = 1i128 << 64;
    client.create_pool(admin, &ta, &tb, &30u32, &init_sqrt);
    (ta, tb)
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[test]
fn test_init_success() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    let (_client, _, _, _) = setup(&env);
}

#[test]
fn test_double_init_fails() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, approver, executor) = setup(&env);
    let result = client.try_init(&admin, &vec![&env, approver], &executor, &default_cb());
    assert!(result.is_err());
}

#[test]
fn test_create_pool_success() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let pool = client.get_pool(&ta, &tb).unwrap();
    assert_eq!(pool.fee_tier, 30);
    assert_eq!(pool.dynamic_fee_bps, 30);
    assert_eq!(pool.liquidity, 0);
}

#[test]
fn test_create_pool_duplicate_fails() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let result = client.try_create_pool(&admin, &ta, &tb, &30u32, &(1i128 << 64));
    assert!(result.is_err());
}

#[test]
fn test_invalid_fee_tier_fails() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    let (client, admin, _, _) = setup(&env);

    for fee_tier in [MIN_FEE_TIER_BPS - 1, 99, MAX_FEE_TIER_BPS + 1, u32::MAX] {
        let (ta, tb) = make_tokens(&env, &admin);
        assert!(
            client
                .try_create_pool(&admin, &ta, &tb, &fee_tier, &(1i128 << 64))
                .is_err(),
            "fee tier {fee_tier} should be rejected"
        );
    }
}

#[test]
fn test_add_liquidity_in_range() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    let r = client.add_liquidity(
        &lp, &ta, &tb, &-512i32, &512i32,
        &1_000_000i128, &1_000_000i128, &0i128, &0i128,
    );
    assert!(r.liquidity > 0);
    assert!(r.position_id >= 1);
}

#[test]
fn test_invalid_tick_range_fails() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    let result = client.try_add_liquidity(
        &lp, &ta, &tb, &512i32, &-512i32,
        &1_000_000i128, &1_000_000i128, &0i128, &0i128,
    );
    assert!(result.is_err());
}

#[test]
fn test_get_position_after_add() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    let r = client.add_liquidity(
        &lp, &ta, &tb, &-512i32, &512i32,
        &1_000_000i128, &1_000_000i128, &0i128, &0i128,
    );
    let pos = client.get_position(&r.position_id).unwrap();
    assert_eq!(pos.tick_lower, -512);
    assert_eq!(pos.tick_upper, 512);
    assert_eq!(pos.owner, lp);
}

#[test]
fn test_get_lp_positions_by_owner() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    client.add_liquidity(&lp, &ta, &tb, &-512i32, &512i32, &500_000i128, &500_000i128, &0i128, &0i128);
    client.add_liquidity(&lp, &ta, &tb, &-1024i32, &1024i32, &500_000i128, &500_000i128, &0i128, &0i128);

    assert_eq!(client.get_lp_positions(&lp).len(), 2);
}

#[test]
fn test_remove_liquidity_full() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    let r = client.add_liquidity(&lp, &ta, &tb, &-512i32, &512i32, &1_000_000i128, &1_000_000i128, &0i128, &0i128);
    client.remove_liquidity(&lp, &r.position_id, &r.liquidity, &0i128, &0i128);
    assert!(client.get_position(&r.position_id).is_none());
}

#[test]
fn test_remove_liquidity_partial() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    let r = client.add_liquidity(&lp, &ta, &tb, &-512i32, &512i32, &1_000_000i128, &1_000_000i128, &0i128, &0i128);
    let half = r.liquidity / 2;
    client.remove_liquidity(&lp, &r.position_id, &half, &0i128, &0i128);
    let pos = client.get_position(&r.position_id).unwrap();
    assert_eq!(pos.liquidity, r.liquidity - half);
}

#[test]
fn test_remove_liquidity_wrong_owner_fails() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    let intruder = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    let r = client.add_liquidity(&lp, &ta, &tb, &-512i32, &512i32, &1_000_000i128, &1_000_000i128, &0i128, &0i128);
    let result = client.try_remove_liquidity(&intruder, &r.position_id, &r.liquidity, &0i128, &0i128);
    assert!(result.is_err());
}

#[test]
fn test_estimate_il_at_entry_near_zero() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    let r = client.add_liquidity(&lp, &ta, &tb, &-512i32, &512i32, &1_000_000i128, &1_000_000i128, &0i128, &0i128);
    let il = client.estimate_il(&r.position_id);
    assert!(il.abs() < 100, "IL at entry should be < 100 bps, got {}", il);
}

#[test]
fn test_capital_efficiency_returns_valid_range() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    client.add_liquidity(&lp, &ta, &tb, &-512i32, &512i32, &1_000_000i128, &1_000_000i128, &0i128, &0i128);
    let eff = client.get_capital_efficiency(&ta, &tb);
    assert!(eff >= 0 && eff <= 10_000);
}

#[test]
fn test_update_dynamic_fee_no_history_stays_base() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    assert_eq!(client.update_dynamic_fee(&ta, &tb), 30);
}

#[test]
fn test_update_dynamic_fee_with_volatility() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 36_000);
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let pool_key = PoolKey { token_a: ta.clone(), token_b: tb.clone() };
    
    // Record fluctuating prices across periods to induce variance
    env.as_contract(&client.address, || {
        record_price_sample(&env, &pool_key, 1_000_000);
        record_price_sample(&env, &pool_key, 1_200_000);
        record_price_sample(&env, &pool_key, 900_000);
        record_price_sample(&env, &pool_key, 1_300_000);
    });

    let dynamic_fee = client.update_dynamic_fee(&ta, &tb);
    assert!(dynamic_fee >= 30);
    assert!(dynamic_fee <= 30 + 50);
}

#[test]
fn test_pool_not_found_errors() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_tokens(&env, &admin);
    assert!(client.try_update_dynamic_fee(&ta, &tb).is_err());
    assert!(client.try_get_capital_efficiency(&ta, &tb).is_err());
}

#[test]
fn test_position_not_found_error() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    let (client, _, _, _) = setup(&env);
    assert!(client.try_estimate_il(&9999u64).is_err());
}

#[test]
fn test_pause_blocks_add_liquidity() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    client.pause(&admin);
    let lp = Address::generate(&env);
    let result = client.try_add_liquidity(
        &lp, &ta, &tb, &-512i32, &512i32,
        &1_000_000i128, &1_000_000i128, &0i128, &0i128,
    );
    assert!(result.is_err());
}

#[test]
fn test_unpause_restores_operations() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    client.pause(&admin);
    client.unpause(&admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);
    let result = client.try_add_liquidity(
        &lp, &ta, &tb, &-512i32, &512i32,
        &1_000_000i128, &1_000_000i128, &0i128, &0i128,
    );
    assert!(result.is_ok());
}

#[test]
fn test_multiple_positions_same_pool() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp1 = Address::generate(&env);
    let lp2 = Address::generate(&env);
    mint(&env, &ta, &tb, &lp1, 10_000_000);
    mint(&env, &ta, &tb, &lp2, 10_000_000);

    let r1 = client.add_liquidity(&lp1, &ta, &tb, &-512i32, &512i32, &500_000i128, &500_000i128, &0i128, &0i128);
    let r2 = client.add_liquidity(&lp2, &ta, &tb, &-1024i32, &1024i32, &500_000i128, &500_000i128, &0i128, &0i128);

    assert_ne!(r1.position_id, r2.position_id);
    assert_eq!(client.get_position(&r1.position_id).unwrap().tick_lower, -512);
    assert_eq!(client.get_position(&r2.position_id).unwrap().tick_lower, -1024);
}

#[test]
fn test_governance_upgrade_flow() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, approver, executor) = setup(&env);

    let pid = client.propose_upgrade(
        &admin,
        &soroban_sdk::symbol_short!("v2hash"),
        &soroban_sdk::symbol_short!("Upgrade"),
        &vec![&env, approver.clone()],
        &1u32,
        &3600u64,
    );
    client.approve_upgrade(&pid, &approver);
    assert_eq!(client.get_upgrade_proposal(&pid).status, ProposalStatus::Approved);

    env.ledger().with_mut(|l| l.timestamp = 1000 + 3601);
    client.execute_upgrade(&pid, &executor);
    assert_eq!(client.get_upgrade_proposal(&pid).status, ProposalStatus::Executed);
}

#[test]
fn test_all_three_fee_tiers_create_pools() {
    let env = Env::default();
    env.ledger().with_mut(|l| l.timestamp = 1000);
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let init_sqrt: i128 = 1i128 << 64;

    for tier in [FEE_TIER_LOW, FEE_TIER_MID, FEE_TIER_HIGH] {
        let (ta, tb) = make_tokens(&env, &admin);
        client.create_pool(&admin, &ta, &tb, &tier, &init_sqrt);
        let pool = client.get_pool(&ta, &tb).unwrap();
        assert_eq!(pool.fee_tier, tier);
        assert_eq!(pool.dynamic_fee_bps, tier);
    }

    assert!(crate::fees::is_valid_fee_tier(MIN_FEE_TIER_BPS));
    assert!(crate::fees::is_valid_fee_tier(MAX_FEE_TIER_BPS));
}

// ── CT-29: position accounting on partial / full / repeated withdrawals ───────

fn add_in_range(
    env: &Env,
    client: &AmmContractClient<'_>,
    ta: &Address,
    tb: &Address,
    lp: &Address,
) -> crate::AddLiquidityResult {
    mint(env, ta, tb, lp, 10_000_000);
    client.add_liquidity(lp, ta, tb, &-512i32, &512i32, &1_000_000i128, &1_000_000i128, &0i128, &0i128)
}

#[test]
fn test_partial_withdrawal_updates_position_and_pool_together() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    let r = add_in_range(&env, &client, &ta, &tb, &lp);

    let pool_before = client.get_pool(&ta, &tb).unwrap();
    let third = r.liquidity / 3;
    client.remove_liquidity(&lp, &r.position_id, &third, &0i128, &0i128);

    let pos = client.get_position(&r.position_id).unwrap();
    let pool = client.get_pool(&ta, &tb).unwrap();
    assert_eq!(pos.liquidity, r.liquidity - third);
    assert_eq!(pool.liquidity, pool_before.liquidity - third);
    assert_eq!(pool.active_liquidity, pool_before.active_liquidity - third);
    assert_eq!(pool.liquidity, pos.liquidity, "single LP: pool total must equal its position");
}

#[test]
fn test_repeated_partial_withdrawals_close_position_cleanly() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    let r = add_in_range(&env, &client, &ta, &tb, &lp);

    let quarter = r.liquidity / 4;
    for _ in 0..3 {
        client.remove_liquidity(&lp, &r.position_id, &quarter, &0i128, &0i128);
    }
    let remaining = client.get_position(&r.position_id).unwrap().liquidity;
    assert_eq!(remaining, r.liquidity - 3 * quarter);
    assert_eq!(client.get_pool(&ta, &tb).unwrap().liquidity, remaining);

    client.remove_liquidity(&lp, &r.position_id, &remaining, &0i128, &0i128);
    assert!(client.get_position(&r.position_id).is_none());
    assert_eq!(client.get_lp_positions(&lp).len(), 0);
    let pool = client.get_pool(&ta, &tb).unwrap();
    assert_eq!(pool.liquidity, 0);
    assert_eq!(pool.active_liquidity, 0);
}

#[test]
fn test_full_withdrawal_then_second_withdrawal_fails() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    let r = add_in_range(&env, &client, &ta, &tb, &lp);

    client.remove_liquidity(&lp, &r.position_id, &r.liquidity, &0i128, &0i128);
    assert_eq!(client.get_pool(&ta, &tb).unwrap().liquidity, 0);
    assert!(client
        .try_remove_liquidity(&lp, &r.position_id, &1i128, &0i128, &0i128)
        .is_err());
}

#[test]
fn test_over_withdrawal_rejected_and_state_unchanged() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    let r = add_in_range(&env, &client, &ta, &tb, &lp);

    let pool_before = client.get_pool(&ta, &tb).unwrap();
    assert!(client
        .try_remove_liquidity(&lp, &r.position_id, &(r.liquidity + 1), &0i128, &0i128)
        .is_err());
    assert_eq!(client.get_position(&r.position_id).unwrap().liquidity, r.liquidity);
    assert_eq!(client.get_pool(&ta, &tb).unwrap().liquidity, pool_before.liquidity);
}

#[test]
fn test_one_lp_exit_does_not_change_other_positions() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let alice = Address::generate(&env);
    let bob = Address::generate(&env);
    let a = add_in_range(&env, &client, &ta, &tb, &alice);
    let b = add_in_range(&env, &client, &ta, &tb, &bob);

    client.remove_liquidity(&alice, &a.position_id, &(a.liquidity / 2), &0i128, &0i128);
    client.remove_liquidity(&alice, &a.position_id, &(a.liquidity - a.liquidity / 2), &0i128, &0i128);

    assert!(client.get_position(&a.position_id).is_none());
    assert_eq!(client.get_position(&b.position_id).unwrap().liquidity, b.liquidity);
    assert_eq!(client.get_pool(&ta, &tb).unwrap().liquidity, b.liquidity);
}

// ── CT-30: IL hedge calculations with zero reserves ───────────────────────────

#[test]
fn test_estimate_il_on_empty_pool_returns_zero_reserves_error() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    mint(&env, &ta, &tb, &lp, 10_000_000);

    // Out-of-range position: the pool keeps zero active reserves.
    let r = client.add_liquidity(&lp, &ta, &tb, &1024i32, &2048i32, &1_000_000i128, &1_000_000i128, &0i128, &0i128);
    assert_eq!(client.get_pool(&ta, &tb).unwrap().liquidity, 0);

    assert_eq!(
        client.try_estimate_il(&r.position_id).err().unwrap().unwrap(),
        crate::AmmError::ZeroReserves
    );
}

#[test]
fn test_estimate_il_normal_pool_succeeds() {
    let env = Env::default();
    env.mock_all_auths();
    let (client, admin, _, _) = setup(&env);
    let (ta, tb) = make_pool(&env, &client, &admin);
    let lp = Address::generate(&env);
    let r = add_in_range(&env, &client, &ta, &tb, &lp);

    let il = client.try_estimate_il(&r.position_id);
    assert!(il.is_ok());
    assert!(client.estimate_il(&r.position_id).abs() < 100);
}

#[test]
fn test_il_helpers_guard_zero_reserves_directly() {
    use crate::il_hedge::{compute_hedge_release, estimate_il_bps};
    use crate::{AmmError, LpPosition, PoolState};

    let env = Env::default();
    let ta = Address::generate(&env);
    let tb = Address::generate(&env);
    let empty_pool = PoolState {
        token_a: ta.clone(),
        token_b: tb.clone(),
        sqrt_price: 0,
        current_tick: 0,
        liquidity: 0,
        fee_tier: 30,
        dynamic_fee_bps: 30,
        fee_growth_global_a: 0,
        fee_growth_global_b: 0,
        total_volume: 0,
        active_liquidity: 0,
        il_reserve_a: 100,
        il_reserve_b: 100,
    };
    let position = LpPosition {
        id: 1,
        owner: Address::generate(&env),
        pool_key: PoolKey { token_a: ta, token_b: tb },
        tick_lower: -512,
        tick_upper: 512,
        liquidity: 1_000,
        fee_growth_inside_a_last: 0,
        fee_growth_inside_b_last: 0,
        tokens_owed_a: 0,
        tokens_owed_b: 0,
        created_at: 0,
    };

    assert_eq!(estimate_il_bps(&position, &empty_pool), Err(AmmError::ZeroReserves));
    // Zero price with non-zero liquidity is also rejected.
    let mut zero_price = empty_pool.clone();
    zero_price.liquidity = 1_000;
    assert_eq!(estimate_il_bps(&position, &zero_price), Err(AmmError::ZeroReserves));
    // Hedge release on an empty pool returns nothing instead of dividing by zero.
    assert_eq!(compute_hedge_release(&empty_pool, 10, 0), (0, 0));
    assert_eq!(compute_hedge_release(&empty_pool, 0, 0), (0, 0));
}
