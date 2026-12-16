import { Logger, type OnModuleDestroy } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import { ApiException } from './api-exception.js';

const incrementScript = `
local hits = redis.call('INCR', KEYS[1])
local remaining = redis.call('PTTL', KEYS[1])
if hits == 1 or remaining < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  remaining = tonumber(ARGV[1])
end
return {hits, remaining}
`;

export type RedisEvalClient = Pick<Redis, 'eval' | 'quit' | 'disconnect'>;

export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly redis: RedisEvalClient;
  private readonly ownsClient: boolean;

  constructor(urlOrClient: string | RedisEvalClient) {
    if (typeof urlOrClient === 'string') {
      const client = new Redis(urlOrClient, {
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: 2_000,
      });
      client.on('error', () => {
        /* Requests fail closed below when Redis is unavailable. */
      });
      this.redis = client;
      this.ownsClient = true;
    } else {
      this.redis = urlOrClient;
      this.ownsClient = false;
    }
  }

  async onModuleDestroy() {
    if (!this.ownsClient) return;
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    _blockDuration: number,
    name: string,
  ) {
    try {
      const result = (await this.redis.eval(
        incrementScript,
        1,
        `throttle:${name}:${key}`,
        ttl,
      )) as [number, number];
      const totalHits = Number(result[0]);
      const remainingMs = Math.max(0, Number(result[1]));
      const seconds = Math.ceil(remainingMs / 1000);
      return {
        totalHits,
        timeToExpire: seconds,
        isBlocked: totalHits > limit,
        timeToBlockExpire: totalHits > limit ? seconds : 0,
      };
    } catch {
      this.logger.warn(
        JSON.stringify({ event: 'rate_limiter_unavailable', name }),
      );
      throw new ApiException(
        503,
        'RATE_LIMIT_UNAVAILABLE',
        'Rate limiting is temporarily unavailable.',
      );
    }
  }
}
