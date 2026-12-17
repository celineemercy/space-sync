import { describe, expect, it, vi } from 'vitest';
import { hash, verify } from '@node-rs/argon2';
import type { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './jwt.strategy.js';
import { TokenRevocationService } from './token-revocation.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { JwtService } from '@nestjs/jwt';

describe('student registration', () => {
  it('normalizes email, hashes the password, creates only a student, and returns a session', async () => {
    const create = vi.fn().mockImplementation(async ({ data }) => ({ id: 'new-student', ...data }));
    const signAsync = vi.fn().mockResolvedValue('new-token');
    const service = new AuthService({ user: { create } } as unknown as PrismaService, { signAsync } as unknown as JwtService);

    const session = await service.register({ email: '  New@Example.test  ', password: 'long-password-123' });

    expect(create).toHaveBeenCalledWith({ data: { email: 'new@example.test', passwordHash: expect.any(String), role: 'STUDENT' } });
    expect(await verify(create.mock.calls[0][0].data.passwordHash, 'long-password-123')).toBe(true);
    expect(session).toEqual({ accessToken: 'new-token', user: { id: 'new-student', email: 'new@example.test', role: 'STUDENT' } });
  });

  it('returns a useful conflict when the email is already registered', async () => {
    const create = vi.fn().mockRejectedValue({ code: 'P2002' });
    const service = new AuthService({ user: { create } } as unknown as PrismaService, {} as JwtService);
    await expect(service.register({ email: 'used@example.test', password: 'long-password-123' })).rejects.toMatchObject({ response: { code: 'EMAIL_IN_USE' } });
  });

  it('revokes JWT jti on logout and locks out an account after repeated failed logins', async () => {
    const revocation = new TokenRevocationService();
    const service = new AuthService(
      { user: { findUnique: vi.fn().mockResolvedValue(null) } } as unknown as PrismaService,
      {} as JwtService,
      revocation,
    );

    await service.logout({
      userId: 'user-1',
      email: 'student@example.test',
      role: 'STUDENT',
      jti: 'jti-123',
      expiresAt: Math.floor(Date.now() / 1000) + 600,
    });
    await expect(revocation.isRevoked('jti-123')).resolves.toBe(true);

    for (let i = 0; i < 10; i++) {
      await expect(
        service.verifyCredentials({
          email: 'locked@example.test',
          password: 'wrong-password',
        }),
      ).rejects.toMatchObject({ status: 401, response: { code: 'INVALID_CREDENTIALS' } });
    }
    await expect(
      service.verifyCredentials(
        {
          email: 'locked@example.test',
          password: 'wrong-password',
        },
        '10.0.0.1',
      ),
    ).rejects.toMatchObject({ status: 401, response: { code: 'INVALID_CREDENTIALS' } });

    await expect(
      service.verifyCredentials({
        email: 'locked@example.test',
        password: 'wrong-password',
      }),
    ).rejects.toMatchObject({ status: 429, response: { code: 'TOO_MANY_LOGIN_ATTEMPTS' } });

    await expect(
      service.logout({
        userId: 'user-1',
        email: 'student@example.test',
        role: 'STUDENT',
        authType: 'web',
        sessionId: 'sess-1',
      }),
    ).rejects.toMatchObject({ status: 401, response: { code: 'AMBIGUOUS_AUTH' } });
  });

  it('fails closed on isRevoked when Redis is configured and unreachable', async () => {
    const failingRedis = {
      get: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      set: vi.fn(),
      del: vi.fn(),
      eval: vi.fn(),
      quit: vi.fn(),
      disconnect: vi.fn(),
    };
    const revocation = new TokenRevocationService(undefined, undefined, failingRedis);
    await expect(revocation.isRevoked('jti-1')).rejects.toMatchObject({
      status: 503,
      response: { code: 'AUTH_SERVICE_UNAVAILABLE' },
    });
  });

  it('rejects reusing the same password, updates passwordChangedAt, revokes old jti, and rotates bearer JWT', async () => {
    const currentHash = await hash('OldStudentPass123');
    const update = vi.fn().mockResolvedValue({});
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const signAsync = vi.fn().mockResolvedValue('rotated-jwt');
    const revocation = new TokenRevocationService();
    const tx = { user: { update }, webSession: { deleteMany } };
    const service = new AuthService(
      {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'student-1',
            email: 'student@example.test',
            role: 'STUDENT',
            passwordHash: currentHash,
          }),
        },
        $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
      } as unknown as PrismaService,
      { signAsync } as unknown as JwtService,
      revocation,
    );

    const actor = {
      userId: 'student-1',
      email: 'student@example.test',
      role: 'STUDENT' as const,
      authType: 'bearer' as const,
      jti: 'old-jti',
      expiresAt: Math.floor(Date.now() / 1000) + 600,
    };

    await expect(
      service.changePassword(actor, {
        currentPassword: 'OldStudentPass123',
        newPassword: 'OldStudentPass123',
      }),
    ).rejects.toMatchObject({ status: 400, response: { code: 'SAME_PASSWORD' } });

    const res = await service.changePassword(actor, {
      currentPassword: 'OldStudentPass123',
      newPassword: 'NewStudentPass456',
    });

    expect(res).toEqual({ updated: true, accessToken: 'rotated-jwt' });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'student-1' },
      data: {
        passwordHash: expect.any(String),
        passwordChangedAt: expect.any(Date),
      },
    });
    expect(await revocation.isRevoked('old-jti')).toBe(true);
    expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'student-1' } });
  });

  it('rejects Bearer JWTs issued before user.passwordChangedAt in JwtStrategy', async () => {
    const changedAt = new Date('2026-12-16T10:00:00.000Z');
    const changedSec = Math.floor(changedAt.getTime() / 1000);
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'u1',
          email: 'u1@example.test',
          role: 'STUDENT',
          passwordChangedAt: changedAt,
        }),
      },
    } as unknown as PrismaService;
    const config = {
      getOrThrow: vi.fn().mockReturnValue('test-secret-key-32-chars-minimum!'),
    } as unknown as ConfigService;
    const strategy = new JwtStrategy(config, prisma);

    await expect(
      strategy.validate({
        sub: 'u1',
        email: 'u1@example.test',
        iat: changedSec - 5,
        exp: changedSec + 3600,
      }),
    ).resolves.toBeNull();

    await expect(
      strategy.validate({
        sub: 'u1',
        email: 'u1@example.test',
        iat: changedSec,
        exp: changedSec + 3600,
      }),
    ).resolves.toMatchObject({ userId: 'u1', role: 'STUDENT' });
  });
});

describe('role-checked login and first-time admin setup', () => {
  const makeConfig = (values: Record<string, string | undefined>) =>
    ({
      get: vi.fn((key: string) => values[key]),
    }) as unknown as ConfigService;

  const makeTxPrisma = (adminCount: number, createImpl?: ReturnType<typeof vi.fn>) => {
    const queryRaw = vi.fn().mockResolvedValue([]);
    const count = vi.fn().mockResolvedValue(adminCount);
    const create =
      createImpl ??
      vi.fn().mockImplementation(async ({ data }) => ({
        id: 'admin-1',
        email: data.email,
        role: data.role,
      }));
    const prisma = {
      user: { count, create },
      $transaction: vi.fn(
        async (fn: (tx: { $queryRaw: typeof queryRaw; user: { count: typeof count; create: typeof create } }) => unknown) =>
          fn({ $queryRaw: queryRaw, user: { count, create } }),
      ),
    } as unknown as PrismaService;
    return { prisma, queryRaw, count, create };
  };

  it('rejects valid credentials when expectedRole does not match', async () => {
    const passwordHash = await hash('student-password-123');
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'student-1',
          email: 'student@example.test',
          passwordHash,
          role: 'STUDENT',
        }),
      },
    } as unknown as PrismaService;
    const service = new AuthService(prisma, {} as JwtService);

    await expect(
      service.verifyCredentials({
        email: 'student@example.test',
        password: 'student-password-123',
        expectedRole: 'ADMIN',
      }),
    ).rejects.toMatchObject({ status: 403, response: { code: 'ROLE_MISMATCH' } });

    await expect(
      service.verifyCredentials({
        email: 'student@example.test',
        password: 'student-password-123',
        expectedRole: 'STUDENT',
      }),
    ).resolves.toMatchObject({ id: 'student-1', role: 'STUDENT' });
  });

  it('reports setup status according to NODE_ENV, token, and admin count', async () => {
    const devZero = new AuthService(
      makeTxPrisma(0).prisma,
      {} as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'development' }),
    );
    await expect(devZero.getAdminSetupStatus()).resolves.toEqual({
      canSetup: true,
      requiresToken: false,
    });

    const prodNoToken = new AuthService(
      makeTxPrisma(0).prisma,
      {} as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'production' }),
    );
    await expect(prodNoToken.getAdminSetupStatus()).resolves.toEqual({
      canSetup: false,
      requiresToken: false,
    });

    const prodWithToken = new AuthService(
      makeTxPrisma(0).prisma,
      {} as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'production', ADMIN_SETUP_TOKEN: 'secret-setup-token-1234' }),
    );
    await expect(prodWithToken.getAdminSetupStatus()).resolves.toEqual({
      canSetup: true,
      requiresToken: true,
    });

    const devHasAdmin = new AuthService(
      makeTxPrisma(1).prisma,
      {} as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'development' }),
    );
    await expect(devHasAdmin.getAdminSetupStatus()).resolves.toEqual({
      canSetup: false,
      requiresToken: false,
    });
  });

  it('creates the first admin and locks out subsequent attempts', async () => {
    const { prisma, queryRaw, create } = makeTxPrisma(0);
    const signAsync = vi.fn().mockResolvedValue('admin-jwt');
    const service = new AuthService(
      prisma,
      { signAsync } as unknown as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'development' }),
    );

    const session = await service.setupAdmin({
      email: '  Admin@Campus.edu ',
      password: 'admin-password-1234',
    });

    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        email: 'admin@campus.edu',
        passwordHash: expect.any(String),
        role: 'ADMIN',
      },
      select: { id: true, email: true, role: true },
    });
    expect(session).toEqual({
      accessToken: 'admin-jwt',
      user: { id: 'admin-1', email: 'admin@campus.edu', role: 'ADMIN' },
    });

    const lockedService = new AuthService(
      makeTxPrisma(1).prisma,
      {} as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'development' }),
    );
    await expect(
      lockedService.setupAdmin({
        email: 'second@campus.edu',
        password: 'admin-password-1234',
      }),
    ).rejects.toMatchObject({ status: 409, response: { code: 'ADMIN_ALREADY_EXISTS' } });
  });

  it('enforces setup token and production fail-closed behavior and rejects existing emails', async () => {
    const prodNoToken = new AuthService(
      makeTxPrisma(0).prisma,
      {} as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'production' }),
    );
    await expect(
      prodNoToken.createFirstAdmin({
        email: 'admin@campus.edu',
        password: 'admin-password-1234',
      }),
    ).rejects.toMatchObject({ status: 403, response: { code: 'ADMIN_SETUP_DISABLED' } });

    const prodWithToken = new AuthService(
      makeTxPrisma(0).prisma,
      {} as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'production', ADMIN_SETUP_TOKEN: 'secret-setup-token-1234' }),
    );
    await expect(
      prodWithToken.createFirstAdmin({
        email: 'admin@campus.edu',
        password: 'admin-password-1234',
        setupToken: 'wrong-token',
      }),
    ).rejects.toMatchObject({ status: 403, response: { code: 'INVALID_SETUP_TOKEN' } });

    const duplicate = new AuthService(
      makeTxPrisma(0, vi.fn().mockRejectedValue({ code: 'P2002' })).prisma,
      {} as JwtService,
      undefined,
      makeConfig({ NODE_ENV: 'development' }),
    );
    await expect(
      duplicate.createFirstAdmin({
        email: 'student@campus.edu',
        password: 'admin-password-1234',
      }),
    ).rejects.toMatchObject({ status: 409, response: { code: 'EMAIL_IN_USE' } });
  });

  it('enforces ALLOWED_EMAIL_DOMAINS when configured', async () => {
    const service = new AuthService(
      { user: { create: vi.fn() } } as unknown as PrismaService,
      {} as JwtService,
      undefined,
      makeConfig({ ALLOWED_EMAIL_DOMAINS: 'campus.ac.id,student.campus.ac.id' }),
    );
    await expect(
      service.createStudent({
        email: 'outsider@gmail.com',
        password: 'valid-password-123',
      }),
    ).rejects.toMatchObject({ status: 400, response: { code: 'EMAIL_DOMAIN_NOT_ALLOWED' } });
  });

  it('locks an account globally after 25 failed logins across distinct IPs', async () => {
    const revocation = new TokenRevocationService();
    const service = new AuthService(
      { user: { findUnique: vi.fn().mockResolvedValue(null) } } as unknown as PrismaService,
      {} as JwtService,
      revocation,
    );
    for (let i = 0; i < 25; i++) {
      await expect(
        service.verifyCredentials(
          { email: 'target@campus.edu', password: 'wrong-password' },
          `10.0.0.${i + 1}`,
        ),
      ).rejects.toMatchObject({ status: 401 });
    }
    await expect(
      service.verifyCredentials(
        { email: 'target@campus.edu', password: 'wrong-password' },
        '10.0.1.99',
      ),
    ).rejects.toMatchObject({ status: 429, response: { code: 'TOO_MANY_LOGIN_ATTEMPTS' } });
  });

  it('rotates refresh tokens and revokes the entire family on reuse', async () => {
    const rows = new Map<
      string,
      {
        id: string;
        tokenHash: string;
        familyId: string;
        userId: string;
        expiresAt: Date;
        revokedAt: Date | null;
        user: { id: string; email: string; role: 'STUDENT' | 'ADMIN' };
      }
    >();
    const refreshTokenDelegate = {
      create: vi.fn(async ({ data }) => {
        const row = {
          id: `rt-${rows.size + 1}`,
          ...data,
          revokedAt: null,
          user: { id: data.userId, email: 'u@campus.edu', role: 'STUDENT' as const },
        };
        rows.set(data.tokenHash, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }) => rows.get(where.tokenHash) ?? null),
      updateMany: vi.fn(async ({ where, data }) => {
        let count = 0;
        for (const row of rows.values()) {
          const idOk = !where.id || row.id === where.id;
          const famOk = !where.familyId || row.familyId === where.familyId;
          const revOk = where.revokedAt === undefined || row.revokedAt === where.revokedAt;
          if (idOk && famOk && revOk) {
            row.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      }),
    };
    const prisma = {
      user: {
        create: vi.fn().mockResolvedValue({
          id: 'u1',
          email: 'u@campus.edu',
          role: 'STUDENT',
        }),
      },
      refreshToken: refreshTokenDelegate,
      $transaction: vi.fn(async (fn: (tx: unknown) => unknown) =>
        fn({ refreshToken: refreshTokenDelegate }),
      ),
    } as unknown as PrismaService;
    const service = new AuthService(
      prisma,
      { signAsync: vi.fn().mockResolvedValue('jwt-token') } as unknown as JwtService,
    );

    const initial = await service.register({
      email: 'u@campus.edu',
      password: 'valid-password-123',
    });
    expect(initial.refreshToken).toBeTruthy();

    const rotated = await service.refreshSession(initial.refreshToken!);
    expect(rotated.refreshToken).toBeTruthy();
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);

    // Reusing the revoked initial token revokes the entire family
    await expect(service.refreshSession(initial.refreshToken!)).rejects.toMatchObject({
      status: 401,
      response: { code: 'SESSION_INVALID' },
    });
    await expect(service.refreshSession(rotated.refreshToken)).rejects.toMatchObject({
      status: 401,
      response: { code: 'SESSION_INVALID' },
    });
  });
});
