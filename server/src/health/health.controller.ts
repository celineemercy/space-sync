import { Controller, Get, Optional } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiException } from '../common/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

const HEALTH_CACHE_TTL_MS = 5_000;

@Controller('health')
@SkipThrottle()
export class HealthController {
  private lastHealthyAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get()
  async check() {
    return this.ready();
  }

  @Get('ready')
  async ready() {
    const hasRedis = Boolean(this.redis?.client);
    const now = Date.now();
    if (now - this.lastHealthyAt >= HEALTH_CACHE_TTL_MS) {
      if (!this.inflight) {
        this.inflight = this.probeDependencies()
          .then(() => {
            this.lastHealthyAt = Date.now();
          })
          .finally(() => {
            this.inflight = null;
          });
      }
      await this.inflight;
    }
    return {
      status: 'ok',
      database: 'reachable',
      ...(hasRedis ? { redis: 'reachable' } : {}),
    };
  }

  private async probeDependencies() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ApiException(
        503,
        'DATABASE_UNAVAILABLE',
        'Database is unavailable.',
      );
    }
    if (this.redis?.client) {
      try {
        await this.redis.client.ping();
      } catch {
        throw new ApiException(
          503,
          'REDIS_UNAVAILABLE',
          'Redis is unavailable.',
        );
      }
    }
  }
}
