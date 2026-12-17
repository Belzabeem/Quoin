import { DataSource } from 'typeorm';
import { DatabaseHealthIndicator } from './database-health.indicator';

describe('DatabaseHealthIndicator', () => {
  it('reports a safe error and recovers on the next probe', async () => {
    const query = jest
      .fn()
      .mockRejectedValueOnce(
        new Error('password authentication failed for user "admin"'),
      )
      .mockResolvedValueOnce([]);
    const indicator = new DatabaseHealthIndicator({
      query,
    } as unknown as DataSource);

    const failed = await indicator.isHealthy();
    expect(failed).toMatchObject({
      status: 'error',
      message: 'Database unavailable',
    });
    expect(JSON.stringify(failed)).not.toContain('admin');

    await expect(indicator.isHealthy()).resolves.toMatchObject({
      status: 'ok',
    });
  });
});
