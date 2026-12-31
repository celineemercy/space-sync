import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hash } from '@node-rs/argon2';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AuthService } from '../src/auth/auth.service.js';
import { JwtStrategy } from '../src/auth/jwt.strategy.js';
import { StudentRegistrationService } from '../src/auth/student-registration.service.js';
import { WebSessionService } from '../src/auth/web-session.service.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const { sendMail } = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail, close: vi.fn() }) },
}));

describe('Authentication concurrency and registration with PostgreSQL', () => {
  const secret = 'test-jwt-secret-for-auth-security-e2e';
  const config = new ConfigService({
    DATABASE_URL: process.env.DATABASE_URL,
    JWT_SECRET: secret,
    ALLOWED_EMAIL_DOMAINS: 'campus.example.test',
    REGISTRATION_SMTP_URL: 'smtps://smtp.example.test',
    REGISTRATION_EMAIL_FROM: 'registration@example.test',
    REGISTRATION_CODE_SECRET: 'test-registration-code-secret-32-characters',
  });
  const jwt = new JwtService({ secret, signOptions: { expiresIn: 900 } });
  const prisma = new PrismaService(config);
  const registration = new StudentRegistrationService(prisma, config);
  const auth = new AuthService(prisma, jwt, undefined, config, registration);
  const strategy = new JwtStrategy(config, prisma);
  const web = new WebSessionService(prisma, config);
  const emails: string[] = [];
  const password = 'Testpassword-one-123';
  const newPassword = 'Testpassword-two-456';

  function newEmail() {
    const email = `auth-e2e-${randomUUID()}@campus.example.test`;
    emails.push(email);
    return email;
  }

  function deliveredCode() {
    const code = /\b\d{6}\b/.exec(sendMail.mock.lastCall?.[0].text ?? '')?.[0];
    if (!code) throw new Error('Expected a verification code in the message.');
    return code;
  }

  async function existingStudent() {
    const email = newEmail();
    const user = await prisma.user.create({
      data: { email, passwordHash: await hash(password) },
    });
    const session = await auth.login({ email, password });
    return { user, session };
  }

  beforeAll(async () => {
    await prisma.$connect();
  });
  beforeEach(() => {
    sendMail.mockReset().mockResolvedValue({});
  });
  afterAll(async () => {
    try {
      await prisma.studentRegistrationCode.deleteMany({
        where: { email: { in: emails } },
      });
      await prisma.user.deleteMany({ where: { email: { in: emails } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('commits family revocation after two overlapping refreshes', async () => {
    const { user, session } = await existingStudent();
    const results = await Promise.allSettled([
      auth.refreshSession(session.refreshToken),
      auth.refreshSession(session.refreshToken),
    ]);
    const [winner] = results.filter((result) => result.status === 'fulfilled');
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(
      results.find((result) => result.status === 'rejected'),
    ).toMatchObject({ reason: { status: 401 } });
    expect(
      await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(0);
    await expect(
      auth.refreshSession(winner.value.refreshToken),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('invalidates old JWTs in the same second and leaves a newly rotated session active', async () => {
    const { user, session } = await existingStudent();
    const claims = await jwt.verifyAsync<
      Parameters<JwtStrategy['validate']>[0]
    >(session.accessToken);
    const actor = await strategy.validate(claims);
    if (!actor)
      throw new Error('Expected a valid session before password change.');
    const next = await auth.changePassword(actor, {
      currentPassword: password,
      newPassword,
    });
    const { passwordChangedAt } = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    const sameSecond = Math.floor(+passwordChangedAt! / 1000);
    await expect(
      strategy.validate({ ...claims, iat: sameSecond }),
    ).resolves.toBeNull();
    await expect(
      strategy.validate({
        ...claims,
        iat: sameSecond,
        sessionVersion: undefined,
      }),
    ).resolves.toBeNull();
    await expect(
      strategy.validate(jwt.verify(next.accessToken!)),
    ).resolves.toMatchObject({ userId: user.id });
  });

  it('cannot leave a usable refresh token from before a concurrent password change', async () => {
    const { user, session } = await existingStudent();
    const browser = await web.create(user);
    const otherBrowser = await web.create(user);
    const [refresh] = await Promise.allSettled([
      auth.refreshSession(session.refreshToken),
      auth.changePassword(
        {
          userId: user.id,
          email: user.email,
          role: 'STUDENT',
          authType: 'web',
          sessionId: browser.id,
        },
        { currentPassword: password, newPassword },
      ),
    ]).then((results) => {
      expect(results[1].status).toBe('fulfilled');
      return results;
    });
    if (refresh.status === 'fulfilled') {
      await expect(
        auth.refreshSession(refresh.value.refreshToken),
      ).rejects.toMatchObject({ status: 401 });
      await expect(
        strategy.validate(jwt.verify(refresh.value.accessToken)),
      ).resolves.toBeNull();
    }
    expect(
      await prisma.refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(0);
    await expect(web.resolve(browser.rawToken)).resolves.toMatchObject({
      id: browser.id,
    });
    await expect(web.resolve(otherBrowser.rawToken)).resolves.toBeNull();
  });

  it('exhausts guesses, enforces resend cooldown, and consumes a code at most once', async () => {
    const email = newEmail();
    await expect(auth.requestStudentCode(email)).resolves.toEqual({
      accepted: true,
      resendAfterSeconds: 60,
    });
    const first = deliveredCode();
    await auth.requestStudentCode(email);
    expect(sendMail).toHaveBeenCalledTimes(1);
    const row = await prisma.studentRegistrationCode.findUniqueOrThrow({
      where: { email },
    });
    expect(row.digest).not.toBe(first);
    expect(row.expiresAt.getTime() - row.sentAt.getTime()).toBe(600_000);
    for (let attempt = 0; attempt < 5; attempt++) {
      await expect(
        auth.register({
          email,
          password,
          code: first === '000000' ? '000001' : '000000',
        }),
      ).rejects.toMatchObject({
        response: { code: 'INVALID_REGISTRATION_CODE' },
      });
    }
    await expect(
      auth.register({ email, password, code: first }),
    ).rejects.toMatchObject({ status: 400 });
    await prisma.studentRegistrationCode.update({
      where: { email },
      data: { sentAt: new Date(Date.now() - 61_000) },
    });
    await auth.requestStudentCode(email);
    const code = deliveredCode();
    expect(code).not.toBe(first);
    await expect(
      auth.register({ email, password, code: first }),
    ).rejects.toMatchObject({ status: 400 });
    const results = await Promise.allSettled([
      auth.register({ email, password, code }),
      auth.register({ email, password, code }),
    ]);
    expect(
      results.filter((result) => result.status === 'fulfilled'),
    ).toHaveLength(1);
    expect(await prisma.user.count({ where: { email, role: 'STUDENT' } })).toBe(
      1,
    );
    await expect(auth.login({ email, password })).resolves.toMatchObject({
      user: { email },
    });
  });

  it('rejects expired, missing and already-used addresses without overwriting credentials', async () => {
    const email = newEmail();
    await expect(auth.register({ email, password })).rejects.toMatchObject({
      response: { code: 'EMAIL_VERIFICATION_REQUIRED' },
    });
    await auth.requestStudentCode(email);
    const code = deliveredCode();
    await prisma.studentRegistrationCode.update({
      where: { email },
      data: { expiresAt: new Date(0) },
    });
    await expect(
      auth.register({ email, password, code }),
    ).rejects.toMatchObject({ status: 400 });
    const { user } = await existingStudent();
    const sendsBeforeExisting = sendMail.mock.calls.length;
    await expect(auth.requestStudentCode(user.email)).resolves.toMatchObject({
      accepted: true,
    });
    expect(sendMail).toHaveBeenCalledTimes(sendsBeforeExisting);
    await expect(
      auth.register({
        email: user.email,
        password: newPassword,
        code: deliveredCode(),
      }),
    ).rejects.toMatchObject({
      response: { code: 'INVALID_REGISTRATION_CODE' },
    });
    await expect(
      auth.login({ email: user.email, password }),
    ).resolves.toMatchObject({ user: { id: user.id } });
  });

  it('returns the generic response on delivery failure and refuses registration when unconfigured', async () => {
    const email = newEmail();
    sendMail.mockRejectedValueOnce(new Error('SMTP offline'));
    await expect(auth.requestStudentCode(email)).resolves.toEqual({
      accepted: true,
      resendAfterSeconds: 60,
    });
    const disabled = new StudentRegistrationService(
      prisma,
      new ConfigService({}),
    );
    await expect(disabled.requestCode(email)).rejects.toMatchObject({
      response: { code: 'REGISTRATION_UNAVAILABLE' },
    });
    await expect(prisma.user.count({ where: { email } })).resolves.toBe(0);
  });

  it('limits sends across IPs using the normalized email window', async () => {
    const email = newEmail();
    await auth.requestStudentCode(email);
    const sentAt = new Date(Date.now() - 61_000);
    await prisma.studentRegistrationCode.update({
      where: { email },
      data: { sentAt, sentCount: 5 },
    });
    await auth.requestStudentCode(email.toUpperCase());
    expect(sendMail).toHaveBeenCalledTimes(1);
    await prisma.studentRegistrationCode.update({
      where: { email },
      data: { windowStartedAt: new Date(Date.now() - 3_601_000) },
    });
    await auth.requestStudentCode(email);
    expect(sendMail).toHaveBeenCalledTimes(2);
    await expect(
      prisma.studentRegistrationCode.findUnique({ where: { email } }),
    ).resolves.toMatchObject({ sentCount: 1 });
  });
});
