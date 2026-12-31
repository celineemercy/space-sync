import {
  Global,
  Injectable,
  Logger,
  Module,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, type ConnectionOptions, type Job } from 'bullmq';

export const PUSH_QUEUE_NAME = 'space-sync-push';

export type PushJobData =
  | { type: 'decision'; reservationId: string; changeTitle?: string }
  | { type: 'waitlist_offer'; waitlistEntryId: string }
  | {
      type: 'check_receipt';
      ticketId: string;
      userId: string;
      token: string;
      expiresAtIso: string;
      attempt: number;
    };

export type PushJobHandler = (data: PushJobData) => Promise<void>;

function buildBullConnection(config?: ConfigService): ConnectionOptions | null {
  if (!config) return null;
  if (config.get<string>('NODE_ENV') === 'test') return null;
  const url = config.get<string>('REDIS_URL');
  if (url) {
    try {
      const parsed = new URL(url);
      return {
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) : 6379,
        ...(parsed.password
          ? { password: decodeURIComponent(parsed.password) }
          : {}),
        ...(parsed.username
          ? { username: decodeURIComponent(parsed.username) }
          : {}),
        ...(parsed.protocol === 'rediss:' ? { tls: {} } : {}),
        maxRetriesPerRequest: null,
      };
    } catch {
      return null;
    }
  }
  const host = config.get<string>('REDIS_HOST');
  if (!host) return null;
  return {
    host,
    port: config.get<number>('REDIS_PORT') ?? 6379,
    ...(config.get<string>('REDIS_PASSWORD')
      ? { password: config.get<string>('REDIS_PASSWORD') }
      : {}),
    maxRetriesPerRequest: null,
  };
}

@Injectable()
export class PushQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(PushQueueService.name);
  private readonly connection: ConnectionOptions | null;
  private queue: Queue<PushJobData> | null = null;
  private worker: Worker<PushJobData> | null = null;
  private handler: PushJobHandler | null = null;

  constructor(@Optional() config?: ConfigService) {
    this.connection = buildBullConnection(config);
    if (this.connection) {
      this.queue = new Queue<PushJobData>(PUSH_QUEUE_NAME, {
        connection: this.connection,
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2_000 },
          removeOnComplete: { count: 1_000, age: 3_600 },
          removeOnFail: { count: 500, age: 86_400 },
        },
      });
    }
  }

  get enabled(): boolean {
    return this.queue !== null;
  }

  registerHandler(handler: PushJobHandler) {
    this.handler = handler;
    if (!this.connection || this.worker) return;
    this.worker = new Worker<PushJobData>(
      PUSH_QUEUE_NAME,
      async (job: Job<PushJobData>) => {
        if (!this.handler) return;
        await this.handler(job.data);
      },
      {
        connection: this.connection,
        concurrency: 5,
      },
    );
    this.worker.on('failed', (job, error) => {
      this.logger.warn(
        JSON.stringify({
          event: 'push_job_failed',
          jobId: job?.id,
          type: job?.data?.type,
          message: error.message,
        }),
      );
    });
  }

  async enqueue(
    data: PushJobData,
    options?: { delayMs?: number; jobId?: string },
  ): Promise<boolean> {
    if (!this.queue) return false;
    try {
      await this.queue.add(data.type, data, {
        ...(options?.delayMs ? { delay: options.delayMs } : {}),
        ...(options?.jobId ? { jobId: options.jobId } : {}),
      });
      return true;
    } catch (error) {
      this.logger.warn(
        `Failed to enqueue push job (${data.type}), falling back to in-process delivery: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return false;
    }
  }

  async onModuleDestroy() {
    if (this.worker) {
      await this.worker.close().catch(() => undefined);
      this.worker = null;
    }
    if (this.queue) {
      await this.queue.close().catch(() => undefined);
      this.queue = null;
    }
  }
}

@Global()
@Module({
  providers: [PushQueueService],
  exports: [PushQueueService],
})
export class JobsModule {}
