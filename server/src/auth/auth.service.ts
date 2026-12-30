import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import { ADMIN_USER_LOCK_KEY } from '../common/admin-lock.js';
import { ApiException } from '../common/api-exception.js';
import { parseAllowedEmailDomains } from '../config/environment.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from './auth-user.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { SetupAdminDto } from './dto/setup-admin.dto.js';
import { TokenRevocationService } from './token-revocation.service.js';
import { StudentRegistrationService } from './student-registration.service.js';
import {
  lockSessionAccount,
  sessionInvalid,
  type SessionAccount,
} from './session-account.js';

const ARGON2_OPTIONS = {
  algorithm: 2, // Algorithm.Argon2id (numeric literal for isolatedModules compatibility)
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

let dummyHashPromise: Promise<string> | null = null;
function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = hash(randomUUID(), ARGON2_OPTIONS);
  }
  return dummyHashPromise;
}

function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

function tokensMatch(expected: string, provided?: string): boolean {
  if (!provided) return false;
  const expectedDigest = createHash('sha256').update(expected).digest();
  const providedDigest = createHash('sha256').update(provided).digest();
  return timingSafeEqual(expectedDigest, providedDigest);
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Optional() private readonly revocation?: TokenRevocationService,
    @Optional() private readonly config?: ConfigService,
    @Optional()
    private readonly studentRegistration?: StudentRegistrationService,
  ) {}

  async verifyCredentials(input: LoginDto, clientIp?: string) {
    const email = input.email.trim().toLowerCase();
    if (
      this.revocation &&
      (await this.revocation.isLoginLocked(email, clientIp))
    ) {
      throw new ApiException(
        429,
        'TOO_MANY_LOGIN_ATTEMPTS',
        'Too many failed sign-in attempts. Please try again later.',
      );
    }

    const user = await this.prisma.user.findUnique({ where: { email } });
    const targetHash = user?.passwordHash ?? (await getDummyPasswordHash());
    const valid = await verify(targetHash, input.password).catch(() => false);

    if (!user || !valid) {
      await this.revocation?.recordLoginFailure(email, clientIp);
      throw new ApiException(
        401,
        'INVALID_CREDENTIALS',
        'The email or password is incorrect.',
      );
    }

    await this.revocation?.clearLoginFailures(email, clientIp);

    if (input.expectedRole && user.role !== input.expectedRole) {
      throw new ApiException(
        403,
        'ROLE_MISMATCH',
        input.expectedRole === 'ADMIN'
          ? 'This account does not have administrator access. Sign in as a student instead.'
          : 'This is an administrator account. Switch to Admin sign in.',
      );
    }

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      sessionVersion: user.sessionVersion,
    };
  }

  async requestStudentCode(emailInput: string) {
    const email = emailInput.trim().toLowerCase();
    this.assertAllowedEmailDomain(email);
    return this.registration().requestCode(email);
  }

  private registration() {
    if (!this.studentRegistration) {
      throw new ApiException(
        503,
        'REGISTRATION_UNAVAILABLE',
        'Student registration is temporarily unavailable.',
      );
    }
    return this.studentRegistration;
  }

  async createStudent(input: RegisterDto) {
    if (!input.code) {
      throw new ApiException(
        409,
        'EMAIL_VERIFICATION_REQUIRED',
        'Update the app to verify your email and register.',
      );
    }
    const email = input.email.trim().toLowerCase();
    this.assertAllowedEmailDomain(email);
    return this.registration().createAccount(email, input.code, () =>
      hash(input.password, ARGON2_OPTIONS),
    );
  }

  async login(input: LoginDto, clientIp?: string) {
    return this.sessionFor(await this.verifyCredentials(input, clientIp));
  }

  async register(input: RegisterDto) {
    return this.sessionFor(await this.createStudent(input));
  }

  private assertAllowedEmailDomain(email: string) {
    const raw =
      this.config?.get<string>('ALLOWED_EMAIL_DOMAINS') ??
      process.env.ALLOWED_EMAIL_DOMAINS;
    const allowed = parseAllowedEmailDomains(raw);
    if (!allowed.length) return;
    const domain = email.split('@')[1]?.toLowerCase() ?? '';
    if (!allowed.includes(domain)) {
      throw new ApiException(
        400,
        'EMAIL_DOMAIN_NOT_ALLOWED',
        'Use an approved campus email domain to register.',
      );
    }
  }

  private refreshTokenTtlMs(): number {
    const raw =
      this.config?.get<number>('REFRESH_TOKEN_TTL_DAYS') ??
      Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? 14);
    const days = Number.isFinite(raw) && raw >= 1 && raw <= 90 ? raw : 14;
    return days * 24 * 60 * 60 * 1000;
  }

  private getAdminSetupConfig() {
    const nodeEnv =
      this.config?.get<string>('NODE_ENV') ??
      process.env.NODE_ENV ??
      'development';
    const rawToken =
      this.config?.get<string>('ADMIN_SETUP_TOKEN') ??
      process.env.ADMIN_SETUP_TOKEN;
    const token = rawToken?.trim() || undefined;
    return { isProduction: nodeEnv === 'production', token };
  }

  async getAdminSetupStatus() {
    const { isProduction, token } = this.getAdminSetupConfig();
    if (isProduction && !token) {
      return { canSetup: false, requiresToken: false };
    }
    const adminCount = await this.prisma.user.count({
      where: { role: 'ADMIN' },
    });
    if (adminCount > 0) {
      return { canSetup: false, requiresToken: false };
    }
    return { canSetup: true, requiresToken: Boolean(token) };
  }

  async createFirstAdmin(input: SetupAdminDto, clientIp?: string) {
    const { isProduction, token } = this.getAdminSetupConfig();
    if (isProduction && !token) {
      throw new ApiException(
        403,
        'ADMIN_SETUP_DISABLED',
        'In-app administrator setup is disabled in production. Provision an admin using the server CLI or configure ADMIN_SETUP_TOKEN.',
      );
    }
    const ipScope = clientIp?.trim() || 'unknown';
    if (
      this.revocation &&
      ((await this.revocation.isActionLocked('admin-setup-ip', ipScope, 10)) ||
        (await this.revocation.isActionLocked('admin-setup', 'global', 20)))
    ) {
      throw new ApiException(
        429,
        'TOO_MANY_SETUP_ATTEMPTS',
        'Too many failed setup attempts. Please try again later.',
      );
    }
    if (token && !tokensMatch(token, input.setupToken)) {
      await Promise.all([
        this.revocation?.recordActionFailure('admin-setup-ip', ipScope),
        this.revocation?.recordActionFailure('admin-setup', 'global'),
      ]);
      throw new ApiException(
        403,
        'INVALID_SETUP_TOKEN',
        'The administrator setup token is invalid.',
      );
    }
    await Promise.all([
      this.revocation?.clearActionFailures('admin-setup-ip', ipScope),
      this.revocation?.clearActionFailures('admin-setup', 'global'),
    ]);

    const email = input.email.trim().toLowerCase();
    this.assertAllowedEmailDomain(email);
    const passwordHash = await hash(input.password, ARGON2_OPTIONS);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(${ADMIN_USER_LOCK_KEY})`;
        const adminCount = await tx.user.count({ where: { role: 'ADMIN' } });
        if (adminCount > 0) {
          throw new ApiException(
            409,
            'ADMIN_ALREADY_EXISTS',
            'An administrator account has already been configured. Please sign in.',
          );
        }
        return tx.user.create({
          data: { email, passwordHash, role: 'ADMIN' },
          select: { id: true, email: true, role: true, sessionVersion: true },
        });
      });

      this.logger.log(
        JSON.stringify({
          event: 'first_admin_created',
          userId: created.id,
        }),
      );

      return created;
    } catch (error) {
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ApiException(
          409,
          'EMAIL_IN_USE',
          'An account with this email already exists.',
        );
      }
      throw error;
    }
  }

  async setupAdmin(input: SetupAdminDto, clientIp?: string) {
    return this.sessionFor(await this.createFirstAdmin(input, clientIp));
  }

  async refreshSession(rawToken: string) {
    const tokenHash = hashRefreshToken(rawToken);
    const nextRawToken = randomBytes(32).toString('base64url');
    const user = await this.prisma.$transaction(async (tx) => {
      const initial = await tx.refreshToken.findUnique({
        where: { tokenHash },
        select: { userId: true },
      });
      if (!initial) return null;
      const account = await lockSessionAccount(tx, initial.userId);
      if (!account) return null;
      const existing = await tx.refreshToken.findUnique({
        where: { tokenHash },
      });
      const now = new Date();
      if (!existing) return null;
      if (existing.revokedAt !== null) {
        await tx.refreshToken.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        this.logger.warn(
          JSON.stringify({
            event: 'refresh_token_reuse_detected',
            userId: existing.userId,
            familyId: existing.familyId,
          }),
        );
        return null;
      }
      if (existing.expiresAt <= now) return null;

      await tx.refreshToken.update({
        where: { id: existing.id },
        data: { revokedAt: now },
      });
      await tx.refreshToken.create({
        data: {
          tokenHash: hashRefreshToken(nextRawToken),
          familyId: existing.familyId,
          userId: account.id,
          expiresAt: new Date(now.getTime() + this.refreshTokenTtlMs()),
        },
      });
      return account;
    });
    if (!user) throw sessionInvalid();
    return this.nativeResponse(user, nextRawToken);
  }

  async logout(user: AuthUser) {
    if (user.authType === 'web') {
      throw new ApiException(
        401,
        'AMBIGUOUS_AUTH',
        'Use /auth/web/logout to end a web session.',
      );
    }
    if (user.jti) {
      await this.revocation?.revoke(user.jti, user.expiresAt);
    }
    if (this.prisma.refreshToken) {
      await this.prisma.$transaction(async (tx) => {
        await lockSessionAccount(tx, user.userId);
        await tx.refreshToken.updateMany({
          where: { userId: user.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      });
    }
    return { loggedOut: true };
  }

  async changePassword(user: AuthUser, input: ChangePasswordDto) {
    if (
      this.revocation &&
      (await this.revocation.isActionLocked('password-change', user.userId, 10))
    ) {
      throw new ApiException(
        429,
        'TOO_MANY_ATTEMPTS',
        'Too many failed password attempts. Please try again later.',
      );
    }
    const minLen = user.role === 'ADMIN' ? 12 : 10;
    if (input.newPassword.length < minLen) {
      throw new ApiException(
        400,
        'PASSWORD_TOO_SHORT',
        `New password must be at least ${minLen} characters.`,
      );
    }
    if (input.newPassword === input.currentPassword) {
      throw new ApiException(
        400,
        'SAME_PASSWORD',
        'New password must be different from your current password.',
      );
    }
    const existing = await this.prisma.user.findUnique({
      where: { id: user.userId },
      select: {
        id: true,
        email: true,
        role: true,
        passwordHash: true,
        sessionVersion: true,
      },
    });
    if (!existing) {
      throw new ApiException(404, 'USER_NOT_FOUND', 'Account not found.');
    }
    const valid = await verify(
      existing.passwordHash,
      input.currentPassword,
    ).catch(() => false);
    if (!valid) {
      await this.revocation?.recordActionFailure(
        'password-change',
        user.userId,
      );
      this.logger.warn(
        JSON.stringify({
          event: 'password_change_failed',
          userId: user.userId,
        }),
      );
      throw new ApiException(
        401,
        'INVALID_CREDENTIALS',
        'Current password is incorrect.',
      );
    }
    await this.revocation?.clearActionFailures('password-change', user.userId);
    const nextHash = await hash(input.newPassword, ARGON2_OPTIONS);
    const changedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.user.updateMany({
        where: { id: user.userId, sessionVersion: existing.sessionVersion },
        data: {
          passwordHash: nextHash,
          passwordChangedAt: changedAt,
          sessionVersion: { increment: 1 },
        },
      });
      if (!changed.count) throw sessionInvalid();
      await tx.webSession.deleteMany({
        where: {
          userId: user.userId,
          ...(user.sessionId ? { id: { not: user.sessionId } } : {}),
        },
      });
      if (tx.refreshToken) {
        await tx.refreshToken.updateMany({
          where: { userId: user.userId, revokedAt: null },
          data: { revokedAt: changedAt },
        });
      }
    });

    if (user.authType !== 'web' && user.jti) {
      await this.revocation?.revoke(user.jti, user.expiresAt);
    }

    const rotatedSession =
      user.authType !== 'web' && typeof this.jwt?.signAsync === 'function'
        ? await this.sessionFor({
            id: existing.id,
            email: existing.email,
            role: existing.role,
            sessionVersion: existing.sessionVersion + 1,
          })
        : null;

    this.logger.log(
      JSON.stringify({
        event: 'password_changed',
        userId: user.userId,
      }),
    );

    return {
      updated: true,
      ...(rotatedSession
        ? {
            accessToken: rotatedSession.accessToken,
            ...(rotatedSession.refreshToken
              ? { refreshToken: rotatedSession.refreshToken }
              : {}),
          }
        : {}),
    };
  }

  private async sessionFor(user: SessionAccount) {
    const raw = randomBytes(32).toString('base64url');
    const account = await this.prisma.$transaction(async (tx) => {
      const current = await lockSessionAccount(tx, user.id);
      if (
        !current ||
        current.sessionVersion !== user.sessionVersion ||
        current.role !== user.role
      ) {
        throw sessionInvalid();
      }
      await tx.refreshToken.create({
        data: {
          tokenHash: hashRefreshToken(raw),
          familyId: randomUUID(),
          userId: current.id,
          expiresAt: new Date(Date.now() + this.refreshTokenTtlMs()),
        },
      });
      return current;
    });
    return this.nativeResponse(account, raw);
  }

  private async nativeResponse(user: SessionAccount, refreshToken: string) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      jti: randomUUID(),
      sessionVersion: user.sessionVersion,
    });
    return {
      accessToken,
      refreshToken,
      user: { id: user.id, email: user.email, role: user.role },
    };
  }
}
