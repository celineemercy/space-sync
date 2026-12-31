import { describe, expect, it, vi } from 'vitest';
import { ReservationsService } from './reservations.service.js';
import { DocumentsService } from './documents.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';

const student = { userId: 'student-1', email: 'student@example.test', role: 'STUDENT' as const };
const admin = { userId: 'admin-1', email: 'admin@example.test', role: 'ADMIN' as const };

describe('approval access and decisions', () => {
  it('blocks students from the admin queue', async () => {
    const service = new ReservationsService({} as PrismaService, {} as DocumentsService);
    await expect(service.adminList(student)).rejects.toMatchObject({ response: { code: 'ADMIN_REQUIRED' } });
  });

  it('requires a reason for rejection', async () => {
    const service = new ReservationsService({} as PrismaService, {} as DocumentsService);
    await expect(service.decide(admin, 'request-1', 'REJECTED', ' ')).rejects.toMatchObject({ response: { code: 'REASON_REQUIRED' } });
  });

  it('returns a conflict if another admin already decided', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const transaction = { classSchedule: { count: vi.fn().mockResolvedValue(0) }, reservation: { findUnique: vi.fn().mockResolvedValue({ roomId: 'room-1' }), updateMany }, $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]) };
    const prisma = { $transaction: (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction) };
    const service = new ReservationsService(prisma as unknown as PrismaService, {} as DocumentsService);
    await expect(service.decide(admin, 'request-1', 'CONFIRMED')).rejects.toMatchObject({ response: { code: 'REQUEST_ALREADY_DECIDED' } });
    expect(transaction.$queryRaw).toHaveBeenCalledOnce();
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'PENDING' }) }));
  });

  it('records a rejection and its admin within the room-locked transaction', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const transaction = {
      reservation: {
        findUnique: vi.fn().mockResolvedValue({ roomId: 'room-1' }), updateMany,
        findUniqueOrThrow: vi.fn().mockResolvedValue({
          id: 'request-1', startsAt: new Date('2030-01-01T09:00:00.000Z'), endsAt: new Date('2030-01-01T10:00:00.000Z'),
          createdAt: new Date(), status: 'REJECTED', cancelledAt: null, decidedAt: new Date(), decidedById: 'admin-1',
          rejectionReason: 'Missing signature', documentKey: 'key', documentName: 'permit.pdf', documentMime: 'application/pdf', documentSize: 100,
          room: { id: 'room-1', code: 'A1', name: 'Room A1', location: 'A', capacity: 8 },
        }),
      }, $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]),
    };
    const prisma = { $transaction: (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction) };
    const service = new ReservationsService(prisma as unknown as PrismaService, {} as DocumentsService);
    const result = await service.decide(admin, 'request-1', 'REJECTED', ' Missing signature ');
    expect(transaction.$queryRaw).toHaveBeenCalledOnce();
    expect(updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'REJECTED', decidedById: 'admin-1', rejectionReason: 'Missing signature' }) }));
    expect(result).toMatchObject({ status: 'REJECTED', rejectionReason: 'Missing signature', decidedById: 'admin-1' });
  });

  it('does not expose another student document', async () => {
    const findUnique = vi.fn().mockResolvedValue({ userId: 'another-student', documentKey: 'key', documentMime: 'application/pdf' });
    const read = vi.fn();
    const service = new ReservationsService({ reservation: { findUnique } } as unknown as PrismaService, { read } as unknown as DocumentsService);
    await expect(service.document(student, 'request-1')).rejects.toMatchObject({ response: { code: 'DOCUMENT_NOT_FOUND' } });
    expect(read).not.toHaveBeenCalled();
  });

  it('holds a successful request as pending', async () => {
    const save = vi.fn().mockResolvedValue({ documentKey: 'document-key', documentName: 'permit.pdf', documentMime: 'application/pdf', documentSize: 8 });
    const validate = vi.fn();
    const create = vi.fn().mockImplementation(({ data }) => ({
      id: 'request-1', startsAt: data.startsAt, endsAt: data.endsAt,
      status: data.status, cancelledAt: null, createdAt: new Date(),
      decidedAt: null, rejectionReason: null, documentKey: data.documentKey,
      documentName: data.documentName, documentMime: data.documentMime, documentSize: data.documentSize,
      room: { id: 'room-1', code: 'A1', name: 'Room A1', location: 'A', capacity: 8 },
    }));
    const transaction = { $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]), classSchedule: { count: vi.fn().mockResolvedValue(0) }, reservation: { count: vi.fn().mockResolvedValue(0), create } };
    const prisma = { $transaction: (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction) };
    const service = new ReservationsService(prisma as unknown as PrismaService, { save, validate } as unknown as DocumentsService);
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    const result = await service.create(student, { roomId: 'room-1', startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString() }, { buffer: Buffer.from('%PDF-1.7'), size: 8 } as Express.Multer.File);
    expect(result.status).toBe('PENDING');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ documentKey: 'document-key', status: 'PENDING' }) }));
  });

  it('auto-confirms bookings immediately without a document when room does not require approval', async () => {
    const save = vi.fn();
    const validate = vi.fn();
    const create = vi.fn().mockImplementation(({ data }) => ({
      id: 'instant-1',
      startsAt: data.startsAt,
      endsAt: data.endsAt,
      status: data.status,
      cancelledAt: null,
      createdAt: new Date(),
      decidedAt: data.decidedAt ?? null,
      rejectionReason: null,
      documentKey: null,
      documentName: null,
      documentMime: null,
      documentSize: null,
      room: { id: 'room-1', code: 'POD1', name: 'Study Pod 1', location: 'Lib', capacity: 4 },
    }));
    const transaction = {
      $queryRaw: vi.fn().mockResolvedValue([
        { id: 'room-1', status: 'ACTIVE', requiresApproval: false, autoApproveMaxMinutes: 120 },
      ]),
      classSchedule: { count: vi.fn().mockResolvedValue(0) },
      reservation: { count: vi.fn().mockResolvedValue(0), create },
    };
    const prisma = { $transaction: (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction) };
    const service = new ReservationsService(prisma as unknown as PrismaService, { save, validate } as unknown as DocumentsService);
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    const result = await service.create(student, {
      roomId: 'room-1',
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + 60 * 60_000).toISOString(),
    });
    expect(result.status).toBe('CONFIRMED');
    expect(save).not.toHaveBeenCalled();
    expect(validate).not.toHaveBeenCalled();
  });

  it('neutralizes CSV formula payloads in adminExportCsv and bulk-cancels affected room bookings', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 'res-csv-1',
        status: 'CONFIRMED',
        startsAt: new Date('2030-01-01T09:00:00.000Z'),
        endsAt: new Date('2030-01-01T10:00:00.000Z'),
        createdAt: new Date('2030-01-01T08:00:00.000Z'),
        checkedInAt: null,
        checkedOutAt: null,
        pendingExpiresAt: null,
        organization: '=HYPERLINK("http://evil.test")',
        purpose: '+cmd|\' /C calc\'!A0',
        expectedAttendees: 10,
        rejectionReason: null,
        room: { id: 'room-1', code: 'A1', name: 'Room A1', location: 'A', capacity: 20 },
        user: { id: 'u1', email: 's@campus.edu', fullName: '@attacker', studentId: '12345' },
      },
    ]);
    const updateMany = vi.fn().mockResolvedValue({ count: 2 });
    const inboxUpsert = vi.fn().mockResolvedValue({});
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]),
      reservation: {
        findMany: vi.fn().mockResolvedValue([
          { id: 'r1', userId: 'u1' },
          { id: 'r2', userId: 'u2' },
        ]),
        updateMany,
      },
      inboxNotification: { upsert: inboxUpsert },
    };
    const prisma = {
      reservation: { findMany },
      $transaction: (cb: (t: typeof tx) => Promise<unknown>) => cb(tx),
    };
    const service = new ReservationsService(
      prisma as unknown as PrismaService,
      {} as DocumentsService,
    );

    const csv = await service.adminExportCsv(admin);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.test"")"`);
    expect(csv).toContain(`"'+cmd|' /C calc'!A0"`);
    expect(csv).toContain(`"'@attacker"`);

    const cancelled = await service.cancelAffectedForRoom(
      admin,
      'room-1',
      'AC maintenance',
    );
    expect(cancelled).toEqual({ roomId: 'room-1', cancelledCount: 2 });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'CANCELLED',
          rejectionReason: 'AC maintenance',
        }),
      }),
    );
    expect(inboxUpsert).toHaveBeenCalledTimes(2);
  });

  it('releases a saved file after a conflicting request', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const transaction = { $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]), classSchedule: { count: vi.fn().mockResolvedValue(0) }, reservation: { count: vi.fn().mockResolvedValue(1) } };
    const prisma = { $transaction: (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction) };
    const service = new ReservationsService(prisma as unknown as PrismaService, { validate: vi.fn(), save: vi.fn().mockResolvedValue({ documentKey: 'key' }), remove } as unknown as DocumentsService);
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    await expect(service.create(student, { roomId: 'room-1', startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString() }, {} as Express.Multer.File)).rejects.toMatchObject({ response: { code: 'RESERVATION_CONFLICT' } });
    expect(remove).not.toHaveBeenCalled();
  });

  it('enforces the three pending requests limit before storing a document', async () => {
    const save = vi.fn();
    const count = vi.fn().mockResolvedValue(3);
    const transaction = { $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]), reservation: { count } };
    const prisma = { $transaction: (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction) };
    const service = new ReservationsService(prisma as unknown as PrismaService, { validate: vi.fn(), save } as unknown as DocumentsService);
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    await expect(service.create(student, { roomId: 'room-1', startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + 3_600_000).toISOString() }, {} as Express.Multer.File)).rejects.toMatchObject({ response: { code: 'PENDING_LIMIT' } });
    expect(save).not.toHaveBeenCalled();
    expect(count).toHaveBeenCalledWith({ where: expect.objectContaining({ userId: 'student-1', status: 'PENDING' }) });
  });

  it('expires pending requests during maintenance without issuing writes on student reads', async () => {
    const start = new Date('2030-01-01T09:00:00.000Z');
    vi.useFakeTimers();
    vi.setSystemTime(start);
    try {
      const updateMany = vi.fn().mockResolvedValue({ count: 1 });
      const findMany = vi.fn().mockResolvedValue([]);
      const service = new ReservationsService({ reservation: { updateMany, findMany } } as unknown as PrismaService, {} as DocumentsService);
      await service.mine(student);
      expect(updateMany).not.toHaveBeenCalled();
      await (service as unknown as { maintain: () => Promise<void> }).maintain();
      expect(updateMany).toHaveBeenCalledWith({
        where: { status: 'PENDING', OR: [{ endsAt: { lte: start } }, { pendingExpiresAt: { lte: start } }] },
        data: { status: 'EXPIRED', decidedAt: start },
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('detaches only matching reservation keys and keeps files referenced by change history', async () => {
    const remove = vi.fn();
    const cleanupOrphanedFiles = vi.fn().mockResolvedValue(0);
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const reference = { id: 'request-1', documentKey: 'stored-key' };
    const findMany = vi.fn().mockResolvedValue([]).mockResolvedValueOnce([reference]);
    const snapshot = vi.fn((reads: Promise<unknown>[]) => Promise.all(reads));
    const prisma = {
      reservation: { updateMany, findMany },
      reservationChangeRequest: { findMany: vi.fn().mockResolvedValue([{ documentKey: 'stored-key' }]) },
      facilityIssue: { findMany: vi.fn().mockResolvedValue([{ photoKey: 'photo-key' }]) },
      $transaction: snapshot,
    };
    const service = new ReservationsService(
      prisma as unknown as PrismaService,
      { remove, cleanupOrphanedFiles } as unknown as DocumentsService,
    );
    await (service as unknown as { maintain: () => Promise<void> }).maintain();
    expect(remove).not.toHaveBeenCalled();
    expect(updateMany).toHaveBeenCalledWith({
      where: { AND: [expect.objectContaining({ documentKey: { not: null } }), { OR: [reference] }] },
      data: { documentKey: null },
    });
    expect(snapshot).toHaveBeenCalledWith(expect.any(Array), { isolationLevel: 'RepeatableRead' });
    expect(cleanupOrphanedFiles).toHaveBeenCalledWith(new Set(['stored-key', 'photo-key']));

    cleanupOrphanedFiles.mockClear();
    snapshot.mockRejectedValueOnce(new Error('snapshot unavailable'));
    await (service as unknown as { maintain: () => Promise<void> }).maintain();
    expect(cleanupOrphanedFiles).not.toHaveBeenCalled();
  });
});
