import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DocumentsService } from './documents.service.js';

describe('DocumentsService.onModuleInit', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalStorageDir = process.env.DOCUMENT_STORAGE_DIR;
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), 'space-sync-docs-init-'));
  });

  afterEach(async () => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;

    if (originalStorageDir === undefined) delete process.env.DOCUMENT_STORAGE_DIR;
    else process.env.DOCUMENT_STORAGE_DIR = originalStorageDir;

    await rm(tempDir, { recursive: true, force: true });
  });

  it('skips filesystem validation outside production', async () => {
    const filePath = join(tempDir, 'not-a-directory');
    await writeFile(filePath, 'x');
    process.env.NODE_ENV = 'test';
    process.env.DOCUMENT_STORAGE_DIR = filePath;

    const service = new DocumentsService();
    await expect(service.onModuleInit()).resolves.toBeUndefined();
  });

  it('creates and verifies the staging directory in production', async () => {
    const storageDir = join(tempDir, 'private-documents');
    process.env.NODE_ENV = 'production';
    process.env.DOCUMENT_STORAGE_DIR = storageDir;

    const service = new DocumentsService();
    await expect(service.onModuleInit()).resolves.toBeUndefined();

    const stagingStat = await stat(join(storageDir, 'staging'));
    expect(stagingStat.isDirectory()).toBe(true);
  });

  it('throws an actionable error when DOCUMENT_STORAGE_DIR is not usable in production', async () => {
    const filePath = join(tempDir, 'not-a-directory');
    await writeFile(filePath, 'x');
    process.env.NODE_ENV = 'production';
    process.env.DOCUMENT_STORAGE_DIR = filePath;

    const service = new DocumentsService();
    await expect(service.onModuleInit()).rejects.toThrow(/DOCUMENT_STORAGE_DIR/);
    await expect(service.onModuleInit()).rejects.toThrow(/RAILWAY_RUN_UID=0/);
  });
});
