import { RedisService } from '../redis/redis.service';
import { RedisHealthIndicator } from './redis-health.indicator';

describe('RedisHealthIndicator', () => {
  const build = (ping: jest.Mock) =>
    new RedisHealthIndicator({
      client: { ping },
    } as unknown as RedisService);

  it('reports ok when the ping succeeds', async () => {
    const indicator = build(jest.fn().mockResolvedValue('PONG'));

    await expect(indicator.isHealthy()).resolves.toMatchObject({
      status: 'ok',
    });
  });

  it('does not expose connection details on failure', async () => {
    const indicator = build(
      jest
        .fn()
        .mockRejectedValue(
          new Error('connect ECONNREFUSED redis://:s3cret@10.0.0.5:6379'),
        ),
    );

    const result = await indicator.isHealthy();

    expect(result).toMatchObject({
      status: 'error',
      message: 'Redis unavailable',
    });
    expect(JSON.stringify(result)).not.toMatch(/s3cret|10\.0\.0\.5/);
  });
});
