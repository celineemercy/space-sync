import 'reflect-metadata';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from './app.setup.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthService } from './auth/auth.service.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { WebSessionService } from './auth/web-session.service.js';
import { AvailabilityController } from './availability/availability.controller.js';
import { AvailabilityService } from './availability/availability.service.js';
import { activeReservationOverlap } from './common/active-reservation-overlap.js';
import {
  computePendingExpiresAt,
  MAX_BOOKING_DURATION_MS,
  MAX_BOOKING_HORIZON_MS,
  PENDING_EXPIRY_MS,
  validateBookingWindow,
} from './common/booking-policy.js';
import { AppThrottlerGuard } from './common/app-throttler.guard.js';
import { RedisThrottlerStorage } from './common/redis-throttler.storage.js';
import { UploadLimiterService } from './common/upload-limiter.service.js';
import { HealthController } from './health/health.controller.js';
import { NotificationsService } from './notifications/notifications.service.js';
import { PrismaService } from './prisma/prisma.service.js';
import { BookingUploadLimitGuard } from './reservations/booking-upload.guard.js';
import { ChangesService } from './reservations/changes.service.js';
import { DocumentsService } from './reservations/documents.service.js';
import { IssuesService } from './reservations/issues.service.js';
import { ReservationsController } from './reservations/reservations.controller.js';
import { ReservationsService } from './reservations/reservations.service.js';
import { StagingCleanupInterceptor } from './reservations/staging-cleanup.interceptor.js';
import { RoomsController } from './rooms/rooms.controller.js';
import { RoomsService } from './rooms/rooms.service.js';
import { StudentRegistrationService } from './auth/student-registration.service.js';
import { JwtService } from '@nestjs/jwt';

const studentA = {
  userId: 'student-a',
  email: 'student-a@example.test',
  role: 'STUDENT' as const,
};
const studentB = {
  userId: 'student-b',
  email: 'student-b@example.test',
  role: 'STUDENT' as const,
};
const adminUser = {
  userId: 'admin-1',
  email: 'admin@example.test',
  role: 'ADMIN' as const,
};

const VALID_PDF = Buffer.from(
  '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
);
const VALID_PNG = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]),
  Buffer.from('IHDR'),
  Buffer.alloc(16),
  Buffer.from('IEND'),
]);
const VALID_JPG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(32),
  Buffer.from([0xff, 0xd9]),
]);

const sampleRoom = {
  id: 'room-1',
  code: 'R101',
  name: 'Room 101',
  location: 'Building A',
  capacity: 20,
  description: null,
  roomFacilities: [],
};

afterEach(() => {
  vi.useRealTimers();
});

describe('Booking boundary dates, long bookings, and pending expiry', () => {
  it('allows exact 30-day horizon and exact 8-hour duration, and rejects 1ms beyond either', () => {
    const now = Date.parse('2026-12-13T12:00:00.000Z');
    const exactHorizon = new Date(now + MAX_BOOKING_HORIZON_MS);
    const exactDurationEnd = new Date(exactHorizon.getTime() + MAX_BOOKING_DURATION_MS);

    expect(() =>
      validateBookingWindow(exactHorizon, exactDurationEnd, now, 'booking'),
    ).not.toThrow();

    const beyondHorizon = new Date(now + MAX_BOOKING_HORIZON_MS + 1);
    expect(() =>
      validateBookingWindow(
        beyondHorizon,
        new Date(beyondHorizon.getTime() + 3_600_000),
        now,
        'booking',
      ),
    ).toThrow(/30 days/i);

    const beyondDurationEnd = new Date(
      exactHorizon.getTime() + MAX_BOOKING_DURATION_MS + 1,
    );
    expect(() =>
      validateBookingWindow(exactHorizon, beyondDurationEnd, now, 'booking'),
    ).toThrow(/eight hours/i);

    expect(() =>
      validateBookingWindow(
        new Date(now),
        new Date(now + 3_600_000),
        now,
        'booking',
      ),
    ).toThrow(/future/i);
  });

  it('sets pendingExpiresAt to the earlier of 24 hours or startsAt', () => {
    const now = Date.parse('2026-12-13T12:00:00.000Z');
    const inTwoHours = new Date(now + 2 * 3_600_000);
    const inThreeDays = new Date(now + 3 * 86_400_000);

    expect(computePendingExpiresAt(inTwoHours, now).getTime()).toBe(
      inTwoHours.getTime(),
    );
    expect(computePendingExpiresAt(inThreeDays, now).getTime()).toBe(
      now + PENDING_EXPIRY_MS,
    );
  });

  it('locks both User and Room rows inside the transaction and enforces 3-pending quota race guard', async () => {
    vi.useFakeTimers();
    const now = Date.parse('2026-12-13T12:00:00.000Z');
    vi.setSystemTime(now);

    const queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ id: studentA.userId }])
      .mockResolvedValueOnce([{ id: 'room-1' }]);
    const reservationCount = vi
      .fn()
      .mockResolvedValueOnce(2) // pendingCount < 3
      .mockResolvedValueOnce(0); // reservationConflict
    const save = vi.fn().mockResolvedValue({
      documentKey: 'doc-key',
      documentName: 'permit.pdf',
      documentMime: 'application/pdf',
      documentSize: VALID_PDF.length,
    });
    const create = vi.fn().mockResolvedValue({
      id: 'res-1',
      userId: studentA.userId,
      roomId: 'room-1',
      startsAt: new Date(now + 2 * 3_600_000),
      endsAt: new Date(now + 3 * 3_600_000),
      status: 'PENDING',
      createdAt: new Date(now),
      cancelledAt: null,
      decidedAt: null,
      decidedById: null,
      rejectionReason: null,
      pendingExpiresAt: new Date(now + 2 * 3_600_000),
      policyReviewRequired: false,
      documentKey: 'doc-key',
      documentName: 'permit.pdf',
      documentMime: 'application/pdf',
      documentSize: VALID_PDF.length,
      room: { id: 'room-1', code: 'R101', name: 'Room 101', location: 'A', capacity: 20 },
    });

    const tx = {
      $queryRaw: queryRaw,
      classSchedule: { count: vi.fn().mockResolvedValue(0) },
      reservation: { count: reservationCount, create },
    };
    const prisma = {
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    };
    const service = new ReservationsService(
      prisma as unknown as PrismaService,
      { validate: vi.fn().mockResolvedValue('application/pdf'), save, remove: vi.fn() } as unknown as DocumentsService,
    );

    await service.create(
      studentA,
      {
        roomId: 'room-1',
        startsAt: new Date(now + 2 * 3_600_000).toISOString(),
        endsAt: new Date(now + 3 * 3_600_000).toISOString(),
      },
      { buffer: VALID_PDF, size: VALID_PDF.length, originalname: 'permit.pdf' } as Express.Multer.File,
    );

    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(String(queryRaw.mock.calls[0][0])).toContain('"User"');
    expect(String(queryRaw.mock.calls[1][0])).toContain('"Room"');
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          pendingExpiresAt: new Date(now + 2 * 3_600_000),
        }),
      }),
    );
  });

  it('prevents expired pending requests from blocking availability or being approved', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-13T12:00:00.000Z');
    vi.setSystemTime(now);

    const overlap = activeReservationOverlap(
      new Date('2026-12-14T09:00:00.000Z'),
      new Date('2026-12-14T10:00:00.000Z'),
    );
    expect(overlap).toEqual({
      OR: [
        { status: 'CONFIRMED', OR: [{ checkedOutAt: null }, { checkedOutAt: { gt: new Date('2026-12-14T09:00:00.000Z') } }] },
        { status: 'PENDING', pendingExpiresAt: { gt: now } },
      ],
      startsAt: { lt: new Date('2026-12-14T10:00:00.000Z') },
      endsAt: { gt: new Date('2026-12-14T09:00:00.000Z') },
    });

    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const tx = {
      classSchedule: { count: vi.fn().mockResolvedValue(0) },
      reservation: {
        findUnique: vi.fn().mockResolvedValue({ roomId: 'room-1' }),
        updateMany,
      },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]),
    };
    const service = new ReservationsService(
      { $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx) } as unknown as PrismaService,
      {} as DocumentsService,
    );

    await expect(service.decide(adminUser, 'expired-req', 'CONFIRMED')).rejects.toMatchObject({
      response: { code: 'REQUEST_ALREADY_DECIDED' },
    });
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'expired-req',
          status: 'PENDING',
          pendingExpiresAt: { gt: now },
        }),
      }),
    );
  });

  it('enforces reservation and document ownership across accounts', async () => {
    const prisma = {
      reservation: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'res-a',
          userId: studentA.userId,
          status: 'PENDING',
          documentKey: 'key-a',
          documentMime: 'application/pdf',
          documentName: 'permit.pdf',
        }),
      },
    };
    const read = vi.fn().mockResolvedValue(VALID_PDF);
    const service = new ReservationsService(
      prisma as unknown as PrismaService,
      { read } as unknown as DocumentsService,
    );

    await expect(service.cancel(studentB, 'res-a')).rejects.toMatchObject({
      response: { code: 'RESERVATION_FORBIDDEN' },
    });
    await expect(service.document(studentB, 'res-a')).rejects.toMatchObject({
      response: { code: 'DOCUMENT_NOT_FOUND' },
    });
    await expect(service.document(studentA, 'res-a')).resolves.toMatchObject({
      mime: 'application/pdf',
      name: 'permit.pdf',
    });
    await expect(service.document(adminUser, 'res-a')).resolves.toMatchObject({
      mime: 'application/pdf',
      name: 'permit.pdf',
    });
  });
});

describe('Malicious/oversized uploads and stale staging cleanup', () => {
  it('validates content structure and rejects spoofed, polyglot, blocked-extension, and oversized files', async () => {
    const service = new DocumentsService();

    await expect(
      service.validate({ buffer: VALID_PDF, size: VALID_PDF.length, mimetype: 'application/pdf', originalname: 'permit.pdf' } as Express.Multer.File),
    ).resolves.toBe('application/pdf');
    await expect(
      service.validate({ buffer: VALID_PNG, size: VALID_PNG.length, mimetype: 'image/png', originalname: 'scan.png' } as Express.Multer.File),
    ).resolves.toBe('image/png');
    await expect(
      service.validate({ buffer: VALID_JPG, size: VALID_JPG.length, mimetype: 'image/jpeg', originalname: 'scan.jpg' } as Express.Multer.File),
    ).resolves.toBe('image/jpeg');

    // HTML / SVG disguised as PDF
    const htmlPayload = Buffer.from('<html><script>alert(1)</script></html>');
    await expect(
      service.validate({ buffer: htmlPayload, size: htmlPayload.length, mimetype: 'application/pdf', originalname: 'permit.pdf' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });

    // Blocked extension with valid PDF bytes
    await expect(
      service.validate({ buffer: VALID_PDF, size: VALID_PDF.length, mimetype: 'application/pdf', originalname: 'evil.html' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });

    // Mismatched declared MIME vs sniffed magic bytes
    await expect(
      service.validate({ buffer: VALID_PDF, size: VALID_PDF.length, mimetype: 'image/png', originalname: 'permit.png' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });

    // Truncated PDF missing %%EOF (> 32 bytes)
    const truncatedPdf = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Length 999 >>\nendobj\n');
    await expect(
      service.validate({ buffer: truncatedPdf, size: truncatedPdf.length, mimetype: 'application/pdf', originalname: 'broken.pdf' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });

    // Truncated PNG missing IEND (> 32 bytes)
    const truncatedPng = Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]),
      Buffer.from('IHDR'),
      Buffer.alloc(32),
    ]);
    await expect(
      service.validate({ buffer: truncatedPng, size: truncatedPng.length, mimetype: 'image/png', originalname: 'broken.png' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });

    // Oversized file (> 10 MB)
    await expect(
      service.validate({ buffer: VALID_PDF, size: 10 * 1024 * 1024 + 1, mimetype: 'application/pdf', originalname: 'big.pdf' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });
  });

  it('removes abandoned staging files older than threshold while keeping active ones', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'space-sync-stage-test-'));
    const previousDir = process.env.DOCUMENT_STORAGE_DIR;
    process.env.DOCUMENT_STORAGE_DIR = tempDir;
    try {
      const stageDir = join(tempDir, 'staging');
      await (await import('node:fs/promises')).mkdir(stageDir, { recursive: true });
      const staleFile = join(stageDir, 'abandoned');
      const freshFile = join(stageDir, 'active');
      await writeFile(staleFile, VALID_PDF);
      await writeFile(freshFile, VALID_PDF);
      const oldTime = new Date(Date.now() - 30 * 60 * 1000);
      await utimes(staleFile, oldTime, oldTime);

      const service = new DocumentsService();
      const removed = await service.cleanupStaleStaging(15 * 60 * 1000);
      expect(removed).toBe(1);
      expect(await readdir(stageDir)).toEqual(['active']);
    } finally {
      if (previousDir === undefined) delete process.env.DOCUMENT_STORAGE_DIR;
      else process.env.DOCUMENT_STORAGE_DIR = previousDir;
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe('Redis limiter concurrency, hourly quota, and fail-closed outages', () => {
  it('enforces 1 concurrent upload and 5 attempts/hour per account independently across accounts', async () => {
    const limiter = new UploadLimiterService();

    const permitA = await limiter.acquire('student-a');
    // Same account concurrent upload rejected
    await expect(limiter.acquire('student-a')).rejects.toMatchObject({
      status: 429,
      response: { code: 'UPLOAD_IN_PROGRESS' },
    });
    // Another account is unaffected
    const permitB = await limiter.acquire('student-b');
    await permitB.release();
    await permitA.release();

    // Attempts 2..5 succeed for student-a
    for (let attempt = 2; attempt <= 5; attempt++) {
      const permit = await limiter.acquire('student-a');
      await permit.release();
    }
    // 6th attempt in the hour fails with 429 UPLOAD_RATE_LIMITED
    await expect(limiter.acquire('student-a')).rejects.toMatchObject({
      status: 429,
      response: { code: 'UPLOAD_RATE_LIMITED' },
    });
  });

  it('fails closed with 503 when Redis is unavailable for throttler and upload limiter', async () => {
    const failingRedis = {
      set: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      eval: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      quit: vi.fn(),
      disconnect: vi.fn(),
    };

    const storage = new RedisThrottlerStorage(failingRedis as never);
    await expect(
      storage.increment('127.0.0.1', 60_000, 120, 0, 'default'),
    ).rejects.toMatchObject({
      status: 503,
      response: { code: 'RATE_LIMIT_UNAVAILABLE' },
    });

    const uploadLimiter = new UploadLimiterService(undefined, failingRedis);
    await expect(uploadLimiter.acquire('student-a')).rejects.toMatchObject({
      status: 503,
      response: { code: 'RATE_LIMIT_UNAVAILABLE' },
    });
  });
});

describe('HTTP security integration: limiter outages, auth limits, download headers, and pagination', () => {
  let app: INestApplication | undefined;
  let tempDir: string | undefined;

  afterEach(async () => {
    if (app) {
      await app.close();
      app = undefined;
    }
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
      tempDir = undefined;
      delete process.env.DOCUMENT_STORAGE_DIR;
    }
  });

  async function createTestApp(options: {
    redisFailing?: boolean;
    authUser?: typeof studentA | typeof adminUser;
  } = {}) {
    tempDir = await mkdtemp(join(tmpdir(), 'space-sync-http-test-'));
    process.env.DOCUMENT_STORAGE_DIR = tempDir;
    const activeUser = options.authUser ?? studentA;

    const prismaMock = {
      $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
      room: {
        findMany: vi.fn().mockResolvedValue([sampleRoom]),
        count: vi.fn().mockResolvedValue(3),
      },
      reservation: {
        findMany: vi.fn().mockResolvedValue([]),
        count: vi.fn().mockResolvedValue(2),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        findUnique: vi.fn().mockResolvedValue({
          userId: studentA.userId,
          documentKey: 'doc-1',
          documentMime: 'application/pdf',
          documentName: 'evil"name\r\n.pdf',
        }),
      },
    };

    const documentsMock = {
      validate: vi.fn().mockResolvedValue('application/pdf'),
      save: vi.fn(),
      read: vi.fn().mockResolvedValue(VALID_PDF),
      remove: vi.fn(),
      cleanupStaleStaging: vi.fn().mockResolvedValue(0),
    };

    const failingRedis = {
      set: vi.fn().mockRejectedValue(new Error('redis down')),
      eval: vi.fn().mockRejectedValue(new Error('redis down')),
      quit: vi.fn(),
      disconnect: vi.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              CORS_ORIGIN: 'http://localhost:8081',
            }),
          ],
        }),
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: 120 }],
          ...(options.redisFailing
            ? { storage: new RedisThrottlerStorage(failingRedis as never) }
            : {}),
        }),
      ],
      controllers: [
        HealthController,
        AuthController,
        AvailabilityController,
        RoomsController,
        ReservationsController,
      ],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: AuthService,
          useValue: {
            login: vi.fn().mockResolvedValue({ accessToken: 'tok', user: activeUser }),
            register: vi.fn().mockResolvedValue({ accessToken: 'tok', user: activeUser }),
          },
        },
        { provide: NotificationsService, useValue: { register: vi.fn(), remove: vi.fn() } },
        { provide: WebSessionService, useValue: { allowedOrigins: ['http://localhost:8081'], cookieSecure: false } },
        { provide: DocumentsService, useValue: documentsMock },
        {
          provide: UploadLimiterService,
          useValue: options.redisFailing
            ? new UploadLimiterService(undefined, failingRedis)
            : new UploadLimiterService(),
        },
        BookingUploadLimitGuard,
        StagingCleanupInterceptor,
        RoomsService,
        AvailabilityService,
        ReservationsService,
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp: () => { getRequest: () => { user?: unknown } } }) => {
          context.switchToHttp().getRequest().user = activeUser;
          return true;
        },
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    return app;
  }

  it('fails closed with 503 on auth and booking writes when Redis limiter is unavailable, while health stays 200', async () => {
    const server = (await createTestApp({ redisFailing: true })).getHttpServer();

    await request(server).get('/api/v1/health').expect(200);
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'student@example.test', password: 'password12345' })
      .expect(503);
    await request(server)
      .post('/api/v1/auth/register')
      .send({ email: 'new@example.test', password: 'password12345' })
      .expect(503);
    await request(server).post('/api/v1/reservations').expect(503);
  });

  it('enforces 5 attempts/minute per IP on login and registration', async () => {
    const server = (await createTestApp()).getHttpServer();

    for (let i = 0; i < 5; i++) {
      await request(server)
        .post('/api/v1/auth/login')
        .send({ email: 'student@example.test', password: 'password12345' })
        .expect(201);
    }
    await request(server)
      .post('/api/v1/auth/login')
      .send({ email: 'student@example.test', password: 'password12345' })
      .expect(429);

    for (let i = 0; i < 5; i++) {
      await request(server)
        .post('/api/v1/auth/register')
        .send({ email: `student-${i}@example.test`, password: 'password12345' })
        .expect(201);
    }
    await request(server)
      .post('/api/v1/auth/register')
      .send({ email: 'student-6@example.test', password: 'password12345' })
      .expect(429);
  });

  it('serves permission documents as downloads with sanitized attachment headers and sandbox CSP', async () => {
    const server = (await createTestApp()).getHttpServer();

    const response = await request(server)
      .get('/api/v1/reservations/res-1/document')
      .expect(200);

    expect(response.headers['content-type']).toContain('application/pdf');
    expect(response.headers['content-disposition']).toMatch(/^attachment; filename="[^"]+\.pdf"/);
    expect(response.headers['content-disposition']).not.toContain('inline');
    expect(response.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['cache-control']).toBe('private, no-store');
  });

  it('cleans up staged temp files when DTO validation rejects an upload', async () => {
    const server = (await createTestApp()).getHttpServer();

    await request(server)
      .post('/api/v1/reservations')
      .attach('document', VALID_PDF, { filename: 'permit.pdf', contentType: 'application/pdf' })
      .field('roomId', '')
      .field('startsAt', 'not-a-date')
      .field('endsAt', 'also-not-a-date')
      .expect(400);

    const stageDir = join(tempDir!, 'staging');
    const files = await readdir(stageDir).catch(() => []);
    expect(files).toEqual([]);
  });

  it('enforces pagination bounds, facilityIds array caps, and preserves v1.1.1 response shapes', async () => {
    const server = (await createTestApp()).getHttpServer();
    const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const endsAt = new Date(Date.now() + 2 * 86_400_000 + 3_600_000).toISOString();

    // v1.1.1 shapes preserved
    const v1Rooms = await request(server).get('/api/v1/rooms').expect(200);
    expect(Array.isArray(v1Rooms.body)).toBe(true);

    const v1Avail = await request(server)
      .get('/api/v1/rooms/availability')
      .query({ startsAt, endsAt })
      .expect(200);
    expect(Array.isArray(v1Avail.body.rooms)).toBe(true);

    const v1Mine = await request(server).get('/api/v1/reservations/mine').expect(200);
    expect(Array.isArray(v1Mine.body)).toBe(true);

    // New bounded paginated endpoints
    const pagedRooms = await request(server)
      .get('/api/v1/rooms/paged')
      .query({ page: '1', limit: '2' })
      .expect(200);
    expect(pagedRooms.body).toMatchObject({
      total: 3,
      page: 1,
      limit: 2,
      hasMore: true,
    });
    expect(Array.isArray(pagedRooms.body.items)).toBe(true);

    const pagedAvail = await request(server)
      .get('/api/v1/rooms/availability/paged')
      .query({ startsAt, endsAt, page: '1', limit: '2' })
      .expect(200);
    expect(pagedAvail.body).toMatchObject({
      startsAt,
      endsAt,
      total: 3,
      page: 1,
      limit: 2,
      hasMore: true,
    });

    const pagedMine = await request(server)
      .get('/api/v1/reservations/mine/paged')
      .query({ page: '1', limit: '1', status: 'HISTORY' })
      .expect(200);
    expect(pagedMine.body).toMatchObject({
      total: 2,
      page: 1,
      limit: 1,
      hasMore: true,
    });

    // Reject oversized page limits and excessive facilityIds arrays (> 20)
    await request(server).get('/api/v1/rooms/paged').query({ limit: '51' }).expect(400);
    await request(server).get('/api/v1/reservations/mine/paged').query({ limit: '51' }).expect(400);
    const tooManyFacilities = Array.from({ length: 21 }, (_, i) => `fac-${i}`).join(',');
    await request(server)
      .get('/api/v1/rooms')
      .query({ facilityIds: tooManyFacilities })
      .expect(400);
    await request(server)
      .get('/api/v1/rooms/availability')
      .query({ startsAt, endsAt, facilityIds: tooManyFacilities })
      .expect(400);
  });

  it('enforces IP-only throttling on public auth routes even when rotating valid Bearer tokens', async () => {
    const jwtSecret = 'test-jwt-secret-with-at-least-thirty-two-characters';
    const jwt = new JwtService({ secret: jwtSecret });
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              JWT_SECRET: jwtSecret,
              CORS_ORIGIN: 'http://localhost:8081',
            }),
          ],
        }),
        ThrottlerModule.forRoot({
          throttlers: [
            { name: 'default', ttl: 60_000, limit: 120 },
            { name: 'ip-burst', ttl: 60_000, limit: 2_000 },
          ],
        }),
      ],
      controllers: [AuthController],
      providers: [
        { provide: APP_GUARD, useClass: AppThrottlerGuard },
        {
          provide: AuthService,
          useValue: {
            login: vi.fn().mockResolvedValue({ accessToken: 'tok', user: studentA }),
          },
        },
        { provide: NotificationsService, useValue: { register: vi.fn(), remove: vi.fn() } },
        {
          provide: WebSessionService,
          useValue: {
            allowedOrigins: ['http://localhost:8081'],
            cookieSecure: false,
            lookupThrottleUserId: vi.fn().mockReturnValue(null),
          },
        },
      ],
    }).compile();

    const localApp = moduleRef.createNestApplication();
    configureApp(localApp);
    await localApp.init();
    try {
      const server = localApp.getHttpServer();
      for (let i = 0; i < 5; i++) {
        const rotatingToken = jwt.sign({ sub: `attacker-${i}` }, { algorithm: 'HS256' });
        await request(server)
          .post('/api/v1/auth/login')
          .set('Authorization', `Bearer ${rotatingToken}`)
          .send({ email: 'student@example.test', password: 'password12345' })
          .expect(201);
      }
      const sixthToken = jwt.sign({ sub: 'attacker-5' }, { algorithm: 'HS256' });
      await request(server)
        .post('/api/v1/auth/login')
        .set('Authorization', `Bearer ${sixthToken}`)
        .send({ email: 'student@example.test', password: 'password12345' })
        .expect(429);
    } finally {
      await localApp.close();
    }
  });
});

describe('Security hardening regressions: cursors, ENOENT, prefix match, existing registration, and early checkout', () => {
  it('rejects foreign or unknown cursors with 400 INVALID_CURSOR and maps missing files to 404', async () => {
    const enoent = Object.assign(new Error('missing'), { code: 'ENOENT' });
    const changes = new ChangesService(
      {
        reservationChangeRequest: {
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          findFirst: vi.fn().mockResolvedValue(null),
          findMany: vi.fn().mockResolvedValue([]),
        },
      } as never,
      { openStream: vi.fn().mockRejectedValue(enoent) } as never,
      { decision: vi.fn() } as never,
    );
    await expect(
      changes.list(studentA, undefined, { cursor: 'other-user-change' }),
    ).rejects.toMatchObject({ status: 400, response: { code: 'INVALID_CURSOR' } });

    const changesDoc = new ChangesService(
      {
        reservationChangeRequest: {
          findFirst: vi.fn().mockResolvedValue({
            documentKey: 'missing-key',
            documentMime: 'application/pdf',
            documentName: 'permit.pdf',
          }),
        },
      } as never,
      { openStream: vi.fn().mockRejectedValue(enoent) } as never,
      { decision: vi.fn() } as never,
    );
    await expect(changesDoc.document(studentA, 'c1')).rejects.toMatchObject({
      status: 404,
      response: { code: 'DOCUMENT_NOT_FOUND' },
    });

    const issues = new IssuesService(
      {
        facilityIssue: {
          findFirst: vi.fn().mockResolvedValue(null),
          findMany: vi.fn().mockResolvedValue([]),
        },
      } as never,
      { openStream: vi.fn().mockRejectedValue(enoent) } as never,
    );
    await expect(
      issues.list(studentA, {}, 'other-user-issue'),
    ).rejects.toMatchObject({ status: 400, response: { code: 'INVALID_CURSOR' } });

    const issuesPhoto = new IssuesService(
      {
        facilityIssue: {
          findFirst: vi.fn().mockResolvedValue({
            photoKey: 'missing-photo',
            photoMime: 'image/jpeg',
            photoName: 'broken.jpg',
          }),
        },
      } as never,
      { openStream: vi.fn().mockRejectedValue(enoent) } as never,
    );
    await expect(issuesPhoto.photo(studentA, 'i1')).rejects.toMatchObject({
      status: 404,
      response: { code: 'PHOTO_NOT_FOUND' },
    });
  });

  it('requires exact startsWith prefix for throttler read fail-open', async () => {
    const failingRedis = {
      eval: vi.fn().mockRejectedValue(new Error('down')),
      quit: vi.fn(),
      disconnect: vi.fn(),
    };
    const storage = new RedisThrottlerStorage(failingRedis as never, {
      failOpenKeyPrefix: 'read:',
    });
    await expect(
      storage.increment('read:abc', 60_000, 10, 0, 'default'),
    ).resolves.toMatchObject({ totalHits: 1, isBlocked: false });
    await expect(
      storage.increment('write:read:abc', 60_000, 10, 0, 'default'),
    ).rejects.toMatchObject({ status: 503, response: { code: 'RATE_LIMIT_UNAVAILABLE' } });
  });

  it('does not send registration OTP emails for already-registered accounts', async () => {
    const executeRaw = vi.fn();
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue({ id: 'existing-user' }) },
      $executeRaw: executeRaw,
    };
    const config = {
      get: (key: string) =>
        ({
          REGISTRATION_CODE_SECRET: 'a-very-long-registration-secret-with-32-chars',
          REGISTRATION_EMAIL_FROM: 'no-reply@campus.edu',
          REGISTRATION_SMTP_URL: 'smtps://smtp.campus.edu:465',
          ALLOWED_EMAIL_DOMAINS: 'campus.edu',
        })[key],
    };
    const reg = new StudentRegistrationService(prisma as never, config as never);
    await expect(reg.requestCode('admin@campus.edu')).resolves.toEqual({
      accepted: true,
      resendAfterSeconds: 60,
    });
    expect(executeRaw).not.toHaveBeenCalled();
  });

  it('selects checkedOutAt when computing same-day alternative times', async () => {
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    startsAt.setUTCHours(2, 0, 0, 0); // 09:00 WIB
    const endsAt = new Date(startsAt.getTime() + 3_600_000); // 10:00 WIB
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);
    const availability = new AvailabilityService({ room: { findMany } } as never);
    await availability.alternatives(studentA, {
      roomId: 'room-1',
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    });
    expect(findMany.mock.calls[1][0].include.reservations.select).toEqual({
      startsAt: true,
      endsAt: true,
      checkedOutAt: true,
    });
  });
});
