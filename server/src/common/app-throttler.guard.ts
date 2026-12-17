import { type ExecutionContext, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import type { Request } from 'express';

const BEARER_RE = /^Bearer\s+(\S+)$/i;

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  private readonly jwtVerifier?: JwtService;
  private readonly failOpenReads: boolean;

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    @Optional() config?: ConfigService,
  ) {
    super(options, storageService, reflector);
    const secret = config?.get<string>('JWT_SECRET') ?? process.env.JWT_SECRET;
    this.jwtVerifier = secret ? new JwtService({ secret }) : undefined;
    this.failOpenReads = Boolean(
      config?.get<boolean>('THROTTLER_FAIL_OPEN_READS') ??
        process.env.THROTTLER_FAIL_OPEN_READS === 'true',
    );
  }

  protected override async getTracker(
    req: Record<string, unknown>,
  ): Promise<string> {
    const request = req as unknown as Request & {
      user?: { userId?: string };
    };
    const ip = request.ip ?? 'unknown';

    if (request.user?.userId) {
      return `user:${request.user.userId}`;
    }

    const authHeader = request.headers?.authorization;
    const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    const match = typeof raw === 'string' ? BEARER_RE.exec(raw.trim()) : null;
    if (match && this.jwtVerifier) {
      try {
        const payload = this.jwtVerifier.verify<{ sub?: string }>(match[1], {
          algorithms: ['HS256'],
        });
        if (typeof payload.sub === 'string' && payload.sub.length > 0) {
          return `user:${payload.sub}`;
        }
      } catch {
        /* Invalid/expired token falls back to IP tracking; auth guard still rejects it. */
      }
    }

    return `ip:${ip}`;
  }

  protected override generateKey(
    context: ExecutionContext,
    suffix: string,
    name: string,
  ): string {
    const request = context.switchToHttp().getRequest<Request>();
    const effectiveSuffix =
      name === 'ip-burst' ? `ip:${request?.ip ?? 'unknown'}` : suffix;
    const base = super.generateKey(context, effectiveSuffix, name);
    if (this.failOpenReads && request?.method?.toUpperCase() === 'GET') {
      return `read:${base}`;
    }
    return base;
  }
}
