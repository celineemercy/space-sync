import { Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { constants as fsConstants, createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';
import {
  access,
  chmod,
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
import { StorageService } from '../storage/storage-adapter.js';

export const MAX_DOCUMENT_SIZE = 10 * 1024 * 1024;
export const MAX_STAGED_FILES = 50;
const MAX_DOCUMENT_IMAGE_PIXELS = 25_000_000;
const STALE_STAGING_MS = 15 * 60 * 1000;

const ALLOWED_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png']);
const BLOCKED_EXTENSIONS = new Set([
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

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

export const documentDirectory = () =>
  process.env.DOCUMENT_STORAGE_DIR ?? join(process.cwd(), 'private-documents');

export const stagingDirectory = () => join(documentDirectory(), 'staging');

function normalizeDeclaredMime(mime?: string): string | null {
  if (!mime) return null;
  const cleaned = mime.split(';')[0].trim().toLowerCase();
  if (!cleaned || cleaned === 'application/octet-stream') return null;
  return cleaned === 'image/jpg' ? 'image/jpeg' : cleaned;
}

export function sanitizeDocumentName(
  name: string | null | undefined,
  mime: string,
): string {
  const ext = MIME_TO_EXT[mime] ?? '.bin';
  const rawBase = (name ?? '').replaceAll('\\', '/').split('/').pop() ?? '';
  const base = Array.from(rawBase)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127 && !'"<>|:*?'.includes(ch);
    })
    .join('')
    .trim();
  if (!base) return `permission-document${ext}`;
  const withoutExt = base.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9._ -]/g, '_').trim();
  const stem = (withoutExt || 'permission-document').slice(0, 180);
  return `${stem}${ext}`;
}

@Injectable()
export class DocumentsService implements OnModuleInit {
  constructor(@Optional() private readonly storage?: StorageService) {}

  async onModuleInit() {
    if (process.env.NODE_ENV !== 'production' || this.storage?.isRemote) return;
    const dir = this.directory;
    try {
      await mkdir(this.staging, { recursive: true, mode: 0o700 });
      await access(dir, fsConstants.R_OK | fsConstants.W_OK);
      await access(this.staging, fsConstants.R_OK | fsConstants.W_OK);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(
        `DOCUMENT_STORAGE_DIR "${dir}" is not writable (${reason}). ` +
          'Ensure the persistent volume is mounted and writable (on Railway with a non-root image, set RAILWAY_RUN_UID=0).',
      );
    }
  }
  private get directory() {
    return documentDirectory();
  }

  private get staging() {
    return stagingDirectory();
  }

  async validate(file?: Express.Multer.File) {
    if (
      !file ||
      !file.size ||
      file.size > MAX_DOCUMENT_SIZE ||
      (!file.buffer && !file.path)
    ) {
      throw new ApiException(
        400,
        'INVALID_DOCUMENT',
        'Attach one file up to 10 MB.',
      );
    }

    if (file.originalname) {
      const ext = extname(file.originalname).toLowerCase();
      if (BLOCKED_EXTENSIONS.has(ext)) {
        throw new ApiException(
          400,
          'INVALID_DOCUMENT',
          'Use a PDF, JPG, or PNG file.',
        );
      }
    }

    let actualSize = file.size;
    let header: Buffer;
    let tail: Buffer;

    if (file.buffer) {
      actualSize = file.buffer.length;
      if (!actualSize || actualSize > MAX_DOCUMENT_SIZE) {
        throw new ApiException(
          400,
          'INVALID_DOCUMENT',
          'Attach one file up to 10 MB.',
        );
      }
      header = file.buffer.subarray(0, Math.min(64, actualSize));
      tail = file.buffer.subarray(Math.max(0, actualSize - 1024));
    } else {
      const info = await stat(file.path);
      actualSize = info.size;
      if (!actualSize || actualSize > MAX_DOCUMENT_SIZE) {
        throw new ApiException(
          400,
          'INVALID_DOCUMENT',
          'Attach one file up to 10 MB.',
        );
      }
      const handle = await open(file.path, 'r');
      try {
        const headerLen = Math.min(64, actualSize);
        header = Buffer.alloc(headerLen);
        await handle.read(header, 0, headerLen, 0);
        const tailLen = Math.min(1024, actualSize);
        tail = Buffer.alloc(tailLen);
        await handle.read(tail, 0, tailLen, actualSize - tailLen);
      } finally {
        await handle.close();
      }
    }

    const mime =
      header.subarray(0, 5).toString('latin1') === '%PDF-'
        ? 'application/pdf'
        : header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
          ? 'image/jpeg'
          : header
                .subarray(0, 8)
                .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
            ? 'image/png'
            : null;

    if (!mime || !ALLOWED_MIMES.has(mime)) {
      throw new ApiException(
        400,
        'INVALID_DOCUMENT',
        'Use a PDF, JPG, or PNG file.',
      );
    }

    const declaredMime = normalizeDeclaredMime(file.mimetype);
    if (declaredMime && declaredMime !== mime) {
      throw new ApiException(
        400,
        'INVALID_DOCUMENT',
        'Use a PDF, JPG, or PNG file.',
      );
    }

    if (mime === 'application/pdf' && !tail.toString('latin1').includes('%%EOF')) {
      throw new ApiException(
        400,
        'INVALID_DOCUMENT',
        'The attached PDF file is incomplete or invalid.',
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
        'INVALID_DOCUMENT',
        'The attached PNG image is incomplete or invalid.',
      );
    }
    if (
      mime === 'image/jpeg' &&
      (actualSize < 4 || !tail.includes(Buffer.from([0xff, 0xd9])))
    ) {
      throw new ApiException(
        400,
        'INVALID_DOCUMENT',
        'The attached JPEG image is incomplete or invalid.',
      );
    }

    return mime;
  }

  async save(file: Express.Multer.File, prevalidatedMime?: string) {
    const mime = prevalidatedMime ?? (await this.validate(file));
    const key = randomUUID();
    const destination = this.resolveKeyPath(key);
    await mkdir(this.directory, { recursive: true, mode: 0o700 });

    if (mime === 'image/jpeg' || mime === 'image/png') {
      let sanitized: Buffer;
      try {
        sanitized = await imageProcessingGate.run(async () => {
          const source = file.path ?? file.buffer;
          const pipeline = sharp(source, {
            failOn: 'error',
            limitInputPixels: MAX_DOCUMENT_IMAGE_PIXELS,
          }).rotate();
          return mime === 'image/jpeg'
            ? pipeline.jpeg({ quality: 88 }).toBuffer()
            : pipeline.png().toBuffer();
        });
      } catch (error) {
        if (error instanceof ApiException) throw error;
        throw new ApiException(
          400,
          'INVALID_DOCUMENT',
          'The attached image is incomplete or cannot be processed.',
        );
      }
      if (!sanitized.length || sanitized.length > MAX_DOCUMENT_SIZE) {
        throw new ApiException(
          400,
          'INVALID_DOCUMENT',
          'Attach one file up to 10 MB.',
        );
      }
      if (this.storage?.adapter) {
        await this.storage.adapter.put('documents', key, sanitized, mime);
      } else {
        const tempDestination = `${destination}.tmp-${randomUUID()}`;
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
      return {
        documentKey: key,
        documentName: sanitizeDocumentName(file.originalname, mime),
        documentMime: mime,
        documentSize: sanitized.length,
      };
    }

    const verifiedSize = file.buffer
      ? file.buffer.length
      : (await stat(file.path)).size;
    if (this.storage?.adapter) {
      const bytes = file.buffer ?? (await readFile(file.path));
      await this.storage.adapter.put('documents', key, bytes, mime);
      if (file.path) {
        await unlink(file.path).catch(() => undefined);
      }
    } else if (file.path) {
      try {
        await rename(file.path, destination);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EXDEV') {
          const tempDestination = `${destination}.tmp-${randomUUID()}`;
          try {
            const bytes = await readFile(file.path);
            await writeFile(tempDestination, bytes, { flag: 'wx', mode: 0o600 });
            await rename(tempDestination, destination);
            await unlink(file.path).catch(() => undefined);
          } catch (copyError) {
            await unlink(tempDestination).catch(() => undefined);
            throw copyError;
          }
        } else {
          throw error;
        }
      }
      await chmod(destination, 0o600).catch(() => undefined);
    } else {
      await writeFile(destination, file.buffer, { flag: 'wx', mode: 0o600 });
    }
    return {
      documentKey: key,
      documentName: sanitizeDocumentName(file.originalname, mime),
      documentMime: mime,
      documentSize: verifiedSize,
    };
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
    if (this.storage?.adapter) {
      return this.storage.adapter.getBuffer('documents', key);
    }
    return readFile(this.resolveKeyPath(key));
  }

  async openStream(key: string): Promise<{ stream: Readable; size: number }> {
    if (this.storage?.adapter) {
      return this.storage.adapter.openStream('documents', key);
    }
    const fullPath = this.resolveKeyPath(key);
    const info = await stat(fullPath);
    return { stream: createReadStream(fullPath), size: info.size };
  }

  async remove(key: string) {
    if (this.storage?.adapter) {
      await this.storage.adapter.delete('documents', key);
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

  async cleanupStaleStaging(maxAgeMs = STALE_STAGING_MS): Promise<number> {
    let entries: string[];
    try {
      entries = await readdir(this.staging);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 0;
      throw error;
    }
    const cutoff = Date.now() - maxAgeMs;
    let removed = 0;
    for (const entry of entries) {
      const fullPath = join(this.staging, entry);
      try {
        const info = await stat(fullPath);
        if (info.isFile() && info.mtimeMs < cutoff) {
          await unlink(fullPath);
          removed += 1;
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          /* Skip files concurrently moved or removed by active uploads. */
        }
      }
    }
    return removed;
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
