import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { DocumentsService } from './documents.service.js';

const VALID_PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF');
const VALID_JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(16),
  Buffer.from([0xff, 0xd9]),
]);
const VALID_PNG = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]),
  Buffer.from('IHDR'),
  Buffer.alloc(16),
  Buffer.from('IEND'),
]);

describe('permission document validation', () => {
  const service = new DocumentsService();
  it('accepts valid PDF, JPEG and PNG files', async () => {
    for (const [buffer, mime] of [
      [VALID_PDF, 'application/pdf'],
      [VALID_JPEG, 'image/jpeg'],
      [VALID_PNG, 'image/png'],
    ] as const) {
      await expect(
        service.validate({
          buffer,
          size: buffer.length,
        } as Express.Multer.File),
      ).resolves.toBe(mime);
    }
  });
  it('rejects truncated header-only files even when <= 32 bytes', async () => {
    for (const buffer of [
      Buffer.from('%PDF-1.7'),
      Buffer.from([0xff, 0xd8, 0xff, 0x00]),
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    ]) {
      await expect(
        service.validate({
          buffer,
          size: buffer.length,
        } as Express.Multer.File),
      ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });
    }
  });
  it('rejects missing, oversized and unsupported content', async () => {
    await expect(service.validate()).rejects.toThrow();
    await expect(
      service.validate({
        buffer: VALID_PDF,
        size: 10 * 1024 * 1024 + 1,
      } as Express.Multer.File),
    ).rejects.toThrow();
    await expect(
      service.validate({
        buffer: Buffer.from('hello'),
        size: 5,
      } as Express.Multer.File),
    ).rejects.toThrow();
  });

  it('re-encodes JPEG/PNG permission images with sharp to strip EXIF metadata and rejects corrupt images on save', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'space-sync-doc-exif-'));
    const previous = process.env.DOCUMENT_STORAGE_DIR;
    process.env.DOCUMENT_STORAGE_DIR = tempDir;
    try {
      const jpegWithExif = await sharp({
        create: { width: 8, height: 8, channels: 3, background: { r: 10, g: 20, b: 30 } },
      })
        .jpeg()
        .withExif({ IFD0: { ImageDescription: 'SENSITIVE-GPS-SECRET' } })
        .toBuffer();
      expect(jpegWithExif.includes(Buffer.from('SENSITIVE-GPS-SECRET'))).toBe(true);

      const saved = await service.save({
        buffer: jpegWithExif,
        size: jpegWithExif.length,
        originalname: 'permit.jpg',
        mimetype: 'image/jpeg',
      } as Express.Multer.File);

      const stored = await readFile(join(tempDir, saved.documentKey));
      expect(stored.includes(Buffer.from('SENSITIVE-GPS-SECRET'))).toBe(false);
      expect(saved.documentMime).toBe('image/jpeg');
      expect(saved.documentSize).toBe(stored.length);

      // Corrupt image with JPEG header + EOI footer is rejected by sharp during save.
      await expect(
        service.save(
          {
            buffer: VALID_JPEG,
            size: VALID_JPEG.length,
            originalname: 'corrupt.jpg',
            mimetype: 'image/jpeg',
          } as Express.Multer.File,
          'image/jpeg',
        ),
      ).rejects.toMatchObject({ response: { code: 'INVALID_DOCUMENT' } });
    } finally {
      if (previous === undefined) delete process.env.DOCUMENT_STORAGE_DIR;
      else process.env.DOCUMENT_STORAGE_DIR = previous;
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});
