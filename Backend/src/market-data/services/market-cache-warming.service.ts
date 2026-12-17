import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MarketDataService, TOP_ASSETS } from './market-data.service';
import { CacheNamespace } from '../types/cache-config.types';
import { MarketCacheService } from './market-cache.service';

@Injectable()
export class MarketCacheWarmingService {
  private readonly logger = new Logger(MarketCacheWarmingService.name);
  private isWarming = false;
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(
    private readonly marketDataService: MarketDataService,
    private readonly cacheService: MarketCacheService,
  ) {}

  /**
   * Warm market snapshot cache every 30 seconds.
   * Refreshes top-N assets and individual asset price caches.
   */
  @Cron(CronExpression.EVERY_30_SECONDS)
  async warmMarketCache(): Promise<void> {
    // Guard against overlapping runs
    if (this.isWarming) {
      this.logger.debug('Cache warming already in progress, skipping');
      return;
    }
    this.isWarming = true;
    this.logger.debug('Cache warming cycle started');

    try {
      // 1. Warm the overall "all-assets" snapshot (bypassCache = true)
      await this.warmKey('all-assets', () =>
        this.marketDataService.getMarketSnapshot(undefined, true),
      );
      this.logger.debug('Warmed all-assets snapshot');

      // 2. Warm individual asset prices in parallel
      const priceResults = await Promise.allSettled(
        TOP_ASSETS.map((asset) =>
          this.warmAssetPrice(asset.code, asset.issuer),
        ),
      );

      const successCount = priceResults.filter(
        (r) => r.status === 'fulfilled',
      ).length;
      const failCount = priceResults.filter(
        (r) => r.status === 'rejected',
      ).length;

      this.logger.log(
        `Cache warming complete: ${successCount}/${TOP_ASSETS.length} assets refreshed, ${failCount} failed`,
      );
    } catch (error) {
      this.logger.error(
        `Cache warming cycle failed: ${error.message}`,
        error.stack,
      );
    } finally {
      this.isWarming = false;
    }
  }

  /** Warm one asset, sharing any warm-up already running for it. */
  warmAssetPrice(code: string, issuer: string) {
    return this.warmKey(`${code}:${issuer}`, () =>
      this.marketDataService.getAssetPrice(code, issuer),
    );
  }

  private warmKey<T>(key: string, load: () => Promise<T>): Promise<T> {
    const pending = this.inFlight.get(key);
    if (pending) return pending as Promise<T>;

    // Cleared on success and failure so a later call can try again.
    const work = load().finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, work);
    return work;
  }

  /**
   * Run a forced cache warm on module init (after a brief delay so
   * the Horizon connection has time to stabilise on cold start).
   */
  async onModuleInit(): Promise<void> {
    // Delay the first warm by 5 seconds to allow dependencies to settle
    setTimeout(async () => {
      this.logger.log('Performing initial cache warm on startup...');
      await this.warmMarketCache();
    }, 5000);
  }

  /**
   * Returns the current warming state — useful for health checks.
   */
  isCurrentlyWarming(): boolean {
    return this.isWarming;
  }

  /**
   * Returns cache stats for the market snapshot namespace.
   */
  async getWarmingStats(): Promise<{ isWarming: boolean; lastWarm?: Date }> {
    return { isWarming: this.isWarming };
  }
}
