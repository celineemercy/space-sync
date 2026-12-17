import { Injectable, Logger, Optional, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { ApiException } from '../common/api-exception.js';
import { BASE_REDIS_OPTIONS, RedisService } from '../redis/redis.service.js';

const LOGIN_FAIL_LIMIT = 10;
const LOGIN_EMAIL_FAIL_LIMIT = 25;
const LOGIN_FAIL_WINDOW_SECONDS = 15 * 60;
const MAX_MEMORY_ENTRIES = 10_000;

const recordLoginFailureScript = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if count == 1 or ttl < 0 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
`;

export type RevocationRedisClient = Pick<
  Redis,
  'set' | 'get' | 'del' | 'eval' | 'quit' | 'disconnect'
>;

@Injectable()
export class TokenRevocationService implements OnModuleDestroy {
  private readonly logger = new Logger(TokenRevocationService.name);
  private readonly redis?: RevocationRedisClient;
  private readonly ownsClient: boolean;
  private readonly memoryRevoked = new Map<string, number>();
  private readonly memoryLoginFails = new Map<
    string,
    { count: number; expiresAt: number }
  >();

  constructor(
    @Optional() config?: ConfigService,
    @Optional() sharedRedis?: RedisService,
    @Optional() injectedRedis?: RevocationRedisClient,
  ) {
    if (injectedRedis) {
      this.redis = injectedRedis;
      this.ownsClient = false;
      return;
    }
    if (sharedRedis?.client) {
      this.redis = sharedRedis.client;
      this.ownsClient = false;
      return;
    }
    const url = config?.get<string>('REDIS_URL');
    if (url) {
      const client = new Redis(url, BASE_REDIS_OPTIONS);
      client.on('error', () => {
        /* Fail-closed / fallback handled per operation. */
      });
      this.redis = client;
      this.ownsClient = true;
    } else {
      this.ownsClient = false;
    }
  }

  async onModuleDestroy() {
    if (!this.ownsClient || !this.redis) return;
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
    }
  }

  private loginKey(email: string, clientIp?: string): string {
    const scope = clientIp?.trim() || 'unknown';
    return `login:fail:${email}:${scope}`;
  }

  private loginEmailKey(email: string): string {
    return `login:fail:email:${email}`;
  }

  private actionKey(scope: string, key: string): string {
    return `action:fail:${scope}:${key}`;
  }

  private pruneRevoked(now: number) {
    if (this.memoryRevoked.size < MAX_MEMORY_ENTRIES) return;
    for (const [key, exp] of this.memoryRevoked) {
      if (exp <= now) this.memoryRevoked.delete(key);
    }
    if (this.memoryRevoked.size >= MAX_MEMORY_ENTRIES) {
      const excess = this.memoryRevoked.size - MAX_MEMORY_ENTRIES + 1;
      let removed = 0;
      for (const key of this.memoryRevoked.keys()) {
        this.memoryRevoked.delete(key);
        if (++removed >= excess) break;
      }
    }
  }

  private pruneLoginFails(now: number) {
    if (this.memoryLoginFails.size < MAX_MEMORY_ENTRIES) return;
    for (const [key, entry] of this.memoryLoginFails) {
      if (entry.expiresAt <= now) this.memoryLoginFails.delete(key);
    }
    if (this.memoryLoginFails.size >= MAX_MEMORY_ENTRIES) {
      const excess = this.memoryLoginFails.size - MAX_MEMORY_ENTRIES + 1;
      let removed = 0;
      for (const key of this.memoryLoginFails.keys()) {
        this.memoryLoginFails.delete(key);
        if (++removed >= excess) break;
      }
    }
  }

  async revoke(jti: string, expiresAtSeconds?: number): Promise<void> {
    const nowSec = Math.floor(Date.now() / 1000);
    const ttlSeconds = Math.max(
      1,
      (expiresAtSeconds ?? nowSec + 3600) - nowSec,
    );
    if (this.redis) {
      try {
        await this.redis.set(`revoked:jwt:${jti}`, '1', 'EX', ttlSeconds);
        return;
      } catch {
        this.logger.warn(
          JSON.stringify({ event: 'token_revocation_redis_unavailable', op: 'revoke' }),
        );
      }
    }
    const now = Date.now();
    this.pruneRevoked(now);
    this.memoryRevoked.set(jti, now + ttlSeconds * 1000);
  }

  async isRevoked(jti?: string): Promise<boolean> {
    if (!jti) return false;
    if (this.redis) {
      try {
        const hit = await this.redis.get(`revoked:jwt:${jti}`);
        if (hit !== null) return true;
      } catch {
        this.logger.warn(
          JSON.stringify({ event: 'token_revocation_redis_unavailable', op: 'isRevoked' }),
        );
        throw new ApiException(
          503,
          'AUTH_SERVICE_UNAVAILABLE',
          'Authentication verification is temporarily unavailable.',
        );
      }
    }
    const exp = this.memoryRevoked.get(jti);
    if (exp === undefined) return false;
    if (exp <= Date.now()) {
      this.memoryRevoked.delete(jti);
      return false;
    }
    return true;
  }

  async isActionLocked(
    scope: string,
    identifier: string,
    limit: number,
  ): Promise<boolean> {
    return this.isCounterLocked(this.actionKey(scope, identifier), limit);
  }

  async recordActionFailure(
    scope: string,
    identifier: string,
    windowSeconds = LOGIN_FAIL_WINDOW_SECONDS,
  ): Promise<void> {
    await this.incrementCounter(this.actionKey(scope, identifier), windowSeconds);
  }

  async clearActionFailures(scope: string, identifier: string): Promise<void> {
    await this.deleteCounter(this.actionKey(scope, identifier));
  }

  private async isCounterLocked(key: string, limit: number): Promise<boolean> {
    if (this.redis) {
      try {
        const raw = await this.redis.get(key);
        return raw !== null && Number(raw) >= limit;
      } catch {
        /* Fall back to in-memory counter. */
      }
    }
    const entry = this.memoryLoginFails.get(key);
    if (!entry) return false;
    if (entry.expiresAt <= Date.now()) {
      this.memoryLoginFails.delete(key);
      return false;
    }
    return entry.count >= limit;
  }

  private async incrementCounter(
    key: string,
    windowSeconds: number,
  ): Promise<void> {
    if (this.redis) {
      try {
        await this.redis.eval(recordLoginFailureScript, 1, key, windowSeconds);
        return;
      } catch {
        /* Fall back to in-memory counter. */
      }
    }
    const now = Date.now();
    this.pruneLoginFails(now);
    const entry = this.memoryLoginFails.get(key);
    if (!entry || entry.expiresAt <= now) {
      this.memoryLoginFails.set(key, {
        count: 1,
        expiresAt: now + windowSeconds * 1000,
      });
    } else {
      entry.count += 1;
    }
  }

  private async deleteCounter(key: string): Promise<void> {
    this.memoryLoginFails.delete(key);
    if (this.redis) {
      try {
        await this.redis.del(key);
      } catch {
        /* Ignore transient cleanup error. */
      }
    }
  }

  async isLoginLocked(email: string, clientIp?: string): Promise<boolean> {
    const [pairLocked, emailLocked] = await Promise.all([
      this.isCounterLocked(this.loginKey(email, clientIp), LOGIN_FAIL_LIMIT),
      this.isCounterLocked(this.loginEmailKey(email), LOGIN_EMAIL_FAIL_LIMIT),
    ]);
    return pairLocked || emailLocked;
  }

  async recordLoginFailure(email: string, clientIp?: string): Promise<void> {
    await Promise.all([
      this.incrementCounter(
        this.loginKey(email, clientIp),
        LOGIN_FAIL_WINDOW_SECONDS,
      ),
      this.incrementCounter(
        this.loginEmailKey(email),
        LOGIN_FAIL_WINDOW_SECONDS,
      ),
    ]);
  }

  async clearLoginFailures(email: string, clientIp?: string): Promise<void> {
    await Promise.all([
      this.deleteCounter(this.loginKey(email, clientIp)),
      this.deleteCounter(this.loginEmailKey(email)),
    ]);
  }
}
