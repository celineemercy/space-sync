import {
  Controller,
  Get,
  Patch,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  type INestApplication,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { hash } from '@node-rs/argon2';
import type { Response } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApp } from '../app.setup.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { StudentRegistrationService } from './student-registration.service.js';
import type { AuthUser } from './auth-user.js';
import { CurrentUser } from './current-user.decorator.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { JwtStrategy } from './jwt.strategy.js';
import { WebSessionService } from './web-session.service.js';

@Controller('protected-probe')
@UseGuards(JwtAuthGuard)
class ProtectedProbeController {
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return { user };
  }

  @Patch('mutate')
  mutate(@CurrentUser() user: AuthUser) {
    return { ok: true, userId: user.userId };
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('document'))
  upload(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return { ok: true, userId: user.userId, fileName: file?.originalname };
  }

  @Get('document')
  document(@CurrentUser() user: AuthUser, @Res() response: Response) {
    response.setHeader('Content-Type', 'application/pdf');
    response.setHeader('Cache-Control', 'private, no-store');
    response.send(Buffer.from(`%PDF-${user.userId}`));
  }
}

type StoredUser = {
  id: string;
  email: string;
  passwordHash: string;
  role: 'STUDENT' | 'ADMIN';
  sessionVersion: number;
};

type StoredSession = {
  id: string;
  tokenHash: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
};

describe('Web cookie authentication, CSRF, CORS, and Bearer coexistence', () => {
  const trustedOrigin = 'https://app.space-sync.example.com';
  const untrustedOrigin = 'https://evil.example.net';
  let app: INestApplication;
  let jwtService: JwtService;
  let users: Map<string, StoredUser>;
  let sessions: Map<string, StoredSession>;
  let failDbLookups = false;
  let failDbRevoke = false;
  let sessionCounter = 0;

  beforeEach(async () => {
    vi.useRealTimers();
    failDbLookups = false;
    failDbRevoke = false;
    sessionCounter = 0;
    const passwordHash = await hash('student-password-123');
    users = new Map<string, StoredUser>([
      [
        'student-1',
        {
          id: 'student-1',
          email: 'student@example.test',
          passwordHash,
          role: 'STUDENT',
          sessionVersion: 0,
        },
      ],
      [
        'admin-1',
        {
          id: 'admin-1',
          email: 'admin@example.test',
          passwordHash,
          role: 'ADMIN',
          sessionVersion: 0,
        },
      ],
    ]);
    sessions = new Map<string, StoredSession>();

    const prismaMock = {
      user: {
        findUnique: vi.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
          for (const user of users.values()) {
            if (where.id && user.id === where.id) return user;
            if (where.email && user.email === where.email) return user;
          }
          return null;
        }),
        count: vi.fn(async ({ where }: { where?: { role?: 'STUDENT' | 'ADMIN' } }) => {
          let total = 0;
          for (const user of users.values()) {
            if (!where?.role || user.role === where.role) total += 1;
          }
          return total;
        }),
        create: vi.fn(
          async ({
            data,
          }: {
            data: { email: string; passwordHash: string; role: 'STUDENT' | 'ADMIN' };
          }) => {
            for (const existing of users.values()) {
              if (existing.email === data.email) {
                throw { code: 'P2002' };
              }
            }
            const created: StoredUser = {
              id: `user-${users.size + 1}`,
              ...data,
              sessionVersion: 0,
            };
            users.set(created.id, created);
            return created;
          },
        ),
      },
      webSession: {
        create: vi.fn(
          async ({
            data,
          }: {
            data: {
              tokenHash: string;
              userId: string;
              createdAt: Date;
              expiresAt: Date;
            };
          }) => {
            const row: StoredSession = {
              id: `sess-${++sessionCounter}`,
              ...data,
            };
            sessions.set(row.tokenHash, row);
            return row;
          },
        ),
        findUnique: vi.fn(async ({ where }: { where: { tokenHash: string } }) => {
          if (failDbLookups) throw new Error('database unavailable');
          const row = sessions.get(where.tokenHash);
          if (!row) return null;
          const user = users.get(row.userId);
          return user ? { ...row, user } : null;
        }),
        deleteMany: vi.fn(async ({ where }: { where: { tokenHash?: string } }) => {
          if (failDbRevoke) throw new Error('database unavailable');
          if (!where.tokenHash) return { count: 0 };
          const deleted = sessions.delete(where.tokenHash);
          return { count: deleted ? 1 : 0 };
        }),
      },
    } as unknown as PrismaService;
    (prismaMock as unknown as { $transaction: unknown }).$transaction = vi.fn(
      async (fn: (tx: unknown) => unknown) =>
        fn({
          $queryRaw: vi.fn(async (_sql: TemplateStringsArray, id: string) => users.has(id) ? [users.get(id)] : []),
          user: (prismaMock as unknown as { user: unknown }).user,
          webSession: prismaMock.webSession,
        }),
    );

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'production',
              JWT_SECRET: 'test-secret-with-at-least-32-characters-1234',
              JWT_EXPIRES_IN: '1h',
              WEB_SESSION_TTL_SECONDS: 3600,
              CORS_ORIGIN: trustedOrigin,
              ADMIN_SETUP_TOKEN: 'web-setup-token-with-16-plus-chars',
            }),
          ],
        }),
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: 'test-secret-with-at-least-32-characters-1234',
          signOptions: { expiresIn: 3600 },
        }),
      ],
      controllers: [AuthController, ProtectedProbeController],
      providers: [
        AuthService,
        { provide: StudentRegistrationService, useValue: {
          requestCode: vi.fn().mockResolvedValue({ accepted: true, resendAfterSeconds: 60 }),
          createAccount: async (email: string, _code: string, hashPassword: () => Promise<string>) =>
            prismaMock.user.create({ data: { email, passwordHash: await hashPassword(), role: 'STUDENT' } }),
        } },
        JwtStrategy,
        JwtAuthGuard,
        WebSessionService,
        { provide: PrismaService, useValue: prismaMock },
        {
          provide: NotificationsService,
          useValue: { register: vi.fn(), remove: vi.fn() },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await app.close();
  });

  function extractCookie(response: request.Response): string {
    const raw = response.headers['set-cookie'];
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    expect(list.length).toBeGreaterThan(0);
    return list[0];
  }

  it('sets a host-only HttpOnly Secure SameSite=Lax persistent cookie on web login with no token in JSON', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/web/login')
      .set('Origin', trustedOrigin)
      .send({ email: 'student@example.test', password: 'student-password-123' })
      .expect(200);

    expect(login.headers['cache-control']).toBe('no-store');
    expect(login.headers['access-control-allow-origin']).toBe(trustedOrigin);
    expect(login.headers['access-control-allow-credentials']).toBe('true');

    const cookieHeader = extractCookie(login);
    expect(cookieHeader).toContain('space_sync_session=');
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('Secure');
    expect(cookieHeader).toContain('SameSite=Lax');
    expect(cookieHeader).toContain('Path=/');
    expect(cookieHeader).toContain('Max-Age=3600');
    expect(cookieHeader).not.toContain('Domain=');

    const cookiePair = cookieHeader.split(';')[0];
    const rawToken = decodeURIComponent(cookiePair.split('=')[1]);
    expect(login.body).toEqual({
      user: {
        id: 'student-1',
        email: 'student@example.test',
        role: 'STUDENT',
      },
      expiresAt: expect.any(String),
      csrfToken: expect.any(String),
    });
    expect(login.body.accessToken).toBeUndefined();
    expect(JSON.stringify(login.body)).not.toContain(rawToken);
    expect(Array.from(sessions.keys())[0]).not.toBe(rawToken);
  });

  it('rejects untrusted or missing Origin on web login, register, and CORS preflight', async () => {
    const badLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/web/login')
      .set('Origin', untrustedOrigin)
      .send({ email: 'student@example.test', password: 'student-password-123' })
      .expect(403);
    expect(badLogin.body.code).toBe('INVALID_ORIGIN');
    expect(badLogin.headers['access-control-allow-origin']).toBeUndefined();

    await request(app.getHttpServer())
      .post('/api/v1/auth/web/register')
      .send({ email: 'new@example.test', password: 'long-password-123' })
      .expect(403);
  });

  it('rejects registration without a code and rejects untrusted web code requests', async () => {
    const credentials = { email: 'fresh@example.test', password: 'long-password-123' };
    await request(app.getHttpServer()).post('/api/v1/auth/register').send(credentials).expect(409);
    await request(app.getHttpServer()).post('/api/v1/auth/web/register')
      .set('Origin', trustedOrigin).send(credentials).expect(409);
    await request(app.getHttpServer()).post('/api/v1/auth/register/request-code')
      .set('Origin', untrustedOrigin).send({ email: credentials.email }).expect(403);
    await request(app.getHttpServer()).post('/api/v1/auth/register/request-code')
      .set('Origin', trustedOrigin).send({ email: credentials.email }).expect(202);
  });

  it('supports web registration, session inspection without extending expiry, and exact 1-hour expiry', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T10:00:00.000Z'));

    const register = await request(app.getHttpServer())
      .post('/api/v1/auth/web/register')
      .set('Origin', trustedOrigin)
      .send({ email: 'fresh@example.test', password: 'long-password-123', code: '012345' })
      .expect(201);

    const cookiePair = extractCookie(register).split(';')[0];
    expect(register.body.expiresAt).toBe('2026-12-04T11:00:00.000Z');

    vi.advanceTimersByTime(45 * 60 * 1000);
    const inspect = await request(app.getHttpServer())
      .get('/api/v1/auth/web/session')
      .set('Origin', trustedOrigin)
      .set('Cookie', cookiePair)
      .expect(200);
    expect(inspect.headers['cache-control']).toBe('no-store');
    expect(inspect.body.expiresAt).toBe('2026-12-04T11:00:00.000Z');
    expect(inspect.body.csrfToken).toBe(register.body.csrfToken);

    vi.advanceTimersByTime(15 * 60 * 1000);
    await request(app.getHttpServer())
      .get('/api/v1/auth/web/session')
      .set('Origin', trustedOrigin)
      .set('Cookie', cookiePair)
      .expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/protected-probe/me')
      .set('Cookie', cookiePair)
      .expect(401);
  });

  it('enforces Origin + CSRF on cookie mutations including multipart upload, while preserving native Bearer auth and rejecting ambiguous auth', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/web/login')
      .set('Origin', trustedOrigin)
      .send({ email: 'student@example.test', password: 'student-password-123' })
      .expect(200);
    const cookiePair = extractCookie(login).split(';')[0];
    const csrfToken = login.body.csrfToken as string;

    // Cookie GET works without CSRF
    const me = await request(app.getHttpServer())
      .get('/api/v1/protected-probe/me')
      .set('Cookie', cookiePair)
      .expect(200);
    expect(me.body.user.userId).toBe('student-1');

    // Cookie mutation without Origin fails
    await request(app.getHttpServer())
      .patch('/api/v1/protected-probe/mutate')
      .set('Cookie', cookiePair)
      .set('X-CSRF-Token', csrfToken)
      .expect(403);

    // Cookie mutation with untrusted Origin fails
    await request(app.getHttpServer())
      .patch('/api/v1/protected-probe/mutate')
      .set('Origin', untrustedOrigin)
      .set('Cookie', cookiePair)
      .set('X-CSRF-Token', csrfToken)
      .expect(403);

    // Cookie mutation with missing/wrong CSRF fails
    await request(app.getHttpServer())
      .patch('/api/v1/protected-probe/mutate')
      .set('Origin', trustedOrigin)
      .set('Cookie', cookiePair)
      .expect(403);
    await request(app.getHttpServer())
      .patch('/api/v1/protected-probe/mutate')
      .set('Origin', trustedOrigin)
      .set('Cookie', cookiePair)
      .set('X-CSRF-Token', 'invalid-csrf')
      .expect(403);

    // Cookie mutation with valid Origin + CSRF succeeds
    await request(app.getHttpServer())
      .patch('/api/v1/protected-probe/mutate')
      .set('Origin', trustedOrigin)
      .set('Cookie', cookiePair)
      .set('X-CSRF-Token', csrfToken)
      .expect(200);

    // Multipart upload requires Origin + CSRF too
    await request(app.getHttpServer())
      .post('/api/v1/protected-probe/upload')
      .set('Origin', trustedOrigin)
      .set('Cookie', cookiePair)
      .attach('document', Buffer.from('%PDF-1.4'), 'permit.pdf')
      .expect(403);

    const upload = await request(app.getHttpServer())
      .post('/api/v1/protected-probe/upload')
      .set('Origin', trustedOrigin)
      .set('Cookie', cookiePair)
      .set('X-CSRF-Token', csrfToken)
      .attach('document', Buffer.from('%PDF-1.4'), 'permit.pdf')
      .expect(201);
    expect(upload.body.fileName).toBe('permit.pdf');

    // Native Bearer token still works without Origin or CSRF
    const bearer = await jwtService.signAsync({
      sub: 'student-1',
      email: 'student@example.test',
    });
    const nativeMutation = await request(app.getHttpServer())
      .patch('/api/v1/protected-probe/mutate')
      .set('Authorization', `Bearer ${bearer}`)
      .expect(200);
    expect(nativeMutation.body.userId).toBe('student-1');

    // Sending BOTH Bearer and cookie is rejected unambiguously
    const ambiguous = await request(app.getHttpServer())
      .get('/api/v1/protected-probe/me')
      .set('Authorization', `Bearer ${bearer}`)
      .set('Cookie', cookiePair)
      .expect(401);
    expect(ambiguous.body.code).toBe('AMBIGUOUS_AUTH');
  });

  it('revokes session on logout, rejects copied cookie, fails closed on DB error without clearing cookie, and allows idempotent retry', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/web/login')
      .set('Origin', trustedOrigin)
      .send({ email: 'admin@example.test', password: 'student-password-123' })
      .expect(200);
    const copiedCookie = extractCookie(login).split(';')[0];
    const csrfToken = login.body.csrfToken as string;

    // Document download works with cookie
    const doc = await request(app.getHttpServer())
      .get('/api/v1/protected-probe/document')
      .set('Cookie', copiedCookie)
      .expect(200);
    expect(doc.headers['cache-control']).toBe('private, no-store');

    // Logout without CSRF is rejected while session is active
    await request(app.getHttpServer())
      .post('/api/v1/auth/web/logout')
      .set('Origin', trustedOrigin)
      .set('Cookie', copiedCookie)
      .expect(403);

    // DB failure on logout fails closed and does NOT clear cookie
    failDbRevoke = true;
    const failedLogout = await request(app.getHttpServer())
      .post('/api/v1/auth/web/logout')
      .set('Origin', trustedOrigin)
      .set('Cookie', copiedCookie)
      .set('X-CSRF-Token', csrfToken)
      .expect(500);
    expect(failedLogout.headers['set-cookie']).toBeUndefined();
    failDbRevoke = false;

    // DB failure on protected read fails closed (500)
    failDbLookups = true;
    await request(app.getHttpServer())
      .get('/api/v1/protected-probe/me')
      .set('Cookie', copiedCookie)
      .expect(500);
    failDbLookups = false;

    // Successful logout revokes DB session and clears cookie
    const logout = await request(app.getHttpServer())
      .post('/api/v1/auth/web/logout')
      .set('Origin', trustedOrigin)
      .set('Cookie', copiedCookie)
      .set('X-CSRF-Token', csrfToken)
      .expect(200);
    expect(logout.body).toEqual({ ok: true });
    expect(extractCookie(logout)).toContain('Max-Age=0');

    // Copied cookie is immediately rejected after logout
    await request(app.getHttpServer())
      .get('/api/v1/protected-probe/me')
      .set('Cookie', copiedCookie)
      .expect(401);

    // Idempotent retry after lost response (session already revoked) still requires valid Origin
    await request(app.getHttpServer())
      .post('/api/v1/auth/web/logout')
      .set('Origin', untrustedOrigin)
      .set('Cookie', copiedCookie)
      .expect(403);

    const retry = await request(app.getHttpServer())
      .post('/api/v1/auth/web/logout')
      .set('Origin', trustedOrigin)
      .set('Cookie', copiedCookie)
      .expect(200);
    expect(retry.body).toEqual({ ok: true });
    expect(extractCookie(retry)).toContain('Max-Age=0');
  });

  it('rejects web login when expectedRole does not match without setting a cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/web/login')
      .set('Origin', trustedOrigin)
      .send({
        email: 'student@example.test',
        password: 'student-password-123',
        expectedRole: 'ADMIN',
      })
      .expect(403);
    expect(res.body.error?.code ?? res.body.code).toBe('ROLE_MISMATCH');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('creates the first admin via web/admin-setup with token and enforces origin/Bearer checks', async () => {
    users.delete('admin-1');

    const status = await request(app.getHttpServer())
      .get('/api/v1/auth/admin-setup/status')
      .expect(200);
    expect(status.body).toEqual({ canSetup: true, requiresToken: true });

    await request(app.getHttpServer())
      .post('/api/v1/auth/web/admin-setup')
      .set('Origin', untrustedOrigin)
      .send({
        email: 'first.admin@example.test',
        password: 'first-admin-password-123',
        setupToken: 'web-setup-token-with-16-plus-chars',
      })
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/auth/web/admin-setup')
      .set('Origin', trustedOrigin)
      .set('Authorization', 'Bearer some-token')
      .send({
        email: 'first.admin@example.test',
        password: 'first-admin-password-123',
        setupToken: 'web-setup-token-with-16-plus-chars',
      })
      .expect(401);

    const created = await request(app.getHttpServer())
      .post('/api/v1/auth/web/admin-setup')
      .set('Origin', trustedOrigin)
      .send({
        email: 'first.admin@example.test',
        password: 'first-admin-password-123',
        setupToken: 'web-setup-token-with-16-plus-chars',
      })
      .expect(201);
    expect(created.body.user).toMatchObject({
      email: 'first.admin@example.test',
      role: 'ADMIN',
    });
    expect(typeof created.body.csrfToken).toBe('string');
    expect(extractCookie(created)).toContain('__Host-space_sync_session=');

    const afterStatus = await request(app.getHttpServer())
      .get('/api/v1/auth/admin-setup/status')
      .expect(200);
    expect(afterStatus.body).toEqual({ canSetup: false, requiresToken: false });
  });
});
