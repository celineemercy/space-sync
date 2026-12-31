import { Global, Injectable, Module, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';

export interface ObjectStorageAdapter {
  readonly isRemote: boolean;
  put(
    prefix: string,
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<void>;
  getBuffer(prefix: string, key: string): Promise<Buffer>;
  openStream(
    prefix: string,
    key: string,
  ): Promise<{ stream: Readable; size: number }>;
  delete(prefix: string, key: string): Promise<void>;
  publicUrl(prefix: string, key: string): string | null;
}

export type S3AdapterConfig = {
  bucket: string;
  region?: string;
  endpoint?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  publicCdnUrl?: string;
};

function isS3NotFound(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    err.name === 'NoSuchKey' ||
    err.name === 'NotFound' ||
    err.Code === 'NoSuchKey' ||
    err.$metadata?.httpStatusCode === 404
  );
}

export class S3StorageAdapter implements ObjectStorageAdapter {
  readonly isRemote = true;
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly publicCdnUrl: string | null;

  constructor(config: S3AdapterConfig, client?: S3Client) {
    this.bucket = config.bucket;
    this.publicCdnUrl = config.publicCdnUrl
      ? config.publicCdnUrl.replace(/\/+$/, '')
      : null;
    this.client =
      client ??
      new S3Client({
        region: config.region ?? 'auto',
        ...(config.endpoint ? { endpoint: config.endpoint } : {}),
        ...(config.forcePathStyle !== undefined
          ? { forcePathStyle: config.forcePathStyle }
          : {}),
        ...(config.accessKeyId && config.secretAccessKey
          ? {
              credentials: {
                accessKeyId: config.accessKeyId,
                secretAccessKey: config.secretAccessKey,
              },
            }
          : {}),
      });
  }

  private objectKey(prefix: string, key: string): string {
    return prefix ? `${prefix}/${key}` : key;
  }

  async put(
    prefix: string,
    key: string,
    body: Buffer,
    contentType: string,
  ): Promise<void> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: this.objectKey(prefix, key),
        Body: body,
        ContentType: contentType,
      }),
    );
  }

  async getBuffer(prefix: string, key: string): Promise<Buffer> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: this.objectKey(prefix, key),
        }),
      );
      if (!response.Body) {
        throw Object.assign(new Error('Object body empty.'), {
          code: 'ENOENT',
        });
      }
      const bytes = await response.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (error) {
      if (isS3NotFound(error)) {
        throw Object.assign(new Error('Object not found.'), { code: 'ENOENT' });
      }
      throw error;
    }
  }

  async openStream(
    prefix: string,
    key: string,
  ): Promise<{ stream: Readable; size: number }> {
    try {
      const response = await this.client.send(
        new GetObjectCommand({
          Bucket: this.bucket,
          Key: this.objectKey(prefix, key),
        }),
      );
      if (!response.Body) {
        throw Object.assign(new Error('Object body empty.'), {
          code: 'ENOENT',
        });
      }
      const stream =
        response.Body instanceof Readable
          ? response.Body
          : Readable.fromWeb(
              response.Body.transformToWebStream() as Parameters<
                typeof Readable.fromWeb
              >[0],
            );
      return { stream, size: response.ContentLength ?? 0 };
    } catch (error) {
      if (isS3NotFound(error)) {
        throw Object.assign(new Error('Object not found.'), { code: 'ENOENT' });
      }
      throw error;
    }
  }

  async delete(prefix: string, key: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: this.objectKey(prefix, key),
        }),
      );
    } catch (error) {
      if (!isS3NotFound(error)) throw error;
    }
  }

  publicUrl(prefix: string, key: string): string | null {
    if (!this.publicCdnUrl) return null;
    return `${this.publicCdnUrl}/${this.objectKey(prefix, key)}`;
  }
}

@Injectable()
export class StorageService {
  private readonly remote: ObjectStorageAdapter | null;

  constructor(@Optional() config?: ConfigService) {
    const bucket = config?.get<string>('S3_BUCKET')?.trim();
    if (bucket) {
      this.remote = new S3StorageAdapter({
        bucket,
        region: config?.get<string>('S3_REGION'),
        endpoint: config?.get<string>('S3_ENDPOINT'),
        accessKeyId: config?.get<string>('S3_ACCESS_KEY_ID'),
        secretAccessKey: config?.get<string>('S3_SECRET_ACCESS_KEY'),
        forcePathStyle: config?.get<boolean>('S3_FORCE_PATH_STYLE'),
        publicCdnUrl: config?.get<string>('PUBLIC_CDN_URL'),
      });
    } else {
      this.remote = null;
    }
  }

  get isRemote(): boolean {
    return this.remote !== null;
  }

  get adapter(): ObjectStorageAdapter | null {
    return this.remote;
  }
}

@Global()
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
