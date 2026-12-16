import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('caches DB readiness probes within the 5-second TTL and deduplicates concurrent checks', async () => {
    const queryRaw = vi.fn().mockResolvedValue([{ '?column?': 1 }]);
    const controller = new HealthController({
      $queryRaw: queryRaw,
    } as unknown as PrismaService);

    const results = await Promise.all([
      controller.check(),
      controller.check(),
      controller.check(),
    ]);
    expect(results).toEqual([
      { status: 'ok', database: 'reachable' },
      { status: 'ok', database: 'reachable' },
      { status: 'ok', database: 'reachable' },
    ]);
    expect(queryRaw).toHaveBeenCalledTimes(1);

    await controller.check();
    expect(queryRaw).toHaveBeenCalledTimes(1);
  });

  it('returns 503 DATABASE_UNAVAILABLE when the database probe fails', async () => {
    const controller = new HealthController({
      $queryRaw: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    } as unknown as PrismaService);

    await expect(controller.check()).rejects.toMatchObject({
      status: 503,
      response: { code: 'DATABASE_UNAVAILABLE' },
    });
  });
});
