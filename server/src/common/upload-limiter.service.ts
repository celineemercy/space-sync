import { Injectable, Logger, Optional, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { ApiException } from './api-exception.js';
import { BASE_REDIS_OPTIONS, RedisService } from '../redis/redis.service.js';

export const UPLOAD_HOURLY_LIMIT = 5;
export const UPLOAD_HOURLY_WINDOW_MS = 60 * 60 * 1000;
export const UPLOAD_LOCK_TTL_MS = 60 * 1000;
const MAX_MEMORY_ENTRIES = 10_000;

const incrementScript = `
local hits = redis.call('INCR', KEYS[1])
local remaining = redis.call('PTTL', KEYS[1])
if hits == 1 or remaining < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  remaining = tonumber(ARGV[1])
end
return {hits, remaining}
`;

const releaseLockScript = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

export type UploadRedisClient = {
  set: (...args: unknown[]) => Promise<unknown>;
  eval: (...args: unknown[]) => Promise<unknown>;
  quit?: () => Promise<unknown>;
  disconnect?: () => void;
};

export type UploadPermit = {
  release: () => Promise<void>;
};

@Injectable()
export class UploadLimiterService implements OnModuleDestroy {
  private readonly logger = new Logger(UploadLimiterService.name);
  private readonly redis?: UploadRedisClient;
  private readonly ownsClient: boolean;
  private readonly memoryLocks = new Map<string, { token: string; expiresAt: number }>();
  private readonly memoryHourly = new Map<string, { count: number; expiresAt: number }>();

  constructor(
    @Optional() config?: ConfigService,
    @Optional() injectedRedis?: UploadRedisClient,
    @Optional() sharedRedis?: RedisService,
  ) {
    if (injectedRedis) {
      this.redis = injectedRedis;
      this.ownsClient = false;
      return;
    }
    if (sharedRedis?.client) {
      this.redis = sharedRedis.client as unknown as UploadRedisClient;
      this.ownsClient = false;
      return;
    }
    const url = config?.get<string>('REDIS_URL');
    if (url) {
      const client = new Redis(url, BASE_REDIS_OPTIONS);
      client.on('error', () => {
        /* Requests fail closed below when Redis is unavailable. */
      });
      this.redis = client as unknown as UploadRedisClient;
      this.ownsClient = true;
    } else {
      this.ownsClient = false;
    }
  }

  async onModuleDestroy() {
    if (!this.ownsClient || !this.redis) return;
    try {
      await this.redis.quit?.();
    } catch {
      this.redis.disconnect?.();
    }
  }

  async acquire(userId: string, scope = 'booking'): Promise<UploadPermit> {
    const token = randomUUID();
    const keyScope = scope === 'booking' ? userId : `${scope}:${userId}`;
    if (this.redis) {
      return this.acquireRedis(keyScope, token);
    }
    return this.acquireMemory(keyScope, token);
  }

  private async acquireRedis(userId: string, token: string): Promise<UploadPermit> {
    const lockKey = `upload:lock:${userId}`;
    const hourlyKey = `upload:hourly:${userId}`;
    let locked: unknown;
    try {
      locked = await this.redis!.set(lockKey, token, 'PX', UPLOAD_LOCK_TTL_MS, 'NX');
    } catch {
      this.logger.warn(JSON.stringify({ event: 'upload_limiter_unavailable', stage: 'lock' }));
      throw new ApiException(
        503,
        'RATE_LIMIT_UNAVAILABLE',
        'Upload rate limiting is temporarily unavailable.',
      );
    }

    if (locked !== 'OK') {
      this.logger.warn(JSON.stringify({ event: 'upload_concurrency_rejected', userId }));
      throw new ApiException(
        429,
        'UPLOAD_IN_PROGRESS',
        'Another booking upload is already in progress for your account.',
      );
    }

    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      try {
        await this.redis!.eval(releaseLockScript, 1, lockKey, token);
      } catch {
        /* Lock expires automatically via TTL if Redis disconnects mid-request. */
      }
    };

    try {
      const result = (await this.redis!.eval(
        incrementScript,
        1,
        hourlyKey,
        UPLOAD_HOURLY_WINDOW_MS,
      )) as [number, number];
      const hits = Number(result[0]);
      if (hits > UPLOAD_HOURLY_LIMIT) {
        await release();
        this.logger.warn(JSON.stringify({ event: 'upload_hourly_limit_exceeded', userId, hits }));
        throw new ApiException(
          429,
          'UPLOAD_RATE_LIMITED',
          'You can submit at most five booking uploads per hour.',
        );
      }
      return { release };
    } catch (error) {
      await release();
      if (error instanceof ApiException) throw error;
      this.logger.warn(JSON.stringify({ event: 'upload_limiter_unavailable', stage: 'hourly' }));
      throw new ApiException(
        503,
        'RATE_LIMIT_UNAVAILABLE',
        'Upload rate limiting is temporarily unavailable.',
      );
    }
  }

  private pruneMemoryMap<T extends { expiresAt: number }>(
    map: Map<string, T>,
    now: number,
  ) {
    if (map.size < MAX_MEMORY_ENTRIES) return;
    for (const [key, entry] of map) {
      if (entry.expiresAt <= now) map.delete(key);
    }
    if (map.size >= MAX_MEMORY_ENTRIES) {
      const excess = map.size - MAX_MEMORY_ENTRIES + 1;
      let removed = 0;
      for (const key of map.keys()) {
        map.delete(key);
        if (++removed >= excess) break;
      }
    }
  }

  private acquireMemory(userId: string, token: string): UploadPermit {
    const now = Date.now();
    this.pruneMemoryMap(this.memoryLocks, now);
    this.pruneMemoryMap(this.memoryHourly, now);
    const existingLock = this.memoryLocks.get(userId);
    if (existingLock && existingLock.expiresAt > now) {
      throw new ApiException(
        429,
        'UPLOAD_IN_PROGRESS',
        'Another booking upload is already in progress for your account.',
      );
    }
    this.memoryLocks.set(userId, { token, expiresAt: now + UPLOAD_LOCK_TTL_MS });

    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      const current = this.memoryLocks.get(userId);
      if (current?.token === token) {
        this.memoryLocks.delete(userId);
      }
    };

    const existingHourly = this.memoryHourly.get(userId);
    const nextCount =
      existingHourly && existingHourly.expiresAt > now
        ? existingHourly.count + 1
        : 1;
    const nextExpiresAt =
      existingHourly && existingHourly.expiresAt > now
        ? existingHourly.expiresAt
        : now + UPLOAD_HOURLY_WINDOW_MS;
    this.memoryHourly.set(userId, { count: nextCount, expiresAt: nextExpiresAt });

    if (nextCount > UPLOAD_HOURLY_LIMIT) {
      void release();
      throw new ApiException(
        429,
        'UPLOAD_RATE_LIMITED',
        'You can submit at most five booking uploads per hour.',
      );
    }

    return { release };
  }
}
