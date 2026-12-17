import { Processor, Process, OnQueueFailed } from '@nestjs/bull';
import { Logger } from '@nestjs/common';
import type { Job } from 'bull';

export interface DeadLetterRecord {
  sourceQueue: string;
  originalJobId: string | number | null;
  attempts: number | null;
  failureReason: string;
  payload: unknown;
}

/** Older or hand-added entries may lack any of the optional metadata. */
export function toDeadLetterRecord(data: any): DeadLetterRecord {
  return {
    sourceQueue: data?.originalQueue ?? 'unknown',
    originalJobId: data?.originalJobId ?? null,
    attempts: data?.attemptsMade ?? null,
    failureReason: data?.failedReason ?? 'unknown',
    payload: data?.payload ?? null,
  };
}

/**
 * Processes jobs that have been routed to the `failed-jobs` DLQ after
 * exhausting all retry attempts.  Logs the failure and emits an alert event
 * that downstream consumers (e.g. an alerting service) can react to.
 */
@Processor('failed-jobs')
export class DeadLetterProcessor {
  private readonly logger = new Logger(DeadLetterProcessor.name);

  @Process()
  async handleFailedJob(job: Job): Promise<DeadLetterRecord> {
    const record = toDeadLetterRecord(job.data);

    this.logger.error(
      `DLQ job received — queue=${record.sourceQueue} id=${record.originalJobId}`,
      JSON.stringify(record),
    );
    // Emit an alert event so downstream alerting services can react.
    job.queue.emit('dlq:alert', {
      queue: record.sourceQueue,
      jobId: record.originalJobId,
      reason: record.failureReason,
      attempts: record.attempts,
    });
    return record;
  }

  @OnQueueFailed()
  onFailed(job: Job, err: Error): void {
    this.logger.error(
      `DLQ processor itself failed for job ${job.id}: ${err.message}`,
      err.stack,
    );
  }
}
