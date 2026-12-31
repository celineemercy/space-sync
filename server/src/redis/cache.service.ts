import { Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { RedisService } from './redis.service.js';

@Injectable()
export class CacheService {
  constructor(@Optional() private readonly redis?: RedisService) {}

  private versionKey(namespace: string): string {
    return `cache:ver:${namespace}`;
  }

  private async getVersion(namespace: string): Promise<string> {
    const client = this.redis?.client;
    if (!client) return '0';
    try {
      const val = await client.get(this.versionKey(namespace));
      return val ?? '0';
    } catch {
      return '0';
    }
  }

  private async entryKey(namespace: string, rawKey: string): Promise<string> {
    const ver = await this.getVersion(namespace);
    const digest = createHash('sha256').update(rawKey).digest('hex').slice(0, 32);
    return `cache:${namespace}:${ver}:${digest}`;
  }

  async getJson<T>(namespace: string, rawKey: string): Promise<T | null> {
    const client = this.redis?.client;
    if (!client) return null;
    try {
      const key = await this.entryKey(namespace, rawKey);
      const raw = await client.get(key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJson(
    namespace: string,
    rawKey: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    const client = this.redis?.client;
    if (!client) return;
    try {
      const key = await this.entryKey(namespace, rawKey);
      await client.set(key, JSON.stringify(value), 'EX', Math.max(1, Math.floor(ttlSeconds)));
    } catch {
      /* Graceful no-op when cache is unavailable. */
    }
  }

  async bumpVersion(namespace: string): Promise<void> {
    const client = this.redis?.client;
    if (!client) return;
    try {
      await client.incr(this.versionKey(namespace));
    } catch {
      /* Entries will still expire via short TTL. */
    }
  }

  async getDirect<T>(key: string): Promise<T | null> {
    const client = this.redis?.client;
    if (!client) return null;
    try {
      const raw = await client.get(key);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setDirect(
    key: string,
    value: unknown,
    ttlSeconds: number,
  ): Promise<void> {
    const client = this.redis?.client;
    if (!client) return;
    try {
      await client.set(
        key,
        JSON.stringify(value),
        'EX',
        Math.max(1, Math.floor(ttlSeconds)),
      );
    } catch {
      /* Graceful no-op when cache is unavailable. */
    }
  }

  async deleteDirect(key: string): Promise<void> {
    const client = this.redis?.client;
    if (!client) return;
    try {
      await client.del(key);
    } catch {
      /* Graceful no-op when cache is unavailable. */
    }
  }
}
