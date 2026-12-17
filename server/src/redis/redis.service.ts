import { Injectable, Optional, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis, type RedisOptions } from 'ioredis';

export const BASE_REDIS_OPTIONS: RedisOptions = {
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
  connectTimeout: 2_000,
  family: 0,
};

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client?: Redis;

  constructor(@Optional() config?: ConfigService) {
    const url = config?.get<string>('REDIS_URL');
    const host = config?.get<string>('REDIS_HOST');
    if (url) {
      const client = new Redis(url, BASE_REDIS_OPTIONS);
      client.on('error', () => {
        /* Callers handle fail-closed / fallback behavior per operation. */
      });
      this.client = client;
    } else if (host) {
      const port = config?.get<number>('REDIS_PORT') ?? 6379;
      const password = config?.get<string>('REDIS_PASSWORD');
      const client = new Redis({
        ...BASE_REDIS_OPTIONS,
        host,
        port,
        ...(password ? { password } : {}),
      });
      client.on('error', () => {
        /* Callers handle fail-closed / fallback behavior per operation. */
      });
      this.client = client;
    }
  }

  async onModuleDestroy() {
    if (!this.client) return;
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
  }
}
