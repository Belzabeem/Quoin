import { CacheInvalidationService } from './services/cache-invalidation.service';
import {
  normalizeAssetCode,
  normalizeAssetFilter,
  normalizeIssuer,
} from './services/horizon-market-data-provider.service';
import { MarketCacheWarmingService } from './services/market-cache-warming.service';
import { CacheNamespace } from './types/cache-config.types';

describe('market cache keys', () => {
  it('ignores case and order for known assets', () => {
    expect(normalizeAssetCode(' yxlm ')).toBe('yXLM');
    expect(normalizeIssuer('NATIVE')).toBe('native');
    expect(normalizeAssetFilter(['usdc', 'XLM', 'xlm'])).toEqual(
      normalizeAssetFilter(['XLM', 'USDC']),
    );
  });
});

describe('dependent invalidation', () => {
  it('clears derived entries and keeps unrelated ones', async () => {
    const cache = { invalidateNamespace: jest.fn().mockResolvedValue(1) };
    const service = new CacheInvalidationService(
      cache as any,
      { emit: jest.fn() } as any,
    );

    await service.handleManualInvalidation({
      namespace: CacheNamespace.MARKET_SNAPSHOT,
    });

    const cleared = cache.invalidateNamespace.mock.calls.map(([ns]) => ns);
    expect(cleared).toEqual([
      CacheNamespace.MARKET_SNAPSHOT,
      CacheNamespace.PRICE_DATA,
      CacheNamespace.NEWS,
    ]);
    expect(cleared).not.toContain(CacheNamespace.ASSET_DATA);
  });
});

describe('cache warming de-duplication', () => {
  it('shares one provider call and retries after a failure', async () => {
    const getAssetPrice = jest
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue({ code: 'XLM' });
    const service = new MarketCacheWarmingService(
      { getAssetPrice } as any,
      {} as any,
    );

    const first = service.warmAssetPrice('XLM', 'native');
    const second = service.warmAssetPrice('XLM', 'native');
    await expect(first).rejects.toThrow('down');
    await expect(second).rejects.toThrow('down');
    expect(getAssetPrice).toHaveBeenCalledTimes(1);

    await expect(service.warmAssetPrice('XLM', 'native')).resolves.toEqual({
      code: 'XLM',
    });
  });
});
