import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RoomStatus } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { RoomImagesService } from './room-images.service.js';
import { RoomsService } from './rooms.service.js';

const admin = {
  userId: 'admin-1',
  email: 'admin@space-sync.test',
  role: 'ADMIN' as const,
};

function makeRoomRecord(
  images: Array<{
    id: string;
    imageKey: string;
    imageMime: string;
    caption: string | null;
    sortOrder: number;
    isCover: boolean;
    updatedAt: Date;
  }>,
) {
  const cover = images.find((item) => item.isCover) ?? images[0];
  return {
    id: 'room-1',
    code: 'R101',
    name: 'Seminar Hall',
    location: 'Building A',
    capacity: 30,
    description: null,
    status: RoomStatus.ACTIVE,
    statusNote: null,
    imageKey: cover?.imageKey ?? null,
    imageUpdatedAt: cover?.updatedAt ?? null,
    images,
    roomFacilities: [],
  };
}

describe('Room image gallery CRUD', () => {
  it('adds gallery photos, enforces 8-photo limit, and marks the first photo as cover', async () => {
    const now = new Date('2026-12-16T00:00:00.000Z');
    const stored: Array<{
      id: string;
      roomId: string;
      imageKey: string;
      imageMime: string;
      caption: string | null;
      sortOrder: number;
      isCover: boolean;
      updatedAt: Date;
    }> = [];
    const save = vi.fn().mockImplementation(async () => ({
      imageKey: `key-${stored.length + 1}`,
      imageMime: 'image/png',
      imageUpdatedAt: now,
    }));
    const remove = vi.fn().mockResolvedValue(undefined);
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]),
      roomImage: {
        findMany: vi.fn(async () => [...stored]),
        updateMany: vi.fn(async () => {
          for (const item of stored) item.isCover = false;
          return { count: stored.length };
        }),
        create: vi.fn(async ({ data }: { data: (typeof stored)[number] }) => {
          const row = { ...data, id: `img-${stored.length + 1}`, updatedAt: now };
          stored.push(row);
          return row;
        }),
      },
      room: {
        update: vi.fn(async () => makeRoomRecord([...stored])),
        findUniqueOrThrow: vi.fn(async () => makeRoomRecord([...stored])),
      },
    };
    const service = new RoomsService(
      { $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx) } as unknown as PrismaService,
      { save, remove } as unknown as RoomImagesService,
    );

    const first = await service.addImage(
      admin,
      'room-1',
      { buffer: Buffer.from('x'), size: 1 } as Express.Multer.File,
      { caption: 'Front view' },
    );
    expect(first.images).toHaveLength(1);
    expect(first.images![0]).toMatchObject({
      caption: 'Front view',
      isCover: true,
      sortOrder: 0,
    });
    expect(first.previewImageUrl).toBe(first.images![0].url);

    // Fill up to 8 images
    for (let i = 1; i < 8; i++) {
      await service.addImage(
        admin,
        'room-1',
        { buffer: Buffer.from('x'), size: 1 } as Express.Multer.File,
      );
    }
    expect(stored).toHaveLength(8);

    // 9th photo must be rejected and cleaned up
    await expect(
      service.addImage(
        admin,
        'room-1',
        { buffer: Buffer.from('x'), size: 1 } as Express.Multer.File,
      ),
    ).rejects.toMatchObject({
      status: 400,
      response: { code: 'ROOM_IMAGE_LIMIT' },
    });
    expect(remove).toHaveBeenCalledWith('key-9');
  });

  it('reorders images, updates cover, and promotes next photo when cover is deleted', async () => {
    const now = new Date('2026-12-16T00:00:00.000Z');
    let stored = [
      {
        id: 'img-1',
        roomId: 'room-1',
        imageKey: 'key-1',
        imageMime: 'image/jpeg',
        caption: 'Cover',
        sortOrder: 0,
        isCover: true,
        updatedAt: now,
      },
      {
        id: 'img-2',
        roomId: 'room-1',
        imageKey: 'key-2',
        imageMime: 'image/png',
        caption: 'Side',
        sortOrder: 1,
        isCover: false,
        updatedAt: now,
      },
    ];
    const remove = vi.fn().mockResolvedValue(undefined);
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]),
      roomImage: {
        findMany: vi.fn(async () => [...stored].sort((a, b) => a.sortOrder - b.sortOrder)),
        findFirst: vi.fn(async ({ where }: { where: { id: string } }) =>
          stored.find((item) => item.id === where.id) ?? null,
        ),
        updateMany: vi.fn(async ({ where }: { where: { id?: { not: string } } }) => {
          for (const item of stored) {
            if (!where.id || item.id !== where.id.not) item.isCover = false;
          }
          return { count: 1 };
        }),
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<(typeof stored)[number]> }) => {
          const item = stored.find((entry) => entry.id === where.id)!;
          Object.assign(item, data);
          return item;
        }),
        delete: vi.fn(async ({ where }: { where: { id: string } }) => {
          stored = stored.filter((entry) => entry.id !== where.id);
        }),
      },
      room: {
        update: vi.fn(async () => makeRoomRecord([...stored].sort((a, b) => a.sortOrder - b.sortOrder))),
        findUniqueOrThrow: vi.fn(async () => makeRoomRecord([...stored].sort((a, b) => a.sortOrder - b.sortOrder))),
      },
    };
    const service = new RoomsService(
      { $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx) } as unknown as PrismaService,
      { remove } as unknown as RoomImagesService,
    );

    const reordered = await service.reorderImages(admin, 'room-1', {
      imageIds: ['img-2', 'img-1'],
    });
    expect(reordered.images!.map((item) => item.id)).toEqual(['img-2', 'img-1']);

    const updated = await service.updateImage(admin, 'room-1', 'img-2', {
      caption: 'New cover',
      isCover: true,
    });
    expect(updated.images!.find((i) => i.id === 'img-2')?.isCover).toBe(true);
    expect(updated.images!.find((i) => i.id === 'img-1')?.isCover).toBe(false);

    const afterDelete = await service.deleteImage(admin, 'room-1', 'img-2');
    expect(afterDelete.images).toHaveLength(1);
    expect(afterDelete.images![0]).toMatchObject({ id: 'img-1', isCover: true, sortOrder: 0 });
    expect(remove).toHaveBeenCalledWith('key-2');
  });

  it('re-encodes uploaded room photos with sharp into WebP, stripping EXIF metadata and resizing', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'space-sync-img-'));
    const previousDir = process.env.DOCUMENT_STORAGE_DIR;
    process.env.DOCUMENT_STORAGE_DIR = dir;
    try {
      const jpegWithExif = await sharp({
        create: { width: 2000, height: 1000, channels: 3, background: { r: 30, g: 90, b: 200 } },
      })
        .withMetadata({ exif: { IFD0: { Make: 'SecretCameraModel' } } })
        .jpeg()
        .toBuffer();

      const images = new RoomImagesService();
      const saved = await images.save({
        buffer: jpegWithExif,
        size: jpegWithExif.length,
        mimetype: 'image/jpeg',
        originalname: 'room.jpg',
      } as Express.Multer.File);

      expect(saved.imageMime).toBe('image/webp');
      const storedBytes = await images.read(saved.imageKey);
      const meta = await sharp(storedBytes).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.width).toBe(1600);
      expect(meta.height).toBe(800);
      expect(meta.exif).toBeUndefined();
    } finally {
      if (previousDir === undefined) delete process.env.DOCUMENT_STORAGE_DIR;
      else process.env.DOCUMENT_STORAGE_DIR = previousDir;
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('synchronizes legacy uploadPreview and removePreview with RoomImage cover records', async () => {
    const now = new Date('2026-12-16T00:00:00.000Z');
    let stored = [
      {
        id: 'img-1',
        roomId: 'room-1',
        imageKey: 'old-cover',
        imageMime: 'image/webp',
        caption: 'Cover',
        sortOrder: 0,
        isCover: true,
        updatedAt: now,
      },
      {
        id: 'img-2',
        roomId: 'room-1',
        imageKey: 'second-photo',
        imageMime: 'image/webp',
        caption: 'Back',
        sortOrder: 1,
        isCover: false,
        updatedAt: now,
      },
    ];
    const removed: string[] = [];
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1', imageKey: 'old-cover' }]),
      roomImage: {
        findFirst: vi.fn(async () => stored.find((item) => item.isCover) ?? null),
        findMany: vi.fn(async () => [...stored].sort((a, b) => a.sortOrder - b.sortOrder)),
        update: vi.fn(async ({ where, data }: { where: { id: string }; data: Partial<(typeof stored)[number]> }) => {
          const item = stored.find((entry) => entry.id === where.id)!;
          Object.assign(item, data);
          return item;
        }),
        delete: vi.fn(async ({ where }: { where: { id: string } }) => {
          stored = stored.filter((entry) => entry.id !== where.id);
        }),
      },
      room: {
        update: vi.fn(async () => makeRoomRecord([...stored])),
      },
    };
    const service = new RoomsService(
      { $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx) } as unknown as PrismaService,
      {
        save: vi.fn().mockResolvedValue({ imageKey: 'replaced-cover', imageMime: 'image/webp', imageUpdatedAt: now }),
        remove: vi.fn(async (key: string) => { removed.push(key); }),
      } as unknown as RoomImagesService,
    );

    const afterReplace = await service.uploadPreview(admin, 'room-1', {
      buffer: Buffer.from('x'),
      size: 1,
    } as Express.Multer.File);
    expect(afterReplace.images).toHaveLength(2);
    expect(stored[0].imageKey).toBe('replaced-cover');
    expect(removed).toEqual(['old-cover']);

    const afterRemove = await service.removePreview(admin, 'room-1');
    expect(afterRemove.images).toHaveLength(1);
    expect(afterRemove.images![0]).toMatchObject({ id: 'img-2', isCover: true, sortOrder: 0 });
    expect(removed).toEqual(['old-cover', 'replaced-cover']);
  });
});
