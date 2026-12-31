import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { S3StorageAdapter } from './storage-adapter.js';

describe('S3StorageAdapter', () => {
  it('uploads, reads, streams, deletes objects, and formats public CDN URLs', async () => {
    const send = vi.fn();
    const adapter = new S3StorageAdapter(
      {
        bucket: 'campus-media',
        publicCdnUrl: 'https://cdn.spacesync.edu/',
      },
      { send } as never,
    );

    send.mockResolvedValueOnce({});
    await adapter.put(
      'room-previews',
      'key-1',
      Buffer.from('hello'),
      'image/webp',
    );
    expect(send).toHaveBeenCalledTimes(1);

    send.mockResolvedValueOnce({
      Body: {
        transformToByteArray: async () => new Uint8Array(Buffer.from('hello')),
      },
    });
    expect((await adapter.getBuffer('room-previews', 'key-1')).toString()).toBe(
      'hello',
    );

    send.mockResolvedValueOnce({
      Body: Readable.from([Buffer.from('streamed')]),
      ContentLength: 8,
    });
    const opened = await adapter.openStream('room-previews', 'key-1');
    expect(opened.size).toBe(8);

    send.mockRejectedValueOnce(
      Object.assign(new Error('missing'), { name: 'NoSuchKey' }),
    );
    await expect(
      adapter.getBuffer('room-previews', 'missing'),
    ).rejects.toMatchObject({ code: 'ENOENT' });

    send.mockResolvedValueOnce({});
    await adapter.delete('room-previews', 'key-1');

    expect(adapter.publicUrl('room-previews', 'key-1')).toBe(
      'https://cdn.spacesync.edu/room-previews/key-1',
    );
  });
});
