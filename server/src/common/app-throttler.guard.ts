import {
  type ExecutionContext,
  Injectable,
  Optional,
  SetMetadata,
} from '@nestjs/common';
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
import { extractWebSessionToken } from '../auth/web-auth.utils.js';
import { WebSessionService } from '../auth/web-session.service.js';

const BEARER_RE = /^Bearer\s+(\S+)$/i;
export const IP_THROTTLE_ONLY_KEY = 'ip_throttle_only';
export const IpThrottleOnly = () => SetMetadata(IP_THROTTLE_ONLY_KEY, true);

@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  private readonly jwtVerifier?: JwtService;
  private readonly failOpenReads: boolean;

  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    @Optional() config?: ConfigService,
    @Optional() private readonly webSessions?: WebSessionService,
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

    if (this.webSessions) {
      const webToken = extractWebSessionToken(
        request,
        this.webSessions.cookieSecure,
      );
      if (webToken) {
        const userId = this.webSessions.lookupThrottleUserId(webToken);
        if (userId) {
          return `user:${userId}`;
        }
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
    const ipOnly = this.reflector.getAllAndOverride<boolean>(
      IP_THROTTLE_ONLY_KEY,
      [context.getHandler(), context.getClass()],
    );
    const effectiveSuffix =
      name === 'ip-burst' || ipOnly ? `ip:${request?.ip ?? 'unknown'}` : suffix;
    const base = super.generateKey(context, effectiveSuffix, name);
    if (this.failOpenReads && request?.method?.toUpperCase() === 'GET') {
      return `read:${base}`;
    }
    return base;
  }
}
