import { describe, expect, it, vi } from 'vitest';
import { verify } from '@node-rs/argon2';
import { AuthService } from './auth.service.js';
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
});
