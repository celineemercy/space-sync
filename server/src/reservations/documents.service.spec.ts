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
});
