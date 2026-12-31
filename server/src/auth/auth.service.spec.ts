import { describe, expect, it, vi } from 'vitest';
import { hash, verify } from '@node-rs/argon2';
import type { ConfigService } from '@nestjs/config';
import type { StudentRegistrationService } from './student-registration.service.js';
import { AuthService } from './auth.service.js';
import { JwtStrategy } from './jwt.strategy.js';
import { TokenRevocationService } from './token-revocation.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { JwtService } from '@nestjs/jwt';

describe('student registration', () => {
  it('normalizes the email and hashes the password after the registration service verifies the code', async () => {
    const createAccount = vi.fn(async (_email: string, _code: string, hashPassword: () => Promise<string>) => {
      expect(await verify(await hashPassword(), 'long-password-123')).toBe(true);
      return { id: 'new-student', email: 'new@example.test', role: 'STUDENT', sessionVersion: 0 };
    });
    const service = new AuthService({} as PrismaService, {} as JwtService, undefined, undefined,
      { createAccount } as unknown as StudentRegistrationService);
    await expect(service.createStudent({
      email: '  New@Example.test  ', password: 'long-password-123', code: '123456',
    })).resolves.toMatchObject({ role: 'STUDENT' });
    expect(createAccount).toHaveBeenCalledWith('new@example.test', '123456', expect.any(Function));
  });

  it('rejects registration from clients that omit email verification', async () => {
    const service = new AuthService({} as PrismaService, {} as JwtService);
    await expect(service.register({ email: 'used@example.test', password: 'long-password-123' }))
      .rejects.toMatchObject({ response: { code: 'EMAIL_VERIFICATION_REQUIRED' } });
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
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const signAsync = vi.fn().mockResolvedValue('rotated-jwt');
    const revocation = new TokenRevocationService();
    const tx = {
      user: { updateMany }, webSession: { deleteMany },
      refreshToken: { create: vi.fn(), updateMany: vi.fn() },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'student-1', email: 'student@example.test', role: 'STUDENT', sessionVersion: 1 }]),
    };
    const service = new AuthService(
      {
        user: {
          findUnique: vi.fn().mockResolvedValue({
            id: 'student-1',
            email: 'student@example.test',
            role: 'STUDENT',
            passwordHash: currentHash,
            sessionVersion: 0,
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

    expect(res).toEqual({ updated: true, accessToken: 'rotated-jwt', refreshToken: expect.any(String) });
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'student-1', sessionVersion: 0 },
      data: {
        passwordHash: expect.any(String),
        passwordChangedAt: expect.any(Date),
        sessionVersion: { increment: 1 },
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
          sessionVersion: 0,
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
    const queryRaw = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([{ id: 'admin-1', email: 'admin@campus.edu', role: 'ADMIN', sessionVersion: 0 }]);
    const count = vi.fn().mockResolvedValue(adminCount);
    const create =
      createImpl ??
      vi.fn().mockImplementation(async ({ data }) => ({
        id: 'admin-1',
        email: data.email,
        role: data.role,
        sessionVersion: 0,
      }));
    const prisma = {
      user: { count, create },
      $transaction: vi.fn(
        async (fn: (tx: { $queryRaw: typeof queryRaw; user: { count: typeof count; create: typeof create }; refreshToken: { create: ReturnType<typeof vi.fn> } }) => unknown) =>
          fn({ $queryRaw: queryRaw, user: { count, create }, refreshToken: { create: vi.fn() } }),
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

    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledWith({
      data: {
        email: 'admin@campus.edu',
        passwordHash: expect.any(String),
        role: 'ADMIN',
      },
      select: { id: true, email: true, role: true, sessionVersion: true },
    });
    expect(session).toEqual({
      accessToken: 'admin-jwt',
      refreshToken: expect.any(String),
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
      service.requestStudentCode('outsider@gmail.com'),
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

  it('supports student self-deletion (hard-delete without history, anonymize with history) and blocks admin self-delete', async () => {
    const passwordHash = await hash('student-pass-1234', { algorithm: 2 });
    const userDelete = vi.fn().mockResolvedValue({});
    const userUpdate = vi.fn().mockResolvedValue({});
    const reservationCount = vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(2);
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'stu-1', email: 's@campus.edu', role: 'STUDENT', sessionVersion: 0 }]),
      reservation: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        count: reservationCount,
      },
      facilityIssue: {
        findMany: vi.fn().mockResolvedValue([]),
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        count: vi.fn().mockResolvedValue(0),
      },
      facilityIssueUpdate: { count: vi.fn().mockResolvedValue(0) },
      roomBlock: { count: vi.fn().mockResolvedValue(0) },
      webSession: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      refreshToken: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      waitlistEntry: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      inboxNotification: { deleteMany: vi.fn().mockResolvedValue({ count: 0 }) },
      user: { delete: userDelete, update: userUpdate },
    };
    const prisma = {
      user: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'stu-1',
          passwordHash,
          deletedAt: null,
        }),
      },
      $transaction: vi.fn((cb: (client: typeof tx) => Promise<unknown>) => cb(tx)),
    };
    const revocation = new TokenRevocationService();
    const service = new AuthService(
      prisma as unknown as PrismaService,
      {} as JwtService,
      revocation,
    );

    await expect(
      service.deleteAccount(
        { userId: 'adm-1', email: 'a@campus.edu', role: 'ADMIN' },
        'student-pass-1234',
      ),
    ).rejects.toMatchObject({ status: 403, response: { code: 'ADMIN_CANNOT_SELF_DELETE' } });

    await expect(
      service.deleteAccount(
        { userId: 'stu-1', email: 's@campus.edu', role: 'STUDENT' },
        'wrong-password',
      ),
    ).rejects.toMatchObject({ status: 401, response: { code: 'INVALID_CREDENTIALS' } });

    // No history -> hard delete
    await expect(
      service.deleteAccount(
        { userId: 'stu-1', email: 's@campus.edu', role: 'STUDENT', jti: 'jti-1' },
        'student-pass-1234',
      ),
    ).resolves.toEqual({ deleted: true, anonymized: false });
    expect(userDelete).toHaveBeenCalledWith({ where: { id: 'stu-1' } });
    expect(await revocation.isRevoked('jti-1')).toBe(true);

    // With history -> irreversible anonymization
    await expect(
      service.deleteAccount(
        { userId: 'stu-1', email: 's@campus.edu', role: 'STUDENT' },
        'student-pass-1234',
      ),
    ).resolves.toEqual({ deleted: true, anonymized: true });
    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'stu-1' },
        data: expect.objectContaining({
          email: 'deleted-stu-1@deleted.invalid',
          pushToken: null,
          sessionVersion: { increment: 1 },
        }),
      }),
    );

    // Deleted account cannot sign in
    prisma.user.findUnique.mockResolvedValueOnce({
      id: 'stu-1',
      email: 'deleted-stu-1@deleted.invalid',
      passwordHash,
      role: 'STUDENT',
      sessionVersion: 1,
      deletedAt: new Date(),
    });
    await expect(
      service.verifyCredentials({
        email: 'deleted-stu-1@deleted.invalid',
        password: 'student-pass-1234',
      }),
    ).rejects.toMatchObject({ status: 401, response: { code: 'INVALID_CREDENTIALS' } });
  });

  it('caches authenticated user lookups in Redis and skips Prisma on cache hit', async () => {
    const config = {
      getOrThrow: () => '12345678901234567890123456789012',
    } as unknown as ConfigService;
    const findUnique = vi.fn().mockResolvedValue({
      id: 'user-cached',
      email: 'cached@campus.edu',
      role: 'STUDENT',
      passwordChangedAt: null,
      sessionVersion: 2,
      deletedAt: null,
    });
    const store = new Map<string, unknown>();
    const cache = {
      getDirect: vi.fn(async (key: string) => store.get(key) ?? null),
      setDirect: vi.fn(async (key: string, value: unknown) => {
        store.set(key, value);
      }),
    };
    const strategy = new JwtStrategy(
      config,
      { user: { findUnique } } as unknown as PrismaService,
      undefined,
      cache as never,
    );

    const first = await strategy.validate({
      sub: 'user-cached',
      email: 'cached@campus.edu',
      exp: 9999999999,
      sessionVersion: 2,
    });
    const second = await strategy.validate({
      sub: 'user-cached',
      email: 'cached@campus.edu',
      exp: 9999999999,
      sessionVersion: 2,
    });

    expect(first).toMatchObject({ userId: 'user-cached', role: 'STUDENT' });
    expect(second).toMatchObject({ userId: 'user-cached', role: 'STUDENT' });
    expect(findUnique).toHaveBeenCalledTimes(1);
    expect(cache.setDirect).toHaveBeenCalledWith(
      'auth:user:user-cached',
      expect.objectContaining({ id: 'user-cached', sessionVersion: 2 }),
      60,
    );
  });

});
