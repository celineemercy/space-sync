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

  it('blocks cancelling past confirmed or expired pending reservations', async () => {
    const student = { userId: 'user-1', email: 'student@example.test', role: 'STUDENT' as const };
    const findUnique = vi.fn();
    const updateMany = vi.fn();
    const service = new ReservationsService(
      { reservation: { findUnique, updateMany } } as unknown as PrismaService,
      {} as never,
    );

    findUnique.mockResolvedValueOnce({
      id: 'res-past',
      userId: 'user-1',
      status: 'CONFIRMED',
      endsAt: new Date(Date.now() - 60_000),
      pendingExpiresAt: null,
    });
    await expect(service.cancel(student, 'res-past')).rejects.toMatchObject({
      status: 409,
      response: { code: 'RESERVATION_NOT_CANCELLABLE' },
    });

    findUnique.mockResolvedValueOnce({
      id: 'res-expired',
      userId: 'user-1',
      status: 'PENDING',
      endsAt: new Date(Date.now() + 3_600_000),
      pendingExpiresAt: new Date(Date.now() - 1_000),
    });
    await expect(service.cancel(student, 'res-expired')).rejects.toMatchObject({
      status: 409,
      response: { code: 'RESERVATION_NOT_CANCELLABLE' },
    });
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('returns 404 DOCUMENT_NOT_FOUND when a stored document file is missing on disk', async () => {
    const student = { userId: 'user-1', email: 'student@example.test', role: 'STUDENT' as const };
    const enoent = Object.assign(new Error('missing'), { code: 'ENOENT' });
    const service = new ReservationsService(
      {
        reservation: {
          findUnique: vi.fn().mockResolvedValue({
            userId: 'user-1',
            documentKey: 'missing.pdf',
            documentMime: 'application/pdf',
            documentName: 'permit.pdf',
          }),
        },
      } as unknown as PrismaService,
      { read: vi.fn().mockRejectedValue(enoent) } as never,
    );

    await expect(service.document(student, 'res-1')).rejects.toMatchObject({
      status: 404,
      response: { code: 'DOCUMENT_NOT_FOUND' },
    });
  });

  it('maps expired pending reservations to EXPIRED in adminDetail without DB writes', async () => {
    const admin = { userId: 'admin-1', email: 'admin@space-sync.test', role: 'ADMIN' as const };
    const service = new ReservationsService(
      {
        reservation: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'res-stale',
            userId: 'user-1',
            roomId: 'room-1',
            startsAt: new Date(Date.now() + 3_600_000),
            endsAt: new Date(Date.now() + 7_200_000),
            status: 'PENDING',
            pendingExpiresAt: new Date(Date.now() - 1_000),
            createdAt: new Date(Date.now() - 86_400_000),
            cancelledAt: null,
            decidedAt: null,
            rejectionReason: null,
            documentName: null,
            documentMime: null,
            documentKey: null,
            room: {
              id: 'room-1',
              code: 'R101',
              name: 'Room',
              location: 'Building A',
              capacity: 20,
            },
            user: { id: 'user-1', email: 'student@example.test' },
          }),
        },
      } as unknown as PrismaService,
      {} as never,
    );

    const detail = await service.adminDetail(admin, 'res-stale');
    expect(detail.status).toBe('EXPIRED');
  });

  it('rejects expectedAttendees exceeding room capacity with 400 CAPACITY_EXCEEDED', async () => {
    const student = { userId: 'user-1', email: 'student@example.test', role: 'STUDENT' as const };
    const startsAt = new Date(Date.now() + 86_400_000);
    const endsAt = new Date(startsAt.getTime() + 3_600_000);
    const save = vi.fn();
    const tx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: student.userId }])
        .mockResolvedValueOnce([{ id: 'room-1', status: 'ACTIVE', statusNote: null, capacity: 20 }]),
    };
    const service = new ReservationsService(
      { $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx) } as unknown as PrismaService,
      { validate: vi.fn().mockResolvedValue('application/pdf'), save } as never,
    );

    await expect(
      service.create(
        student,
        {
          roomId: 'room-1',
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          purpose: 'Large Seminar',
          organization: 'Student Council',
          expectedAttendees: 35,
        },
        { buffer: Buffer.from('%PDF-1.7'), size: 8 } as Express.Multer.File,
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: { code: 'CAPACITY_EXCEEDED' },
    });
    expect(save).not.toHaveBeenCalled();
  });
});
