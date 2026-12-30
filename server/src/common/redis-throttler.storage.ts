import { Logger, type OnModuleDestroy } from '@nestjs/common';
import type { ThrottlerStorage } from '@nestjs/throttler';
import { Redis } from 'ioredis';
import { ApiException } from './api-exception.js';
import { BASE_REDIS_OPTIONS } from '../redis/redis.service.js';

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

export type RedisThrottlerStorageOptions = {
  /** Optional key prefix (e.g. "read:") that falls back to a bounded in-memory counter when Redis fails. */
  failOpenKeyPrefix?: string;
};

const MAX_FALLBACK_ENTRIES = 10_000;

export class RedisThrottlerStorage implements ThrottlerStorage, OnModuleDestroy {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private readonly redis: RedisEvalClient;
  private readonly ownsClient: boolean;
  private readonly failOpenKeyPrefix?: string;
  private readonly fallback = new Map<string, { hits: number; expiresAt: number }>();

  constructor(
    urlOrClient: string | RedisEvalClient,
    options?: RedisThrottlerStorageOptions,
  ) {
    this.failOpenKeyPrefix = options?.failOpenKeyPrefix;
    if (typeof urlOrClient === 'string') {
      const client = new Redis(urlOrClient, BASE_REDIS_OPTIONS);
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
      if (this.failOpenKeyPrefix && key.startsWith(this.failOpenKeyPrefix)) {
        return this.incrementFallback(`${name}:${key}`, ttl, limit);
      }
      throw new ApiException(
        503,
        'RATE_LIMIT_UNAVAILABLE',
        'Rate limiting is temporarily unavailable.',
      );
    }
  }

  private incrementFallback(fullKey: string, ttl: number, limit: number) {
    const now = Date.now();
    if (this.fallback.size >= MAX_FALLBACK_ENTRIES) {
      for (const [entryKey, entry] of this.fallback) {
        if (entry.expiresAt <= now) this.fallback.delete(entryKey);
      }
      if (this.fallback.size >= MAX_FALLBACK_ENTRIES) {
        const oldest = this.fallback.keys().next().value;
        if (oldest !== undefined) this.fallback.delete(oldest);
      }
    }
    const existing = this.fallback.get(fullKey);
    const entry =
      !existing || existing.expiresAt <= now
        ? { hits: 1, expiresAt: now + ttl }
        : { hits: existing.hits + 1, expiresAt: existing.expiresAt };
    this.fallback.set(fullKey, entry);
    const seconds = Math.max(1, Math.ceil((entry.expiresAt - now) / 1000));
    return {
      totalHits: entry.hits,
      timeToExpire: seconds,
      isBlocked: entry.hits > limit,
      timeToBlockExpire: entry.hits > limit ? seconds : 0,
    };
  }
}
