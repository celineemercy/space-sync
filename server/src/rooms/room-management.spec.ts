import { describe, expect, it, vi } from 'vitest';
import { AvailabilityService } from '../availability/availability.service.js';
import { RoomStatus } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { DocumentsService } from '../reservations/documents.service.js';
import { ReservationsService } from '../reservations/reservations.service.js';
import { MAX_ROOM_IMAGE_SIZE, RoomImagesService } from './room-images.service.js';
import { RoomsService } from './rooms.service.js';

const admin = { userId: 'admin-1', email: 'admin@space-sync.test', role: 'ADMIN' as const };
const student = { userId: 'student-1', email: 'student@example.test', role: 'STUDENT' as const };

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
const VALID_WEBP = (() => {
  const payload = Buffer.concat([
    Buffer.from('WEBP'),
    Buffer.from('VP8 '),
    Buffer.alloc(16),
  ]);
  const header = Buffer.alloc(8);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([header, payload]);
})();

describe('Admin room CRUD, status enforcement, and preview images', () => {
  it('allows admins to create rooms, blocks students, and rejects duplicate room codes', async () => {
    const facilityUpsert = vi.fn().mockResolvedValue({ id: 'fac-1', name: 'Projector' });
    const roomCreate = vi.fn().mockResolvedValue({
      id: 'room-new',
      code: 'R301',
      name: 'Innovation Studio',
      location: 'Building B',
      capacity: 24,
      description: 'Glass walls',
      status: RoomStatus.ACTIVE,
      statusNote: null,
      imageKey: null,
      imageUpdatedAt: null,
      roomFacilities: [{ facility: { id: 'fac-1', name: 'Projector' } }],
    });
    const tx = {
      facility: { upsert: facilityUpsert },
      room: { create: roomCreate },
    };
    const prisma = {
      room: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    };
    const service = new RoomsService(prisma as unknown as PrismaService);

    await expect(
      service.create(student, {
        code: 'R301',
        name: 'Innovation Studio',
        location: 'Building B',
        capacity: 24,
      }),
    ).rejects.toMatchObject({ response: { code: 'ADMIN_REQUIRED' } });

    const created = await service.create(admin, {
      code: 'R301',
      name: 'Innovation Studio',
      location: 'Building B',
      capacity: 24,
      description: 'Glass walls',
      facilityNames: ['Projector', ' projector '],
    });
    expect(created).toMatchObject({
      id: 'room-new',
      code: 'R301',
      status: 'ACTIVE',
      previewImageUrl: null,
      facilities: [{ id: 'fac-1', name: 'Projector' }],
    });
    expect(facilityUpsert).toHaveBeenCalledTimes(1);

    prisma.room.findUnique.mockResolvedValueOnce({ id: 'existing' });
    await expect(
      service.create(admin, {
        code: 'R301',
        name: 'Duplicate',
        location: 'Building B',
        capacity: 10,
      }),
    ).rejects.toMatchObject({ response: { code: 'ROOM_CODE_EXISTS' } });
  });

  it('allows admins to toggle renovation/disable mode and reports affected upcoming reservations', async () => {
    const roomUpdate = vi.fn().mockResolvedValue({
      id: 'room-1',
      code: 'R101',
      name: 'Seminar Room',
      location: 'Building A',
      capacity: 20,
      description: null,
      status: RoomStatus.MAINTENANCE,
      statusNote: 'AC renovation until Dec 20',
      imageKey: 'img-1',
      imageUpdatedAt: new Date('2026-12-13T12:00:00.000Z'),
      roomFacilities: [],
    });
    const tx = {
      room: { update: roomUpdate },
      facility: { upsert: vi.fn() },
      roomFacility: { deleteMany: vi.fn() },
    };
    const prisma = {
      room: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'room-1',
          code: 'R101',
          status: RoomStatus.ACTIVE,
        }),
      },
      reservation: { count: vi.fn().mockResolvedValue(2) },
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    };
    const service = new RoomsService(prisma as unknown as PrismaService);

    const updated = await service.update(admin, 'room-1', {
      status: 'MAINTENANCE',
      statusNote: 'AC renovation until Dec 20',
    });

    expect(updated.status).toBe('MAINTENANCE');
    expect(updated.statusNote).toBe('AC renovation until Dec 20');
    expect(updated.affectedUpcomingReservations).toBe(2);
    expect(updated.previewImageUrl).toContain('/rooms/room-1/preview?v=');
  });

  it('validates JPG, PNG, and WebP room preview photos and rejects non-images or oversized files', async () => {
    const service = new RoomImagesService();

    await expect(
      service.validate({ buffer: VALID_PNG, size: VALID_PNG.length, mimetype: 'image/png' } as Express.Multer.File),
    ).resolves.toBe('image/png');
    await expect(
      service.validate({ buffer: VALID_JPG, size: VALID_JPG.length, mimetype: 'image/jpeg' } as Express.Multer.File),
    ).resolves.toBe('image/jpeg');
    await expect(
      service.validate({ buffer: VALID_WEBP, size: VALID_WEBP.length, mimetype: 'image/webp' } as Express.Multer.File),
    ).resolves.toBe('image/webp');

    // Reject PDF, HTML/SVG, mismatched MIME, oversized > 5 MB
    const pdf = Buffer.from('%PDF-1.7\n%%EOF');
    await expect(
      service.validate({ buffer: pdf, size: pdf.length, mimetype: 'application/pdf' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_ROOM_IMAGE' } });

    const svg = Buffer.from('<svg onload="alert(1)"></svg>');
    await expect(
      service.validate({ buffer: svg, size: svg.length, mimetype: 'image/svg+xml' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_ROOM_IMAGE' } });

    await expect(
      service.validate({ buffer: VALID_PNG, size: VALID_PNG.length, mimetype: 'image/jpeg' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_ROOM_IMAGE' } });

    await expect(
      service.validate({ buffer: VALID_PNG, size: MAX_ROOM_IMAGE_SIZE + 1, mimetype: 'image/png' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_ROOM_IMAGE' } });

    // Reject truncated header-only images <= 32 bytes and blocked extensions
    await expect(
      service.validate({ buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]), size: 4, mimetype: 'image/jpeg' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_ROOM_IMAGE' } });

    await expect(
      service.validate({ buffer: VALID_PNG, size: VALID_PNG.length, mimetype: 'image/png', originalname: 'bad.svg' } as Express.Multer.File),
    ).rejects.toMatchObject({ response: { code: 'INVALID_ROOM_IMAGE' } });
  });

  it('excludes non-ACTIVE rooms from availability search and blocks student booking and admin approval', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const availability = new AvailabilityService({ room: { findMany } } as never);
    const startsAt = new Date(Date.now() + 2 * 86_400_000);
    const endsAt = new Date(startsAt.getTime() + 3_600_000);
    await availability.search({ startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: RoomStatus.ACTIVE }),
      }),
    );

    const save = vi.fn();
    const createTx = {
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([{ id: student.userId }])
        .mockResolvedValueOnce([
          { id: 'room-1', status: 'MAINTENANCE', statusNote: 'Painting walls' },
        ]),
    };
    const reservations = new ReservationsService(
      { $transaction: (cb: (tx: typeof createTx) => Promise<unknown>) => cb(createTx) } as unknown as PrismaService,
      { validate: vi.fn().mockResolvedValue('application/pdf'), save } as unknown as DocumentsService,
    );
    await expect(
      reservations.create(
        student,
        { roomId: 'room-1', startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() },
        { buffer: Buffer.from('%PDF-1.7'), size: 8 } as Express.Multer.File,
      ),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'ROOM_UNAVAILABLE', message: 'Painting walls' },
    });
    expect(save).not.toHaveBeenCalled();

    const decideTx = {
      reservation: { findUnique: vi.fn().mockResolvedValue({ roomId: 'room-1' }) },
      $queryRaw: vi
        .fn()
        .mockResolvedValueOnce([
          { id: 'room-1', status: 'DISABLED', statusNote: 'Closed for event' },
        ]),
    };
    const decideService = new ReservationsService(
      { $transaction: (cb: (tx: typeof decideTx) => Promise<unknown>) => cb(decideTx) } as unknown as PrismaService,
      {} as DocumentsService,
    );
    await expect(
      decideService.decide(admin, 'req-1', 'CONFIRMED'),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'ROOM_UNAVAILABLE', message: 'Closed for event' },
    });
  });

  it('preserves newly committed preview image when removing previous image fails', async () => {
    const save = vi.fn().mockResolvedValue({
      imageKey: 'new-key.png',
      imageMime: 'image/png',
      imageUpdatedAt: new Date('2026-12-14T00:00:00.000Z'),
    });
    const remove = vi.fn().mockRejectedValueOnce(new Error('EACCES'));
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1', imageKey: 'old-key.png' }]),
      room: {
        update: vi.fn().mockResolvedValue({
          id: 'room-1',
          code: 'R101',
          name: 'Seminar Room',
          location: 'Building A',
          capacity: 20,
          description: null,
          status: RoomStatus.ACTIVE,
          statusNote: null,
          imageKey: 'new-key.png',
          imageUpdatedAt: new Date('2026-12-14T00:00:00.000Z'),
          roomFacilities: [],
        }),
      },
    };
    const prisma = {
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    };
    const service = new RoomsService(
      prisma as unknown as PrismaService,
      { save, remove } as unknown as RoomImagesService,
    );

    const updated = await service.uploadPreview(admin, 'room-1', {
      buffer: VALID_PNG,
      size: VALID_PNG.length,
      mimetype: 'image/png',
    } as Express.Multer.File);

    expect(updated.previewImageUrl).toContain('/rooms/room-1/preview?v=');
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith('old-key.png');
  });

  it('serializes preview upload and removal and deletes the key current at removal', async () => {
    let imageKey: string | null = 'old-key.png';
    let lock = Promise.resolve();
    const removed: string[] = [];
    const room = () => ({
      id: 'room-1', code: 'R101', name: 'Seminar Room', location: 'Building A',
      capacity: 20, description: null, status: RoomStatus.ACTIVE, statusNote: null,
      imageKey, imageUpdatedAt: null, roomFacilities: [],
    });
    const prisma = {
      $transaction: async (callback: (tx: unknown) => Promise<unknown>) => {
        const previous = lock;
        let releaseLock: (() => void) | undefined;
        lock = new Promise<void>((resolve) => { releaseLock = resolve; });
        await previous;
        try {
          return await callback({
            $queryRaw: vi.fn(async () => [{ id: 'room-1', imageKey }]),
            room: { update: vi.fn(async ({ data }: { data: { imageKey: string | null } }) => {
              imageKey = data.imageKey;
              return room();
            }) },
          });
        } finally {
          releaseLock?.();
        }
      },
    };
    const images = {
      save: vi.fn().mockResolvedValue({ imageKey: 'new-key.png', imageMime: 'image/png', imageUpdatedAt: new Date() }),
      remove: vi.fn(async (key: string) => { removed.push(key); }),
    };
    const service = new RoomsService(prisma as unknown as PrismaService, images as unknown as RoomImagesService);
    const upload = service.uploadPreview(admin, 'room-1', { buffer: VALID_PNG, size: VALID_PNG.length, mimetype: 'image/png' } as Express.Multer.File);
    await Promise.resolve();
    const removal = service.removePreview(admin, 'room-1');
    await Promise.all([upload, removal]);

    expect(imageKey).toBeNull();
    expect(removed).toEqual(['old-key.png', 'new-key.png']);
  });

  it('returns committed preview removal even when image cleanup fails', async () => {
    const room = {
      id: 'room-1', code: 'R101', name: 'Seminar Room', location: 'Building A',
      capacity: 20, description: null, status: RoomStatus.ACTIVE, statusNote: null,
      imageKey: null, imageUpdatedAt: null, roomFacilities: [],
    };
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1', imageKey: 'old-key.png' }]),
      room: { update: vi.fn().mockResolvedValue(room) },
    };
    const service = new RoomsService(
      { $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx) } as unknown as PrismaService,
      { remove: vi.fn().mockRejectedValue(new Error('EACCES')) } as unknown as RoomImagesService,
    );
    await expect(service.removePreview(admin, 'room-1')).resolves.toMatchObject({ id: 'room-1', previewImageUrl: null });
  });

  it('maps concurrent P2002 room code conflicts to 409 and reuses facilities case-insensitively', async () => {
    const findFirst = vi.fn().mockResolvedValue({ id: 'fac-1', name: 'Projector' });
    const upsert = vi.fn();
    const roomCreate = vi.fn().mockRejectedValue({ code: 'P2002', meta: { target: ['code'] } });
    const tx = {
      facility: { findFirst, upsert },
      room: { create: roomCreate },
    };
    const prisma = {
      room: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    };
    const service = new RoomsService(prisma as unknown as PrismaService);

    await expect(
      service.create(admin, {
        code: 'R301',
        name: 'Studio',
        location: 'Building B',
        capacity: 12,
        facilityNames: ['projector'],
      }),
    ).rejects.toMatchObject({ status: 409, response: { code: 'ROOM_CODE_EXISTS' } });
    expect(findFirst).toHaveBeenCalledTimes(1);
    expect(upsert).not.toHaveBeenCalled();
  });
});
