import 'dotenv/config';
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
import { mkdtemp, rm, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { ChangesService } from '../src/reservations/changes.service.js';
import { IssuesService } from '../src/reservations/issues.service.js';
import { ReservationsService } from '../src/reservations/reservations.service.js';
import { AvailabilityService } from '../src/availability/availability.service.js';
import { DocumentsService } from '../src/reservations/documents.service.js';
import type { NotificationsService } from '../src/notifications/notifications.service.js';
import { campusDay, campusDate } from '../src/common/campus-date.js';

describe('Booking tools with PostgreSQL', () => {
  let db: PrismaService;
  let changes: ChangesService;
  let issues: IssuesService;
  let bookings: ReservationsService;
  let availability: AvailabilityService;
  let directory: string;
  let user: { userId: string; email: string; role: 'STUDENT' };
  let other: typeof user;
  let admin: { userId: string; email: string; role: 'ADMIN' };
  let rooms: { id: string; code: string }[];
  const day = campusDay(campusDate(new Date(Date.now() + 2 * 86400000)));
  const slot = (h: number) => ({
    startsAt: new Date(+day.startsAt + h * 3600000).toISOString(),
    endsAt: new Date(+day.startsAt + (h + 1) * 3600000).toISOString(),
  });
  const pdf = () => {
    const buffer = Buffer.from('%PDF-1.7\npermission\n%%EOF');
    return {
      buffer,
      size: buffer.length,
      mimetype: 'application/pdf',
      originalname: 'permit.pdf',
    } as Express.Multer.File;
  };
  const make = (
    roomId: string,
    hour = 10,
    status: 'PENDING' | 'CONFIRMED' = 'CONFIRMED',
  ) =>
    db.reservation.create({
      data: {
        userId: user.userId,
        roomId,
        ...slot(hour),
        status,
        expectedAttendees: 10,
        pendingExpiresAt: new Date(Date.now() + 12 * 3600000),
      },
    });
  const submit = (id: string) =>
    changes.submit(
      user,
      id,
      { roomId: rooms[1].id, ...slot(14), facilityIds: [] },
      pdf(),
    );
  beforeAll(async () => {
    db = new PrismaService(
      new ConfigService({ DATABASE_URL: process.env.DATABASE_URL }),
    );
    await db.$connect();
    directory = await mkdtemp(join(tmpdir(), 'space-sync-feature-files-'));
    process.env.DOCUMENT_STORAGE_DIR = directory;
    const prefix = `features-${Date.now()}`;
    const accounts = await Promise.all(
      ['student', 'other', 'admin'].map((n) =>
        db.user.create({
          data: {
            email: `${prefix}-${n}@example.test`,
            passwordHash: 'unused',
            role: n === 'admin' ? 'ADMIN' : 'STUDENT',
          },
        }),
      ),
    );
    user = {
      userId: accounts[0].id,
      email: accounts[0].email,
      role: 'STUDENT',
    };
    other = {
      userId: accounts[1].id,
      email: accounts[1].email,
      role: 'STUDENT',
    };
    admin = { userId: accounts[2].id, email: accounts[2].email, role: 'ADMIN' };
    rooms = await Promise.all(
      [0, 1].map((n) =>
        db.room.create({
          data: {
            code: `${prefix}-${n}`,
            name: 'Test room',
            location: 'Test',
            capacity: 20,
          },
        }),
      ),
    );
    const documents = new DocumentsService();
    changes = new ChangesService(db, documents, {
      decision: vi.fn().mockResolvedValue(undefined),
    } as unknown as NotificationsService);
    issues = new IssuesService(db, documents);
    bookings = new ReservationsService(db, documents);
    availability = new AvailabilityService(db);
  });
  const clear = async () => {
    await db.reservationChangeRequest.deleteMany({
      where: { reservation: { userId: user.userId } },
    });
    await db.facilityIssue.deleteMany({ where: { reporterId: user.userId } });
    await db.reservation.deleteMany({
      where: { roomId: { in: rooms.map((r) => r.id) } },
    });
    await db.classSchedule.deleteMany({
      where: { roomId: { in: rooms.map((r) => r.id) } },
    });
  };
  beforeEach(clear);
  afterAll(async () => {
    if (user) {
      await clear();
      await db.room.deleteMany({
        where: { id: { in: rooms.map((r) => r.id) } },
      });
      await db.user.deleteMany({
        where: { id: { in: [user.userId, other.userId, admin.userId] } },
      });
    }
    await db?.$disconnect();
    if (directory) await rm(directory, { recursive: true, force: true });
    delete process.env.DOCUMENT_STORAGE_DIR;
  });
  it('preserves an approved change attachment after reservation retention', async () => {
    const reservation = await make(rooms[0].id);
    await submit(reservation.id);
    const change = await db.reservationChangeRequest.findFirstOrThrow({
      where: { reservationId: reservation.id },
    });
    await changes.decide(admin, change.id, 'APPROVED');
    const file = join(directory, change.documentKey);
    const old = new Date(Date.now() - 31 * 86400000);
    await utimes(file, old, old);
    await db.reservation.update({
      where: { id: reservation.id },
      data: { startsAt: old, endsAt: new Date(+old + 3600000), checkedInAt: old },
    });
    const maintenance = bookings as unknown as { maintain: () => Promise<void> };
    await maintenance.maintain();
    const current = await db.reservation.findUniqueOrThrow({ where: { id: reservation.id } });
    expect(current.documentKey).toBeNull();
    const attachment = await changes.document(user, change.id);
    const content = [];
    for await (const bytes of attachment.stream) content.push(bytes);
    expect(Buffer.concat(content)).toEqual(pdf().buffer);

    await db.reservationChangeRequest.delete({ where: { id: change.id } });
    await maintenance.maintain();
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('requires a fresh document and leaves the original unchanged', async () => {
    const r = await make(rooms[0].id);
    await expect(
      changes.submit(user, r.id, {
        roomId: rooms[1].id,
        ...slot(14),
        facilityIds: [],
      }),
    ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });
    expect(
      (await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).roomId,
    ).toBe(r.roomId);
  });
  it('edits PENDING atomically without resetting its expiry', async () => {
    const r = await make(rooms[0].id, 10, 'PENDING');
    const updated = await submit(r.id);
    expect(updated.room.id).toBe(rooms[1].id);
    expect(updated.status).toBe('PENDING');
    expect(updated.pendingExpiresAt).toBe(r.pendingExpiresAt!.toISOString());
  });
  it('retains the original hold when a pending edit conflicts', async () => {
    const r = await make(rooms[0].id, 10, 'PENDING');
    await make(rooms[1].id, 14);
    await expect(submit(r.id)).rejects.toMatchObject({
      response: { code: 'RESERVATION_CONFLICT' },
    });
    expect(
      (await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).roomId,
    ).toBe(r.roomId);
  });
  it('leaves the destination open and checks it again at approval', async () => {
    const r = await make(rooms[0].id);
    await submit(r.id);
    const [c] = await changes.list(user, r.id);
    expect(c).not.toHaveProperty('documentKey');
    await bookings.create(other, { roomId: rooms[1].id, ...slot(14) }, pdf());
    await expect(changes.decide(admin, c.id, 'APPROVED')).rejects.toMatchObject(
      { response: { code: 'RESERVATION_CONFLICT' } },
    );
    expect(
      (await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).roomId,
    ).toBe(r.roomId);
  });
  it('serializes two admins and applies approval exactly once', async () => {
    const r = await make(rooms[0].id);
    await submit(r.id);
    const [c] = await changes.list(user, r.id);
    const result = await Promise.allSettled([
      changes.decide(admin, c.id, 'APPROVED'),
      changes.decide(admin, c.id, 'APPROVED'),
    ]);
    expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      (await db.reservation.findUniqueOrThrow({ where: { id: r.id } })).roomId,
    ).toBe(rooms[1].id);
  });
  it('permits only one pending change, supports withdrawal and enforces ownership', async () => {
    const r = await make(rooms[0].id);
    const result = await Promise.allSettled([submit(r.id), submit(r.id)]);
    expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [c] = await changes.list(user, r.id);
    await expect(changes.document(other, c.id)).rejects.toMatchObject({
      status: 404,
    });
    expect(await changes.list(other, r.id)).toHaveLength(0);
    await changes.decide(user, c.id, 'WITHDRAWN');
    expect((await changes.list(user, r.id))[0].status).toBe('WITHDRAWN');
  });
  it('expires requests when the reservation is cancelled or checked in', async () => {
    const r = await make(rooms[0].id);
    await submit(r.id);
    await bookings.cancel(user, r.id);
    expect((await changes.list(user, r.id))[0].status).toBe('EXPIRED');
    const next = await make(rooms[0].id);
    await submit(next.id);
    await db.reservation.update({
      where: { id: next.id },
      data: { checkedInAt: new Date() },
    });
    expect((await changes.list(user, next.id))[0].status).toBe('EXPIRED');
  });
  it('checks class schedules added after the change was submitted', async () => {
    const r = await make(rooms[0].id);
    await submit(r.id);
    const [c] = await changes.list(user, r.id);
    await db.classSchedule.create({
      data: { roomId: rooms[1].id, ...slot(14), title: 'Class' },
    });
    await expect(changes.decide(admin, c.id, 'APPROVED')).rejects.toMatchObject(
      { response: { code: 'RESERVATION_CONFLICT' } },
    );
  });
  it('suggests times only on the same day within 08–20, with the original duration', async () => {
    const r = await make(rooms[0].id);
    const result = await availability.alternatives(user, {
      roomId: rooms[0].id,
      reservationId: r.id,
      ...slot(10),
      minCapacity: 10,
    });
    expect(
      result.suggestions.filter((s) => s.kind === 'TIME').length,
    ).toBeGreaterThan(0);
    for (const s of result.suggestions.filter((s) => s.kind === 'TIME')) {
      expect(Date.parse(s.startsAt)).toBeGreaterThanOrEqual(
        +day.startsAt + 8 * 3600000,
      );
      expect(Date.parse(s.endsAt)).toBeLessThanOrEqual(
        +day.startsAt + 20 * 3600000,
      );
      expect(Date.parse(s.endsAt) - Date.parse(s.startsAt)).toBe(3600000);
    }
    await expect(
      availability.alternatives(other, { reservationId: r.id, ...slot(10) }),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('accepts reports without a reservation/photo, and privately tracks the full workflow', async () => {
    const issue = await issues.create(user, {
      roomId: rooms[0].id,
      description: 'AC tidak dingin',
    });
    expect(issue.photo).toBeNull();
    await expect(issues.detail(other, issue.id)).rejects.toMatchObject({
      status: 404,
    });
    expect((await issues.list(other, {})).items).toHaveLength(0);
    await issues.update(admin, issue.id, {
      status: 'IN_PROGRESS',
      note: 'Teknisi dijadwalkan',
    });
    const done = await issues.update(admin, issue.id, {
      status: 'RESOLVED',
      note: 'Sudah diperbaiki',
    });
    expect(done.updates.map((u) => u.status)).toEqual([
      'NEW',
      'IN_PROGRESS',
      'RESOLVED',
    ]);
    expect(
      (await db.room.findUniqueOrThrow({ where: { id: rooms[0].id } })).status,
    ).toBe('ACTIVE');
  });
  it('requires rejection reasons and serializes competing status updates', async () => {
    const issue = await issues.create(user, {
      roomId: rooms[0].id,
      description: 'Lampu berkedip',
    });
    await expect(
      issues.update(admin, issue.id, { status: 'REJECTED' }),
    ).rejects.toMatchObject({ status: 400 });
    const result = await Promise.allSettled([
      issues.update(admin, issue.id, { status: 'IN_PROGRESS' }),
      issues.update(admin, issue.id, { status: 'IN_PROGRESS' }),
    ]);
    expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(
      issues.update(user, issue.id, { status: 'RESOLVED' }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it('rejects PDFs or forged images supplied as issue photos', async () => {
    await expect(
      issues.create(
        user,
        { roomId: rooms[0].id, description: 'Foto palsu' },
        { ...pdf(), originalname: 'fake.png', mimetype: 'image/png' },
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      issues.create(
        user,
        { roomId: rooms[0].id, description: 'Bukan foto' },
        pdf(),
      ),
    ).rejects.toMatchObject({ status: 400 });
  });
});
