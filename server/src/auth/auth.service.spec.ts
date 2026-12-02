import { describe, expect, it, vi } from 'vitest';
import { verify } from '@node-rs/argon2';
import { AuthService } from './auth.service.js';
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
});
