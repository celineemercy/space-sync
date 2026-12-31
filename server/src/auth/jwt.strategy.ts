import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { UserRole } from '../generated/prisma/client.js';
import type { AuthUser } from './auth-user.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CacheService } from '../redis/cache.service.js';
import { TokenRevocationService } from './token-revocation.service.js';

const AUTH_USER_CACHE_TTL_SECONDS = 60;

export function authUserCacheKey(userId: string): string {
  return `auth:user:${userId}`;
}

type CachedAuthUser = {
  id: string;
  email: string;
  role: UserRole;
  passwordChangedAt: string | null;
  sessionVersion: number;
  deletedAt: string | null;
};

type JwtPayload = {
  sub: string;
  email: string;
  iat?: number;
  exp: number;
  jti?: string;
  sessionVersion?: number;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
    @Optional() private readonly revocation?: TokenRevocationService,
    @Optional() private readonly cache?: CacheService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      algorithms: ['HS256'],
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser | null> {
    if (payload.jti && (await this.revocation?.isRevoked(payload.jti))) {
      return null;
    }
    const cacheKey = authUserCacheKey(payload.sub);
    let cached = await this.cache?.getDirect<CachedAuthUser>(cacheKey);
    if (!cached) {
      const dbUser = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: {
          id: true,
          email: true,
          role: true,
          passwordChangedAt: true,
          sessionVersion: true,
          deletedAt: true,
        },
      });
      if (!dbUser || dbUser.deletedAt) return null;
      cached = {
        id: dbUser.id,
        email: dbUser.email,
        role: dbUser.role,
        passwordChangedAt: dbUser.passwordChangedAt
          ? dbUser.passwordChangedAt.toISOString()
          : null,
        sessionVersion: dbUser.sessionVersion,
        deletedAt: null,
      };
      await this.cache?.setDirect(
        cacheKey,
        cached,
        AUTH_USER_CACHE_TTL_SECONDS,
      );
    }
    if (cached.deletedAt) return null;
    if (payload.sessionVersion !== undefined) {
      if (payload.sessionVersion !== cached.sessionVersion) return null;
    } else if (cached.sessionVersion !== 0) {
      return null;
    } else if (cached.passwordChangedAt) {
      const changedAtSec = Math.floor(
        new Date(cached.passwordChangedAt).getTime() / 1000,
      );
      if (typeof payload.iat !== 'number' || payload.iat < changedAtSec) {
        return null;
      }
    }
    return {
      userId: cached.id,
      email: cached.email,
      role: cached.role,
      expiresAt: payload.exp,
      jti: payload.jti,
      authType: 'bearer',
    };
  }
}
