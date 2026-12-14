import { Injectable, Optional, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

const LOGIN_FAIL_LIMIT = 10;
const LOGIN_FAIL_WINDOW_SECONDS = 15 * 60;

@Injectable()
export class TokenRevocationService implements OnModuleDestroy {
  private readonly redis?: Redis;
  private readonly memoryRevoked = new Map<string, number>();
  private readonly memoryLoginFails = new Map<
    string,
    { count: number; expiresAt: number }
  >();

  constructor(@Optional() config?: ConfigService) {
    const url = config?.get<string>('REDIS_URL');
    if (url) {
      const client = new Redis(url, {
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: 2_000,
      });
      client.on('error', () => {
        /* Fallback or fail-open/closed handled per operation. */
      });
      this.redis = client;
    }
  }

  async onModuleDestroy() {
    if (!this.redis) return;
    try {
      await this.redis.quit();
    } catch {
      this.redis.disconnect();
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
        /* Fall back to in-memory revocation if Redis is temporarily unavailable. */
      }
    }
    this.memoryRevoked.set(jti, Date.now() + ttlSeconds * 1000);
  }

  async isRevoked(jti?: string): Promise<boolean> {
    if (!jti) return false;
    if (this.redis) {
      try {
        const hit = await this.redis.get(`revoked:jwt:${jti}`);
        if (hit !== null) return true;
      } catch {
        /* Check in-memory fallback below. */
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

  async isLoginLocked(email: string): Promise<boolean> {
    const key = `login:fail:${email}`;
    if (this.redis) {
      try {
        const raw = await this.redis.get(key);
        return raw !== null && Number(raw) >= LOGIN_FAIL_LIMIT;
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
    return entry.count >= LOGIN_FAIL_LIMIT;
  }

  async recordLoginFailure(email: string): Promise<void> {
    const key = `login:fail:${email}`;
    if (this.redis) {
      try {
        const count = await this.redis.incr(key);
        if (count === 1) {
          await this.redis.expire(key, LOGIN_FAIL_WINDOW_SECONDS);
        }
        return;
      } catch {
        /* Fall back to in-memory counter. */
      }
    }
    const now = Date.now();
    const entry = this.memoryLoginFails.get(key);
    if (!entry || entry.expiresAt <= now) {
      this.memoryLoginFails.set(key, {
        count: 1,
        expiresAt: now + LOGIN_FAIL_WINDOW_SECONDS * 1000,
      });
    } else {
      entry.count += 1;
    }
  }

  async clearLoginFailures(email: string): Promise<void> {
    const key = `login:fail:${email}`;
    this.memoryLoginFails.delete(key);
    if (this.redis) {
      try {
        await this.redis.del(key);
      } catch {
        /* Ignore transient cleanup error. */
      }
    }
  }
}
