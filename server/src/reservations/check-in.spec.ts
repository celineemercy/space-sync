import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ReservationsService } from './reservations.service.js';

const student = {
  userId: 'student-1',
  email: 'student@example.test',
  role: 'STUDENT' as const,
};

function makeReservation(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    id: 'res-1',
    userId: student.userId,
    roomId: 'room-1',
    startsAt: new Date(now + 5 * 60_000),
    endsAt: new Date(now + 65 * 60_000),
    status: 'CONFIRMED',
    cancelledAt: null,
    checkedInAt: null,
    noShowAt: null,
    createdAt: new Date(now - 3_600_000),
    decidedAt: new Date(now - 1_800_000),
    decidedById: 'admin-1',
    rejectionReason: null,
    pendingExpiresAt: null,
    policyReviewRequired: false,
    documentKey: null,
    documentName: null,
    documentMime: null,
    documentSize: null,
    room: {
      id: 'room-1',
      code: 'R101',
      name: 'Seminar Room',
      location: 'Building A',
      capacity: 20,
    },
    ...overrides,
  };
}

describe('QR check-in and automatic no-show release', () => {
  it('checks in a confirmed booking within the [-15m, +15m] window when room code matches', async () => {
    const base = makeReservation();
    const checkedInAt = new Date();
    const findUnique = vi.fn().mockResolvedValue(base);
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const findUniqueOrThrow = vi
      .fn()
      .mockResolvedValue({ ...base, checkedInAt });
    const service = new ReservationsService(
      {
        reservation: { findUnique, updateMany, findUniqueOrThrow },
      } as unknown as PrismaService,
      {} as never,
    );

    const updated = await service.checkIn(student, 'res-1', 'r101');
    expect(updated.checkedInAt).toBe(checkedInAt.toISOString());
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'res-1',
          status: 'CONFIRMED',
          checkedInAt: null,
        }),
      }),
    );
  });

  it('rejects check-in with wrong room code or outside the check-in window', async () => {
    const base = makeReservation();
    const findUnique = vi
      .fn()
      .mockResolvedValueOnce(base)
      .mockResolvedValueOnce(
        makeReservation({ startsAt: new Date(Date.now() + 30 * 60_000) }),
      );
    const service = new ReservationsService(
      { reservation: { findUnique } } as unknown as PrismaService,
      {} as never,
    );

    await expect(service.checkIn(student, 'res-1', 'R999')).rejects.toMatchObject({
      status: 400,
      response: { code: 'WRONG_ROOM_QR' },
    });
    await expect(service.checkIn(student, 'res-1', 'R101')).rejects.toMatchObject({
      status: 409,
      response: { code: 'OUTSIDE_CHECK_IN_WINDOW' },
    });
  });

  it('releases unchecked confirmed reservations past the 15-minute grace period as NO_SHOW', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new ReservationsService(
      { reservation: { updateMany, findMany } } as unknown as PrismaService,
      {} as never,
    );

    await (service as unknown as { maintain: () => Promise<void> }).maintain();
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'CONFIRMED',
          checkedInAt: null,
        }),
        data: expect.objectContaining({ status: 'NO_SHOW' }),
      }),
    );
  });
});
