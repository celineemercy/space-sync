import { describe, expect, it, vi } from 'vitest';
import { AuditLogService } from './audit-log.module.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { scrubPii } from '../common/error-telemetry.js';

describe('AuditLogService & error telemetry', () => {
  it('records and paginates audit logs safely', async () => {
    const create = vi.fn().mockResolvedValue({ id: 'a1' });
    const now = new Date('2030-01-01T00:00:00.000Z');
    const findMany = vi.fn().mockResolvedValue([
      {
        id: 'a1',
        actorId: 'admin-1',
        action: 'admin_role_changed',
        targetType: 'User',
        targetId: 'u2',
        metadata: { role: 'STUDENT' },
        createdAt: now,
      },
    ]);
    const count = vi.fn().mockResolvedValue(1);
    const service = new AuditLogService({
      auditLog: { create, findMany, count },
    } as unknown as PrismaService);

    await service.record({
      actorId: 'admin-1',
      action: 'admin_role_changed',
      targetType: 'User',
      targetId: 'u2',
      metadata: { role: 'STUDENT' },
    });
    expect(create).toHaveBeenCalledTimes(1);

    const listed = await service.list({ page: '1', limit: '20' });
    expect(listed.total).toBe(1);
    expect(listed.items[0]?.createdAt).toBe(now.toISOString());
  });

  it('scrubs emails and bearer/JWT tokens from error messages', () => {
    const scrubbed = scrubPii(
      'Failed for student@campus.edu with Bearer secretToken123 and eyJhbGciOiJIUzI1NiJ9.abc.def',
    );
    expect(scrubbed).not.toContain('student@campus.edu');
    expect(scrubbed).not.toContain('secretToken123');
    expect(scrubbed).not.toContain('eyJhbGci');
  });
});
