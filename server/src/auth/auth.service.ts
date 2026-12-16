import { Injectable, Logger, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import { randomUUID } from 'node:crypto';
import { ApiException } from '../common/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from './auth-user.js';
import type { ChangePasswordDto } from './dto/change-password.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import { TokenRevocationService } from './token-revocation.service.js';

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

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    @Optional() private readonly revocation?: TokenRevocationService,
  ) {}

  async verifyCredentials(input: LoginDto, clientIp?: string) {
    const email = input.email.trim().toLowerCase();
    if (this.revocation && (await this.revocation.isLoginLocked(email, clientIp))) {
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
    return { id: user.id, email: user.email, role: user.role };
  }

  async createStudent(input: RegisterDto) {
    const email = input.email.trim().toLowerCase();
    const passwordHash = await hash(input.password, ARGON2_OPTIONS);
    try {
      const user = await this.prisma.user.create({
        data: { email, passwordHash, role: 'STUDENT' },
      });
      return { id: user.id, email: user.email, role: user.role };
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

  async login(input: LoginDto, clientIp?: string) {
    return this.sessionFor(await this.verifyCredentials(input, clientIp));
  }

  async register(input: RegisterDto) {
    return this.sessionFor(await this.createStudent(input));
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
    return { loggedOut: true };
  }

  async changePassword(user: AuthUser, input: ChangePasswordDto) {
    const minLen = user.role === 'ADMIN' ? 12 : 8;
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
      select: { id: true, email: true, role: true, passwordHash: true },
    });
    if (!existing) {
      throw new ApiException(404, 'USER_NOT_FOUND', 'Account not found.');
    }
    const valid = await verify(
      existing.passwordHash,
      input.currentPassword,
    ).catch(() => false);
    if (!valid) {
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
    const nextHash = await hash(input.newPassword, ARGON2_OPTIONS);
    const changedAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.userId },
        data: { passwordHash: nextHash, passwordChangedAt: changedAt },
      });
      await tx.webSession.deleteMany({
        where: {
          userId: user.userId,
          ...(user.sessionId ? { id: { not: user.sessionId } } : {}),
        },
      });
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
      ...(rotatedSession ? { accessToken: rotatedSession.accessToken } : {}),
    };
  }

  private async sessionFor(user: {
    id: string;
    email: string;
    role: 'STUDENT' | 'ADMIN';
  }) {
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
      jti: randomUUID(),
    });
    return {
      accessToken,
      user: { id: user.id, email: user.email, role: user.role },
    };
  }
}
