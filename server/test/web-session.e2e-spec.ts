import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { WebSessionService } from '../src/auth/web-session.service.js';

describe('WebSession PostgreSQL persistence (e2e)', () => {
  let prisma: PrismaService;
  let webSessions: WebSessionService;
  let testUserId: string;

  beforeAll(async () => {
    const config = new ConfigService({
      NODE_ENV: 'test',
      DATABASE_URL: process.env.DATABASE_URL,
      JWT_SECRET:
        process.env.JWT_SECRET ??
        'e2e-test-secret-with-at-least-thirty-two-characters',
      WEB_SESSION_TTL_SECONDS: 3600,
      CORS_ORIGIN: 'http://localhost:8081',
    });
    prisma = new PrismaService(config);
    await prisma.$connect();
    webSessions = new WebSessionService(prisma, config);

    const user = await prisma.user.create({
      data: {
        email: `web-session-e2e-${Date.now()}@example.test`,
        passwordHash: 'not-used-in-e2e',
        role: 'STUDENT',
      },
    });
    testUserId = user.id;
  });

  afterAll(async () => {
    if (testUserId) {
      await prisma.user.deleteMany({ where: { id: testUserId } });
    }
    await prisma.$disconnect();
  });

  it('creates, restores, expires at boundary, revokes, and cascades on user delete without storing raw token', async () => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: testUserId },
      select: { id: true, email: true, role: true },
    });

    const createdAt = new Date('2026-12-04T10:00:00.000Z');
    const created = await webSessions.create(user, createdAt);

    const rawRow = await prisma.webSession.findUniqueOrThrow({
      where: { id: created.id },
    });
    expect(rawRow.tokenHash).not.toBe(created.rawToken);
    expect(rawRow.expiresAt.toISOString()).toBe('2026-12-04T11:00:00.000Z');

    const active = await webSessions.resolve(
      created.rawToken,
      new Date('2026-12-04T10:59:59.000Z'),
    );
    expect(active?.user.id).toBe(user.id);

    const expired = await webSessions.resolve(
      created.rawToken,
      new Date('2026-12-04T11:00:00.000Z'),
    );
    expect(expired).toBeNull();

    expect(await webSessions.revoke(created.rawToken)).toBe(true);
    expect(
      await webSessions.resolve(created.rawToken, createdAt),
    ).toBeNull();

    const cascadeSession = await webSessions.create(user, createdAt);
    await prisma.user.delete({ where: { id: user.id } });
    testUserId = '';
    const remaining = await prisma.webSession.findUnique({
      where: { id: cascadeSession.id },
    });
    expect(remaining).toBeNull();
  });
});
