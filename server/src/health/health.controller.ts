import { Controller, Get } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiException } from '../common/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';

const HEALTH_CACHE_TTL_MS = 5_000;

@Controller('health')
@SkipThrottle()
export class HealthController {
  private lastHealthyAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    const now = Date.now();
    if (now - this.lastHealthyAt >= HEALTH_CACHE_TTL_MS) {
      if (!this.inflight) {
        this.inflight = this.prisma.$queryRaw`SELECT 1`
          .then(() => {
            this.lastHealthyAt = Date.now();
          })
          .finally(() => {
            this.inflight = null;
          });
      }
      try {
        await this.inflight;
      } catch {
        throw new ApiException(
          503,
          'DATABASE_UNAVAILABLE',
          'Database is unavailable.',
        );
      }
    }
    return { status: 'ok', database: 'reachable' };
  }
}
