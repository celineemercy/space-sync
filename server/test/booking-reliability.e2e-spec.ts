import 'dotenv/config';
import { issueCheckInToken } from '../src/common/check-in-token.js';
import { ConfigService } from '@nestjs/config';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ReservationsService } from '../src/reservations/reservations.service.js';
import { ClassSchedulesService } from '../src/class-schedules/class-schedules.service.js';
import type { DocumentsService } from '../src/reservations/documents.service.js';

// Use a disposable database. This suite creates and removes only its own records.
describe('Booking reliability with PostgreSQL', () => {
  let prisma: PrismaService;
  let reservations: ReservationsService;
  let schedules: ClassSchedulesService;
  let user: { userId: string; email: string; role: 'STUDENT' };
  let admin: { userId: string; email: string; role: 'ADMIN' };
  let room: { id: string; code: string };
  const roomIds: string[] = [];
  const remove = vi.fn().mockResolvedValue(undefined);
  const startsAt = new Date(Date.now() + 2 * 86_400_000);
  startsAt.setUTCHours(2, 0, 0, 0);
  const endsAt = new Date(startsAt.getTime() + 3_600_000);
  const slot = {
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
  };

  beforeAll(async () => {
    prisma = new PrismaService(
      new ConfigService({ DATABASE_URL: process.env.DATABASE_URL }),
    );
    await prisma.$connect();
    const student = await prisma.user.create({
      data: {
        email: `booking-student-${Date.now()}@example.test`,
        passwordHash: 'unused',
      },
    });
    const manager = await prisma.user.create({
      data: {
        email: `booking-admin-${Date.now()}@example.test`,
        passwordHash: 'unused',
        role: 'ADMIN',
      },
    });
    user = { userId: student.id, email: student.email, role: 'STUDENT' };
    admin = { userId: manager.id, email: manager.email, role: 'ADMIN' };
    reservations = new ReservationsService(prisma, {
      validate: vi.fn().mockResolvedValue('application/pdf'),
      save: vi
        .fn()
        .mockResolvedValue({
          documentKey: 'test-permit',
          documentName: 'permit.pdf',
          documentMime: 'application/pdf',
          documentSize: 8,
        }),
      remove,
    } as unknown as DocumentsService);
    schedules = new ClassSchedulesService(prisma);
  });
  beforeEach(async () => {
    await prisma.reservation.deleteMany({ where: { roomId: { in: roomIds } } });
    await prisma.classSchedule.deleteMany({ where: { roomId: { in: roomIds } } });
    room = await prisma.room.create({
      data: {
        code: `TEST-${Date.now()}-${roomIds.length}`,
        name: 'Test room',
        location: 'Test',
        capacity: 20,
      },
    });
    roomIds.push(room.id);
    remove.mockReset().mockResolvedValue(undefined);
  });
  afterAll(async () => {
    if (prisma) {
      await prisma.reservation.deleteMany({
        where: { roomId: { in: roomIds } },
      });
      await prisma.classSchedule.deleteMany({
        where: { roomId: { in: roomIds } },
      });
      await prisma.room.deleteMany({ where: { id: { in: roomIds } } });
      if (user && admin)
        await prisma.user.deleteMany({
          where: { id: { in: [user.userId, admin.userId] } },
        });
      await prisma.$disconnect();
    }
  });
  const booking = (
    status: 'PENDING' | 'CONFIRMED' | 'EXPIRED' | 'NO_SHOW' = 'CONFIRMED',
  ) =>
    prisma.reservation.create({
      data: {
        userId: user.userId,
        roomId: room.id,
        startsAt,
        endsAt,
        status,
        pendingExpiresAt: startsAt,
      },
    });

  it('rejects an entire recurring series when a later occurrence overlaps a pending booking', async () => {
    await prisma.reservation.create({
      data: {
        userId: user.userId,
        roomId: room.id,
        startsAt: new Date(startsAt.getTime() + 7 * 86_400_000),
        endsAt: new Date(endsAt.getTime() + 7 * 86_400_000),
        status: 'PENDING',
        pendingExpiresAt: startsAt,
      },
    });
    await expect(
      schedules.create({
        roomId: room.id,
        title: 'Class',
        ...slot,
        repeatWeeks: 2,
      }),
    ).rejects.toMatchObject({ response: { code: 'RESERVATION_CONFLICT' } });
    expect(
      await prisma.classSchedule.count({ where: { roomId: room.id } }),
    ).toBe(0);
  });

  it('rejects class edits and imports atomically and preserves an approved booking', async () => {
    const approved = await booking();
    const original = await prisma.classSchedule.create({
      data: {
        roomId: room.id,
        title: 'Original',
        startsAt: new Date(endsAt.getTime() + 3_600_000),
        endsAt: new Date(endsAt.getTime() + 7_200_000),
      },
    });
    await expect(schedules.update(original.id, slot)).rejects.toMatchObject({
      response: { code: 'RESERVATION_CONFLICT' },
    });
    expect(
      (
        await prisma.classSchedule.findUniqueOrThrow({
          where: { id: original.id },
        })
      ).startsAt,
    ).toEqual(original.startsAt);
    const campusDate = new Date(startsAt.getTime() + 7 * 3_600_000)
      .toISOString()
      .slice(0, 10);
    await expect(
      schedules.importBulk({
        items: [
          {
            roomCode: room.code,
            title: 'Free slot',
            date: campusDate,
            startTime: '07:00',
            endTime: '08:00',
          },
          {
            roomCode: room.code,
            title: 'Conflict',
            date: campusDate,
            startTime: '09:00',
            endTime: '10:00',
          },
        ],
      }),
    ).rejects.toMatchObject({ response: { code: 'RESERVATION_CONFLICT' } });
    expect(
      await prisma.classSchedule.count({ where: { roomId: room.id } }),
    ).toBe(1);
    expect(
      (
        await prisma.reservation.findUniqueOrThrow({
          where: { id: approved.id },
        })
      ).status,
    ).toBe('CONFIRMED');
  });

  it('allows adjacent classes and ignores expired pending and terminal bookings', async () => {
    await booking();
    await schedules.create({
      roomId: room.id,
      title: 'Adjacent',
      startsAt: endsAt.toISOString(),
      endsAt: new Date(endsAt.getTime() + 3_600_000).toISOString(),
    });
    await prisma.reservation.updateMany({
      where: { roomId: room.id },
      data: { status: 'PENDING', pendingExpiresAt: new Date(0) },
    });
    await booking('NO_SHOW');
    await expect(
      schedules.create({ roomId: room.id, title: 'Available', ...slot }),
    ).resolves.toMatchObject({ createdCount: 1 });
  });

  it('rechecks legacy class conflicts before approval', async () => {
    const pending = await booking('PENDING');
    await prisma.classSchedule.create({
      data: { roomId: room.id, title: 'Legacy class', startsAt, endsAt },
    });
    await expect(
      reservations.decide(admin, pending.id, 'CONFIRMED'),
    ).rejects.toMatchObject({ response: { code: 'CLASS_SCHEDULE_CONFLICT' } });
    expect(
      (
        await prisma.reservation.findUniqueOrThrow({
          where: { id: pending.id },
        })
      ).status,
    ).toBe('PENDING');
    await expect(
      reservations.decide(admin, pending.id, 'REJECTED', 'Class conflict'),
    ).resolves.toMatchObject({ status: 'REJECTED' });
  });

  it.each(['create', 'edit', 'import'] as const)(
    'serializes concurrent booking and class %s without double-booking',
    async (operation) => {
      const original =
        operation === 'edit'
          ? await prisma.classSchedule.create({
              data: {
                roomId: room.id,
                title: 'Moving class',
                startsAt: new Date(endsAt.getTime() + 3_600_000),
                endsAt: new Date(endsAt.getTime() + 7_200_000),
              },
            })
          : null;
      const change = () =>
        operation === 'create'
          ? schedules.create({ roomId: room.id, title: 'Class', ...slot })
          : operation === 'edit'
            ? schedules.update(original!.id, slot)
            : schedules.importBulk({
                items: [
                  {
                    roomCode: room.code,
                    title: 'Class',
                    date: new Date(startsAt.getTime() + 7 * 3_600_000)
                      .toISOString()
                      .slice(0, 10),
                    startTime: '09:00',
                    endTime: '10:00',
                  },
                ],
              });
      const results = await Promise.allSettled([
        reservations.create(
          user,
          { roomId: room.id, ...slot },
          {} as Express.Multer.File,
        ),
        change(),
      ]);
      expect(
        results.filter((result) => result.status === 'fulfilled'),
      ).toHaveLength(1);
      const failed = results.find(
        (result) => result.status === 'rejected',
      ) as PromiseRejectedResult;
      expect(failed.reason).toMatchObject({
        status: 409,
        response: { code: 'RESERVATION_CONFLICT' },
      });
      const bookings = await prisma.reservation.count({
        where: { roomId: room.id, status: 'PENDING' },
      });
      const classes = await prisma.classSchedule.count({
        where: {
          roomId: room.id,
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
      });
      expect(bookings + classes).toBe(1);
    },
  );

  it('keeps active bookings visible beyond 200 history rows and scopes details to the owner', async () => {
    const oldStart = new Date(Date.now() - 10 * 86_400_000);
    await prisma.reservation.createMany({
      data: Array.from({ length: 205 }, () => ({
        userId: user.userId,
        roomId: room.id,
        startsAt: oldStart,
        endsAt: new Date(oldStart.getTime() + 3_600_000),
        status: 'NO_SHOW' as const,
      })),
    });
    const active = await booking();
    const list = await reservations.minePaged(user, {
      status: 'ACTIVE',
      limit: 50,
    });
    expect(list.items.some((item) => item.id === active.id)).toBe(true);
    const history = await reservations.minePaged(user, {
      status: 'HISTORY',
      limit: 50,
    });
    expect(history.hasMore).toBe(true);
    expect(history.items.some((item) => item.status === 'NO_SHOW')).toBe(true);
    expect(history.items.some((item) => item.id === active.id)).toBe(false);
    const next = await reservations.minePaged(user, {
      status: 'HISTORY',
      limit: 50,
      page: 2,
    });
    expect(
      new Set([...history.items, ...next.items].map((item) => item.id)).size,
    ).toBe(100);
    await expect(reservations.detail(user, active.id)).resolves.toMatchObject({
      id: active.id,
    });
    await expect(
      reservations.detail({ ...user, userId: admin.userId }, active.id),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      (await reservations.minePaged(user, { status: 'NO_SHOW', limit: 50 }))
        .items.length,
    ).toBe(50);
  });

  it.each(['targeted', 'quick'])('requires a live room QR for %s check-in when enabled', async (mode) => {
    vi.stubEnv('CHECK_IN_QR_REQUIRED', 'true');
    vi.stubEnv('CHECK_IN_QR_SECRET', 'x'.repeat(32));
    try {
      const now = Date.now();
      const reservation = await prisma.reservation.create({
        data: {
          userId: user.userId,
          roomId: room.id,
          status: 'CONFIRMED',
          startsAt: new Date(now + 60_000),
          endsAt: new Date(now + 3_600_000),
        },
      });
      const checkIn = (token?: string) => mode === 'targeted'
        ? reservations.checkIn(user, reservation.id, room.code, token)
        : reservations.checkInByRoom(user, room.code, token);
      await expect(checkIn()).rejects.toMatchObject({ response: { code: 'CHECK_IN_QR_INVALID' } });
      await expect(checkIn(issueCheckInToken('another-room', now).token))
        .rejects.toMatchObject({ response: { code: 'CHECK_IN_QR_INVALID' } });
      await expect(checkIn(issueCheckInToken(room.id, now - 60_000).token))
        .rejects.toMatchObject({ response: { code: 'CHECK_IN_QR_INVALID' } });

      const valid = issueCheckInToken(room.id).token;
      const scans = await Promise.allSettled([checkIn(valid), checkIn(valid)]);
      expect(scans.filter((scan) => scan.status === 'fulfilled')).toHaveLength(1);
      expect((await prisma.reservation.findUniqueOrThrow({ where: { id: reservation.id } })).checkedInAt)
        .toBeInstanceOf(Date);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('detaches old no-show documents and retries an interrupted orphan sweep', async () => {
    const old = await prisma.reservation.create({
      data: {
        userId: user.userId,
        roomId: room.id,
        status: 'NO_SHOW',
        startsAt: new Date(Date.now() - 32 * 86_400_000),
        endsAt: new Date(Date.now() - 31 * 86_400_000),
        documentKey: 'old-no-show',
      },
    });
    const recent = await prisma.reservation.create({
      data: {
        userId: user.userId,
        roomId: room.id,
        status: 'NO_SHOW',
        startsAt: new Date(Date.now() - 2 * 86_400_000),
        endsAt: new Date(Date.now() - 86_400_000),
        documentKey: 'recent-no-show',
      },
    });
    const cleanupOrphanedFiles = vi.fn().mockResolvedValue(1)
      .mockRejectedValueOnce(new Error('disk unavailable'));
    const maintenance = new ReservationsService(
      prisma, { cleanupOrphanedFiles } as unknown as DocumentsService,
    ) as unknown as { maintain(): Promise<void> };
    await maintenance.maintain();
    expect(
      (await prisma.reservation.findUniqueOrThrow({ where: { id: old.id } })).documentKey,
    ).toBeNull();
    expect(
      (await prisma.reservation.findUniqueOrThrow({ where: { id: recent.id } })).documentKey,
    ).toBe('recent-no-show');

    await maintenance.maintain();
    expect(cleanupOrphanedFiles).toHaveBeenCalledTimes(2);
    for (const [keys] of cleanupOrphanedFiles.mock.calls) {
      expect(keys.has('recent-no-show')).toBe(true);
      expect(keys.has('old-no-show')).toBe(false);
    }
  });
});
