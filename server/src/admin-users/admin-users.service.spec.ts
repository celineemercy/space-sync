import { describe, expect, it, vi } from 'vitest';
import { verify } from '@node-rs/argon2';
import { UserRole } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AdminUsersService } from './admin-users.service.js';

const adminActor = {
  userId: 'admin-1',
  email: 'admin@space-sync.test',
  role: 'ADMIN' as const,
};
const studentActor = {
  userId: 'student-1',
  email: 'student@example.test',
  role: 'STUDENT' as const,
};

describe('AdminUsersService', () => {
  it('creates an admin account with Argon2id hash and rejects non-admin actors or duplicate emails', async () => {
    const create = vi.fn().mockImplementation(async ({ data }) => ({
      id: 'admin-new',
      email: data.email,
      role: data.role,
      createdAt: new Date('2026-12-16T00:00:00.000Z'),
    }));
    const service = new AdminUsersService({
      user: { create },
    } as unknown as PrismaService);

    await expect(
      service.createAdmin(studentActor, {
        email: 'x@space-sync.test',
        password: 'super-secure-password-123',
      }),
    ).rejects.toMatchObject({ status: 403, response: { code: 'ADMIN_REQUIRED' } });

    const created = await service.createAdmin(adminActor, {
      email: '  New.Admin@Space-Sync.Test  ',
      password: 'super-secure-password-123',
    });
    expect(created).toEqual({
      id: 'admin-new',
      email: 'new.admin@space-sync.test',
      role: 'ADMIN',
      createdAt: '2026-12-16T00:00:00.000Z',
    });
    expect(
      await verify(
        create.mock.calls[0][0].data.passwordHash,
        'super-secure-password-123',
      ),
    ).toBe(true);

    create.mockRejectedValueOnce({ code: 'P2002' });
    await expect(
      service.createAdmin(adminActor, {
        email: 'new.admin@space-sync.test',
        password: 'super-secure-password-123',
      }),
    ).rejects.toMatchObject({ status: 409, response: { code: 'EMAIL_IN_USE' } });
  });

  it('prevents self-demotion and removing the last admin, and invalidates web sessions on role change', async () => {
    const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const count = vi.fn().mockResolvedValue(1);
    const findUnique = vi.fn().mockResolvedValue({
      id: 'admin-2',
      email: 'other@space-sync.test',
      role: UserRole.ADMIN,
      createdAt: new Date('2026-12-16T00:00:00.000Z'),
    });
    const update = vi.fn().mockResolvedValue({
      id: 'admin-2',
      email: 'other@space-sync.test',
      role: UserRole.STUDENT,
      createdAt: new Date('2026-12-16T00:00:00.000Z'),
    });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([]),
      user: { findUnique, count, update },
      webSession: { deleteMany },
    };
    const service = new AdminUsersService({
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    } as unknown as PrismaService);

    await expect(
      service.updateRole(adminActor, adminActor.userId, { role: 'STUDENT' }),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CANNOT_DEMOTE_SELF' },
    });

    await expect(
      service.updateRole(adminActor, 'admin-2', { role: 'STUDENT' }),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'LAST_ADMIN_REQUIRED' },
    });

    count.mockResolvedValueOnce(2);
    const demoted = await service.updateRole(adminActor, 'admin-2', {
      role: 'STUDENT',
    });
    expect(demoted.role).toBe('STUDENT');
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'admin-2' },
        data: expect.objectContaining({
          role: UserRole.STUDENT,
          sessionVersion: { increment: 1 },
        }),
      }),
    );
    expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'admin-2' } });
  });

  it('resets a target user password, updates passwordChangedAt, blocks self-reset, and revokes web sessions', async () => {
    const update = vi.fn().mockResolvedValue({});
    const deleteMany = vi.fn().mockResolvedValue({ count: 2 });
    const tx = {
      user: { update },
      webSession: { deleteMany },
    };
    const service = new AdminUsersService({
      user: { findUnique: vi.fn().mockResolvedValue({ id: 'user-2' }) },
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    } as unknown as PrismaService);

    await expect(
      service.resetPassword(adminActor, adminActor.userId, {
        password: 'new-strong-password-456',
      }),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'USE_SELF_PASSWORD_CHANGE' },
    });

    const result = await service.resetPassword(adminActor, 'user-2', {
      password: 'new-strong-password-456',
    });
    expect(result).toEqual({ updated: true, id: 'user-2' });
    expect(
      await verify(
        update.mock.calls[0][0].data.passwordHash,
        'new-strong-password-456',
      ),
    ).toBe(true);
    expect(update.mock.calls[0][0].data.passwordChangedAt).toBeInstanceOf(Date);
    expect(deleteMany).toHaveBeenCalledWith({ where: { userId: 'user-2' } });
  });
});
