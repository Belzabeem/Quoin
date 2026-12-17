import { CacheMetricsService } from './services/cache-metrics.service';
import { MarketCacheService } from './services/market-cache.service';
import { CacheNamespace } from './types/cache-config.types';

describe('cache hit, miss and expiration metrics', () => {
  it('counts each once per request', async () => {
    const store = new Map<string, string>();
    const client = {
      get: async (key: string) => store.get(key) ?? null,
      set: async (key: string, value: string) => void store.set(key, value),
      incr: async (key: string) =>
        void store.set(key, String(Number(store.get(key) ?? 0) + 1)),
      keys: async () => [],
    };
    const cache = new MarketCacheService({ client } as any);
    const metrics = new CacheMetricsService(cache);
    const namespace = CacheNamespace.PRICE_DATA;
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);

    await cache.get('a', namespace);
    await cache.set('a', { price: 1 }, namespace, 1);
    await cache.get('a', namespace);
    await cache.isStale('a', namespace);
    now.mockReturnValue(5_000);
    await cache.get('a', namespace);
    await cache.isStale('a', namespace);
    now.mockRestore();

    await expect(metrics.getPriceDataStats()).resolves.toMatchObject({
      hits: 2,
      misses: 1,
      expirations: 1,
    });
  });
});
