import { describe, expect, it, vi } from 'vitest';
import { ReservationsService } from './reservations.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

describe('reservation time validation', () => {
  it('rejects a past reservation before opening a database transaction', async () => {
    const transaction = vi.fn();
    const service = new ReservationsService({ $transaction: transaction } as unknown as PrismaService, {} as never);
    await expect(service.create({ userId: 'user-1', email: 'student@example.test', role: 'STUDENT' }, {
      roomId: 'room-1',
      startsAt: '2020-01-01T09:00:00.000Z',
      endsAt: '2020-01-01T10:00:00.000Z',
    })).rejects.toMatchObject({ response: { code: 'RESERVATION_IN_PAST' } });
    expect(transaction).not.toHaveBeenCalled();
  });
  it('rejects requests beyond the horizon or duration before storing a document', async () => {
    const save = vi.fn();
    const service = new ReservationsService({} as PrismaService, { save } as never);
    const user = { userId: 'user-1', email: 'student@example.test', role: 'STUDENT' as const };
    const far = new Date(Date.now() + 31 * 86_400_000);
    await expect(service.create(user, { roomId: 'room-1', startsAt: far.toISOString(), endsAt: new Date(far.getTime() + 3_600_000).toISOString() })).rejects.toMatchObject({ response: { code: 'BOOKING_HORIZON' } });
    const soon = new Date(Date.now() + 86_400_000);
    await expect(service.create(user, { roomId: 'room-1', startsAt: soon.toISOString(), endsAt: new Date(soon.getTime() + 9 * 3_600_000).toISOString() })).rejects.toMatchObject({ response: { code: 'BOOKING_DURATION' } });
    expect(save).not.toHaveBeenCalled();
  });
});
