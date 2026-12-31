import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { PushQueueService } from './jobs.module.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('PushQueueService', () => {
  it('stays disabled gracefully when Redis is unconfigured or NODE_ENV is test', async () => {
    const config = {
      get: (key: string) => (key === 'NODE_ENV' ? 'test' : undefined),
    } as unknown as ConfigService;
    const queue = new PushQueueService(config);

    expect(queue.enabled).toBe(false);
    await expect(
      queue.enqueue({ type: 'decision', reservationId: 'res-1' }),
    ).resolves.toBe(false);
    await queue.onModuleDestroy();
  });

  it('delegates decision and waitlist push sends to PushQueueService when enabled', async () => {
    const enqueue = vi.fn().mockResolvedValue(true);
    const registerHandler = vi.fn();
    const fakeQueue = {
      enabled: true,
      enqueue,
      registerHandler,
    } as unknown as PushQueueService;

    const notifications = new NotificationsService(
      {} as PrismaService,
      undefined,
      fakeQueue,
    );
    notifications.onModuleInit();

    expect(registerHandler).toHaveBeenCalledTimes(1);
    await notifications.decision('res-1', 'Updated');
    await notifications.waitlistOffer('wl-1');

    expect(enqueue).toHaveBeenCalledWith({
      type: 'decision',
      reservationId: 'res-1',
      changeTitle: 'Updated',
    });
    expect(enqueue).toHaveBeenCalledWith({
      type: 'waitlist_offer',
      waitlistEntryId: 'wl-1',
    });
    notifications.onModuleDestroy();
  });
});
