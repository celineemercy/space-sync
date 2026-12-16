import { Injectable, Optional } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import { randomUUID } from 'node:crypto';
import { ApiException } from '../common/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AuthUser } from './auth-user.js';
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
