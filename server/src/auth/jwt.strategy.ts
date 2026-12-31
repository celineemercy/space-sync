import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { AuthUser } from './auth-user.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { TokenRevocationService } from './token-revocation.service.js';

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
    const user = await this.prisma.user.findUnique({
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
    if (!user || user.deletedAt) return null;
    if (payload.sessionVersion !== undefined) {
      if (payload.sessionVersion !== user.sessionVersion) return null;
    } else if (user.sessionVersion !== 0) {
      return null;
    } else if (user.passwordChangedAt) {
      const changedAtSec = Math.floor(user.passwordChangedAt.getTime() / 1000);
      if (typeof payload.iat !== 'number' || payload.iat < changedAtSec) {
        return null;
      }
    }
    return {
      userId: user.id,
      email: user.email,
      role: user.role,
      expiresAt: payload.exp,
      jti: payload.jti,
      authType: 'bearer',
    };
  }
}
