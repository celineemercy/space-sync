import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { PrismaService } from '../prisma/prisma.service.js';
import { WebSessionService } from './web-session.service.js';
import { extractWebSessionToken, parseCookies } from './web-auth.utils.js';

function createConfig(overrides: Record<string, unknown> = {}): ConfigService {
  const values: Record<string, unknown> = {
    NODE_ENV: 'test',
    JWT_SECRET: 'a-very-long-test-secret-with-more-than-32-chars',
    WEB_SESSION_TTL_SECONDS: 3600,
    CORS_ORIGIN: 'https://app.space-sync.example.com',
    ...overrides,
  };
  return {
    get: vi.fn((key: string) => values[key]),
    getOrThrow: vi.fn((key: string) => {
      const val = values[key];
      if (val === undefined) throw new Error(`Missing config ${key}`);
      return val;
    }),
  } as unknown as ConfigService;
}

describe('WebSessionService', () => {
  const user = {
    id: 'user-1',
    email: 'student@example.test',
    role: 'STUDENT' as const,
  };

  it('stores only a SHA-256 hash of the random token with an exact 1-hour absolute expiry', async () => {
    const create = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'sess-1',
      ...data,
    }));
    const service = new WebSessionService(
      { webSession: { create } } as unknown as PrismaService,
      createConfig(),
    );

    const createdAt = new Date('2026-12-04T10:00:00.000Z');
    const created = await service.create(user, createdAt);

    expect(created.rawToken.length).toBeGreaterThanOrEqual(40);
    expect(created.maxAgeSeconds).toBe(3600);
    expect(created.expiresAt.toISOString()).toBe('2026-12-04T11:00:00.000Z');
    expect(create).toHaveBeenCalledWith({
      data: {
        tokenHash: service.hashToken(created.rawToken),
        userId: user.id,
        createdAt,
        expiresAt: new Date('2026-12-04T11:00:00.000Z'),
      },
      select: { id: true, createdAt: true, expiresAt: true },
    });
    expect(create.mock.calls[0][0].data.tokenHash).not.toBe(created.rawToken);
    expect(create.mock.calls[0][0].data.tokenHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('resolves active sessions without extending expiresAt and rejects exactly at expiration', async () => {
    const store = new Map<
      string,
      {
        id: string;
        tokenHash: string;
        createdAt: Date;
        expiresAt: Date;
        user: typeof user;
      }
    >();
    const prisma = {
      webSession: {
        create: vi.fn(async ({ data }) => {
          const row = { id: 'sess-1', ...data, user };
          store.set(data.tokenHash, row);
          return row;
        }),
        findUnique: vi.fn(async ({ where }) => store.get(where.tokenHash) ?? null),
        deleteMany: vi.fn(async ({ where }) => {
          const existed = store.delete(where.tokenHash);
          return { count: existed ? 1 : 0 };
        }),
      },
    } as unknown as PrismaService;
    const service = new WebSessionService(prisma, createConfig());

    const start = new Date('2026-12-04T10:00:00.000Z');
    const created = await service.create(user, start);

    const justBeforeExpiry = new Date('2026-12-04T10:59:59.999Z');
    const resolved = await service.resolve(created.rawToken, justBeforeExpiry);
    expect(resolved).not.toBeNull();
    expect(resolved?.expiresAt.toISOString()).toBe('2026-12-04T11:00:00.000Z');
    expect(resolved?.csrfToken).toBe(created.csrfToken);

    const exactExpiry = new Date('2026-12-04T11:00:00.000Z');
    expect(await service.resolve(created.rawToken, exactExpiry)).toBeNull();

    const afterExpiry = new Date('2026-12-04T11:00:01.000Z');
    expect(await service.resolve(created.rawToken, afterExpiry)).toBeNull();

    expect(await service.revoke(created.rawToken)).toBe(true);
    expect(await service.revoke(created.rawToken)).toBe(false);
    expect(await service.resolve(created.rawToken, start)).toBeNull();
  });

  it('validates session-bound CSRF tokens with constant-time comparison', async () => {
    const service = new WebSessionService({} as PrismaService, createConfig());
    const token = service.deriveCsrfToken('sess-1', 'abc123');
    expect(service.verifyCsrfToken(token, token)).toBe(true);
    expect(service.verifyCsrfToken(token, `${token}x`)).toBe(false);
    expect(service.verifyCsrfToken(token, 'wrong')).toBe(false);
    expect(service.verifyCsrfToken(token, undefined)).toBe(false);
  });

  it('cleans up expired sessions in bounded batches', async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: 's1' }, { id: 's2' }]);
    const deleteMany = vi.fn().mockResolvedValue({ count: 2 });
    const service = new WebSessionService(
      { webSession: { findMany, deleteMany } } as unknown as PrismaService,
      createConfig(),
    );

    const now = new Date('2026-12-04T12:00:00.000Z');
    const removed = await service.cleanupExpired(now, 50);

    expect(removed).toBe(2);
    expect(findMany).toHaveBeenCalledWith({
      where: { expiresAt: { lte: now } },
      select: { id: true },
      take: 50,
    });
    expect(deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['s1', 's2'] } },
    });
  });

  it('uses transaction-scoped advisory xact lock for cleanupExpired without pooled unlock calls', async () => {
    const txQueryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ acquired: false }])
      .mockResolvedValueOnce([{ acquired: true }]);
    const findMany = vi.fn().mockResolvedValue([{ id: 's-exp' }]);
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const tx = { $queryRaw: txQueryRaw, webSession: { findMany, deleteMany } };
    const prisma = {
      $transaction: vi.fn((cb: (client: typeof tx) => Promise<number>) => cb(tx)),
    };
    const service = new WebSessionService(
      prisma as unknown as PrismaService,
      createConfig(),
    );

    await expect(service.cleanupExpired(new Date(), 50)).resolves.toBe(0);
    expect(findMany).not.toHaveBeenCalled();

    await expect(service.cleanupExpired(new Date(), 50)).resolves.toBe(1);
    expect(txQueryRaw).toHaveBeenCalledTimes(2);
    expect(deleteMany).toHaveBeenCalledWith({ where: { id: { in: ['s-exp'] } } });
  });

  it('defaults cookie Secure flag to true in production and false in development', () => {
    const prod = new WebSessionService(
      {} as PrismaService,
      createConfig({ NODE_ENV: 'production' }),
    );
    const dev = new WebSessionService(
      {} as PrismaService,
      createConfig({ NODE_ENV: 'development' }),
    );
    const explicitFalse = new WebSessionService(
      {} as PrismaService,
      createConfig({ NODE_ENV: 'production', WEB_SESSION_COOKIE_SECURE: false }),
    );

    expect(prod.cookieSecure).toBe(true);
    expect(dev.cookieSecure).toBe(false);
    expect(explicitFalse.cookieSecure).toBe(false);
  });

  it('enforces __Host- cookie prefix when secure and uses first-wins prototype-safe cookie parsing', () => {
    expect(
      extractWebSessionToken(
        { headers: { cookie: 'space_sync_session=tossed-cookie' } },
        true,
      ),
    ).toBeNull();
    expect(
      extractWebSessionToken(
        { headers: { cookie: '__Host-space_sync_session=real; space_sync_session=tossed' } },
        true,
      ),
    ).toBe('real');
    expect(
      extractWebSessionToken(
        { headers: { cookie: 'space_sync_session=dev-cookie' } },
        false,
      ),
    ).toBe('dev-cookie');

    const parsed = parseCookies('a=first; a=second; __proto__=bad');
    expect(Object.getPrototypeOf(parsed)).toBeNull();
    expect(parsed.a).toBe('first');
  });
});
