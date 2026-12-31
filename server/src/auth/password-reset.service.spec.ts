import type { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { PasswordResetService } from './password-reset.service.js';

const SECRET = '12345678901234567890123456789012';

function makeConfig(): ConfigService {
  const values: Record<string, string> = {
    REGISTRATION_CODE_SECRET: SECRET,
    REGISTRATION_EMAIL_FROM: 'noreply@campus.edu',
  };
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

describe('PasswordResetService', () => {
  it('returns accepted without sending mail for nonexistent or deleted accounts', async () => {
    const sendMail = vi.fn();
    const executeRaw = vi.fn();
    const prisma = {
      user: { findUnique: vi.fn().mockResolvedValue(null) },
      $executeRaw: executeRaw,
    } as unknown as PrismaService;
    const service = new PasswordResetService(
      prisma,
      makeConfig(),
      undefined,
      { sendMail } as never,
    );

    await expect(service.requestCode('ghost@campus.edu')).resolves.toEqual({
      accepted: true,
      resendAfterSeconds: 60,
    });
    expect(executeRaw).not.toHaveBeenCalled();
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('rejects wrong codes and increments attempts, then resets password and invalidates sessions on valid code', async () => {
    const email = 'student@campus.edu';
    const goodCode = '654321';
    const goodDigest = createHmac('sha256', SECRET)
      .update(`password-reset:${email}:${goodCode}`)
      .digest('hex');
    const resetCodeUpdate = vi.fn().mockResolvedValue({});
    const userUpdate = vi.fn().mockResolvedValue({});
    const webDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const refreshUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const deleteDirect = vi.fn().mockResolvedValue(undefined);

    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([
        {
          digest: goodDigest,
          expiresAt: new Date(Date.now() + 60_000),
          attempts: 0,
        },
      ]),
      passwordResetCode: { update: resetCodeUpdate },
      user: {
        findUnique: vi
          .fn()
          .mockResolvedValue({ id: 'stu-1', deletedAt: null }),
        update: userUpdate,
      },
      webSession: { deleteMany: webDeleteMany },
      refreshToken: { updateMany: refreshUpdateMany },
    };

    const prisma = {
      $transaction: vi.fn((fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
    } as unknown as PrismaService;

    const service = new PasswordResetService(
      prisma,
      makeConfig(),
      { deleteDirect } as never,
      { sendMail: vi.fn() } as never,
    );

    await expect(
      service.confirmReset(email, '000000', 'new-secure-password-123'),
    ).rejects.toMatchObject({
      status: 400,
      response: { code: 'INVALID_RESET_CODE' },
    });
    expect(resetCodeUpdate).toHaveBeenCalledWith({
      where: { email },
      data: { attempts: { increment: 1 } },
    });

    await expect(
      service.confirmReset(email, goodCode, 'new-secure-password-123'),
    ).resolves.toEqual({ updated: true });
    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'stu-1' },
        data: expect.objectContaining({
          sessionVersion: { increment: 1 },
        }),
      }),
    );
    expect(webDeleteMany).toHaveBeenCalledWith({ where: { userId: 'stu-1' } });
    expect(refreshUpdateMany).toHaveBeenCalled();
    expect(deleteDirect).toHaveBeenCalledWith('auth:user:stu-1');
  });
});
