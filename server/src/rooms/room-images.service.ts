import { Injectable, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';
import {
  mkdir,
  open,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { ApiException } from '../common/api-exception.js';
import { imageProcessingGate } from '../common/concurrency-gate.js';
import { documentDirectory } from '../reservations/documents.service.js';
import { StorageService } from '../storage/storage-adapter.js';

export const MAX_ROOM_IMAGE_SIZE = 5 * 1024 * 1024;
const MAX_ROOM_IMAGE_DIMENSION = 1600;
const MAX_INPUT_PIXELS = 25_000_000;
const BLOCKED_IMAGE_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.svg',
  '.xhtml',
  '.xml',
  '.js',
  '.mjs',
  '.cjs',
  '.sh',
  '.bat',
  '.cmd',
  '.exe',
  '.php',
  '.jsp',
]);
const WEBP_CHUNK_TAGS = new Set(['VP8 ', 'VP8L', 'VP8X']);

export const roomImagesDirectory = () => join(documentDirectory(), 'room-previews');

function normalizeImageMime(mime?: string): string | null {
  if (!mime) return null;
  const cleaned = mime.split(';')[0].trim().toLowerCase();
  if (!cleaned || cleaned === 'application/octet-stream') return null;
  return cleaned === 'image/jpg' ? 'image/jpeg' : cleaned;
}

@Injectable()
export class RoomImagesService {
  constructor(@Optional() private readonly storage?: StorageService) {}

  private get directory() {
    return roomImagesDirectory();
  }

  async validate(file?: Express.Multer.File): Promise<string> {
    if (
      !file ||
      !file.size ||
      file.size > MAX_ROOM_IMAGE_SIZE ||
      (!file.buffer && !file.path)
    ) {
      throw new ApiException(
        400,
        'INVALID_ROOM_IMAGE',
        'Attach one JPG, PNG, or WebP photo up to 5 MB.',
      );
    }

    if (file.originalname) {
      const ext = extname(file.originalname).toLowerCase();
      if (BLOCKED_IMAGE_EXTENSIONS.has(ext)) {
        throw new ApiException(
          400,
          'INVALID_ROOM_IMAGE',
          'Use a JPG, PNG, or WebP photo.',
        );
      }
    }

    let actualSize = file.size;
    let header: Buffer;
    let tail: Buffer;

    if (file.buffer) {
      actualSize = file.buffer.length;
      if (!actualSize || actualSize > MAX_ROOM_IMAGE_SIZE) {
        throw new ApiException(
          400,
          'INVALID_ROOM_IMAGE',
          'Attach one JPG, PNG, or WebP photo up to 5 MB.',
        );
      }
      header = file.buffer.subarray(0, Math.min(32, actualSize));
      tail = file.buffer.subarray(Math.max(0, actualSize - 1024));
    } else {
      const info = await stat(file.path);
      actualSize = info.size;
      if (!actualSize || actualSize > MAX_ROOM_IMAGE_SIZE) {
        throw new ApiException(
          400,
          'INVALID_ROOM_IMAGE',
          'Attach one JPG, PNG, or WebP photo up to 5 MB.',
        );
      }
      const handle = await open(file.path, 'r');
      try {
        const headerLen = Math.min(32, actualSize);
        header = Buffer.alloc(headerLen);
        await handle.read(header, 0, headerLen, 0);
        const tailLen = Math.min(1024, actualSize);
        tail = Buffer.alloc(tailLen);
        await handle.read(tail, 0, tailLen, actualSize - tailLen);
      } finally {
        await handle.close();
      }
    }

    const isJpeg = header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    const isPng = header
      .subarray(0, 8)
      .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const isWebp =
      header.length >= 12 &&
      header.subarray(0, 4).toString('latin1') === 'RIFF' &&
      header.subarray(8, 12).toString('latin1') === 'WEBP';

    const mime = isJpeg
      ? 'image/jpeg'
      : isPng
        ? 'image/png'
        : isWebp
          ? 'image/webp'
          : null;

    if (!mime) {
      throw new ApiException(
        400,
        'INVALID_ROOM_IMAGE',
        'Use a JPG, PNG, or WebP photo.',
      );
    }

    const declared = normalizeImageMime(file.mimetype);
    if (declared && declared !== mime) {
      throw new ApiException(
        400,
        'INVALID_ROOM_IMAGE',
        'Image type does not match its content.',
      );
    }

    if (
      mime === 'image/jpeg' &&
      (actualSize < 4 || !tail.includes(Buffer.from([0xff, 0xd9])))
    ) {
      throw new ApiException(
        400,
        'INVALID_ROOM_IMAGE',
        'The attached JPEG image is incomplete or invalid.',
      );
    }
    if (
      mime === 'image/png' &&
      (actualSize < 24 ||
        header.subarray(12, 16).toString('latin1') !== 'IHDR' ||
        !tail.includes(Buffer.from('IEND')))
    ) {
      throw new ApiException(
        400,
        'INVALID_ROOM_IMAGE',
        'The attached PNG image is incomplete or invalid.',
      );
    }
    if (mime === 'image/webp') {
      const riffSize = header.length >= 8 ? header.readUInt32LE(4) : 0;
      const chunkTag =
        header.length >= 16 ? header.subarray(12, 16).toString('latin1') : '';
      if (
        actualSize < 20 ||
        !WEBP_CHUNK_TAGS.has(chunkTag) ||
        riffSize < 12 ||
        riffSize + 8 > actualSize
      ) {
        throw new ApiException(
          400,
          'INVALID_ROOM_IMAGE',
          'The attached WebP image is incomplete or invalid.',
        );
      }
    }

    return mime;
  }

  async save(file: Express.Multer.File) {
    await this.validate(file);
    let sanitized: Buffer;
    try {
      sanitized = await imageProcessingGate.run(async () => {
        const source = file.path ?? file.buffer;
        return sharp(source, {
          failOn: 'error',
          limitInputPixels: MAX_INPUT_PIXELS,
        })
          .rotate()
          .resize({
            width: MAX_ROOM_IMAGE_DIMENSION,
            height: MAX_ROOM_IMAGE_DIMENSION,
            fit: 'inside',
            withoutEnlargement: true,
          })
          .webp({ quality: 82 })
          .toBuffer();
      });
    } catch (error) {
      if (error instanceof ApiException) throw error;
      throw new ApiException(
        400,
        'INVALID_ROOM_IMAGE',
        'The attached image is incomplete or cannot be processed.',
      );
    }

    const key = randomUUID();
    if (this.storage?.adapter) {
      await this.storage.adapter.put(
        'room-previews',
        key,
        sanitized,
        'image/webp',
      );
    } else {
      const destination = join(this.directory, key);
      const tempDestination = `${destination}.tmp-${randomUUID()}`;
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      try {
        await writeFile(tempDestination, sanitized, {
          flag: 'wx',
          mode: 0o600,
        });
        await rename(tempDestination, destination);
      } catch (error) {
        await unlink(tempDestination).catch(() => undefined);
        throw error;
      }
    }
    if (file.path) {
      await unlink(file.path).catch(() => undefined);
    }
    return { imageKey: key, imageMime: 'image/webp', imageUpdatedAt: new Date() };
  }

  private resolveKeyPath(key: string): string {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        key,
      )
    ) {
      throw Object.assign(new Error('Invalid storage key.'), { code: 'ENOENT' });
    }
    const base = resolve(this.directory);
    const full = resolve(base, key);
    if (!full.startsWith(`${base}${sep}`)) {
      throw Object.assign(new Error('Invalid storage key.'), { code: 'ENOENT' });
    }
    return full;
  }

  getPublicUrl(key: string): string | null {
    return this.storage?.adapter?.publicUrl('room-previews', key) ?? null;
  }

  read(key: string) {
    if (this.storage?.adapter) {
      return this.storage.adapter.getBuffer('room-previews', key);
    }
    return readFile(this.resolveKeyPath(key));
  }

  async openStream(key: string): Promise<{ stream: Readable; size: number }> {
    if (this.storage?.adapter) {
      return this.storage.adapter.openStream('room-previews', key);
    }
    const fullPath = this.resolveKeyPath(key);
    const info = await stat(fullPath);
    return { stream: createReadStream(fullPath), size: info.size };
  }

  async remove(key: string) {
    if (this.storage?.adapter) {
      await this.storage.adapter.delete('room-previews', key);
      return;
    }
    let fullPath: string;
    try {
      fullPath = this.resolveKeyPath(key);
    } catch {
      return;
    }
    await unlink(fullPath).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }

  async cleanupOrphanedFiles(
    referencedKeys: Set<string>,
    maxAgeMs = 60 * 60 * 1000,
  ): Promise<number> {
    let entries: string[];
    try {
      entries = await readdir(this.directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
      throw error;
    }
    const cutoff = Date.now() - maxAgeMs;
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let removed = 0;
    for (const entry of entries) {
      if (!uuidPattern.test(entry) || referencedKeys.has(entry)) continue;
      const fullPath = join(this.directory, entry);
      try {
        const info = await stat(fullPath);
        if (info.isFile() && info.mtimeMs < cutoff) {
          await unlink(fullPath);
          removed += 1;
        }
      } catch {
        /* Ignore files concurrently removed. */
      }
    }
    return removed;
  }
}
