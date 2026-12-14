import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { createReadStream, type ReadStream } from 'node:fs';
import {
  chmod,
  copyFile,
  mkdir,
  open,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { ApiException } from '../common/api-exception.js';
import { documentDirectory } from '../reservations/documents.service.js';

export const MAX_ROOM_IMAGE_SIZE = 5 * 1024 * 1024;

export const roomImagesDirectory = () => join(documentDirectory(), 'room-previews');

function normalizeImageMime(mime?: string): string | null {
  if (!mime) return null;
  const cleaned = mime.split(';')[0].trim().toLowerCase();
  if (!cleaned || cleaned === 'application/octet-stream') return null;
  return cleaned === 'image/jpg' ? 'image/jpeg' : cleaned;
}

@Injectable()
export class RoomImagesService {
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

    if (actualSize > 32) {
      if (mime === 'image/jpeg' && !tail.includes(Buffer.from([0xff, 0xd9]))) {
        throw new ApiException(
          400,
          'INVALID_ROOM_IMAGE',
          'The attached JPEG image is incomplete or invalid.',
        );
      }
      if (
        mime === 'image/png' &&
        (header.subarray(12, 16).toString('latin1') !== 'IHDR' ||
          !tail.includes(Buffer.from('IEND')))
      ) {
        throw new ApiException(
          400,
          'INVALID_ROOM_IMAGE',
          'The attached PNG image is incomplete or invalid.',
        );
      }
    }

    return mime;
  }

  async save(file: Express.Multer.File) {
    const mime = await this.validate(file);
    const key = randomUUID();
    const destination = join(this.directory, key);
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    if (file.path) {
      try {
        await rename(file.path, destination);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EXDEV') {
          await copyFile(file.path, destination);
          await unlink(file.path).catch(() => undefined);
        } else {
          throw error;
        }
      }
      await chmod(destination, 0o600).catch(() => undefined);
    } else {
      await writeFile(destination, file.buffer, { flag: 'wx', mode: 0o600 });
    }
    return { imageKey: key, imageMime: mime, imageUpdatedAt: new Date() };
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

  read(key: string) {
    return readFile(this.resolveKeyPath(key));
  }

  async openStream(key: string): Promise<{ stream: ReadStream; size: number }> {
    const fullPath = this.resolveKeyPath(key);
    const info = await stat(fullPath);
    return { stream: createReadStream(fullPath), size: info.size };
  }

  async remove(key: string) {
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
}
