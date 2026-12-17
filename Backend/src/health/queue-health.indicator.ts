import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bull';
import type { Queue } from 'bull';

export interface QueueHealthCheckResult {
  status: 'ok' | 'error' | 'degraded';
  message?: string;
  responseTimeMs?: number;
  queueCount?: number;
  failedCount?: number;
}

/** Bull buffers commands while Redis is down, so each probe needs a deadline. */
export const QUEUE_PROBE_TIMEOUT_MS = 2000;

const withTimeout = <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Queue probe timed out')), ms);
  });
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
};

@Injectable()
export class QueueHealthIndicator {
  private readonly logger = new Logger(QueueHealthIndicator.name);

  constructor(
    @InjectQueue('deploy-contract')
    private readonly deployContractQueue: Queue,
    @InjectQueue('process-tts')
    private readonly processTtsQueue: Queue,
    @InjectQueue('index-market-news')
    private readonly indexMarketNewsQueue: Queue,
  ) {}

  async isHealthy(): Promise<QueueHealthCheckResult> {
    const start = Date.now();
    try {
      const queues = [
        this.deployContractQueue,
        this.processTtsQueue,
        this.indexMarketNewsQueue,
      ];

      let totalWaiting = 0;
      let totalFailed = 0;

      for (const queue of queues) {
        const [waiting, failed] = await withTimeout(
          Promise.all([queue.getWaitingCount(), queue.getFailedCount()]),
          QUEUE_PROBE_TIMEOUT_MS,
        );
        totalWaiting += waiting;
        totalFailed += failed;
      }

      const responseTimeMs = Date.now() - start;

      if (totalFailed > 100) {
        return {
          status: 'degraded',
          message: `${totalFailed} failed jobs across queues`,
          responseTimeMs,
          queueCount: queues.length,
          failedCount: totalFailed,
        };
      }

      return {
        status: 'ok',
        responseTimeMs,
        queueCount: queues.length,
        failedCount: totalFailed,
      };
    } catch (err: any) {
      this.logger.warn(`Queue health check failed: ${err.message}`);
      return {
        status: 'error',
        message: 'Queue unavailable',
        responseTimeMs: Date.now() - start,
      };
    }
  }
}
