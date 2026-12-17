import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import {
  QUEUE_PROBE_TIMEOUT_MS,
  QueueHealthIndicator,
} from './queue-health.indicator';

describe('QueueHealthIndicator', () => {
  const hanging = {
    getWaitingCount: () => new Promise<number>(() => undefined),
    getFailedCount: () => new Promise<number>(() => undefined),
  };
  const build = () =>
    new QueueHealthIndicator(
      hanging as any,
      hanging as any,
      hanging as any,
    );

  afterEach(() => jest.useRealTimers());

  it('fails readiness for a hung queue while liveness stays ok', async () => {
    jest.useFakeTimers();
    const ok = { isHealthy: async () => ({ status: 'ok' }) };
    const controller = new HealthController(
      ok as any,
      ok as any,
      build(),
      ok as any,
      { getStatus: () => ({ isMonitoring: true }) } as any,
    );

    const readiness = expect(controller.getReadiness()).rejects.toThrow(
      ServiceUnavailableException,
    );
    await jest.advanceTimersByTimeAsync(QUEUE_PROBE_TIMEOUT_MS);
    await readiness;

    expect(controller.getLiveness().status).toBe('ok');
  });
});
