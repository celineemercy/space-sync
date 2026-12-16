import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from './auth-user.js';
import {
  CSRF_HEADER_NAME,
  extractWebSessionToken,
  hasBearerAuthorization,
  isStateChangingMethod,
  isTrustedOrigin,
} from './web-auth.utils.js';
import { WebSessionService } from './web-session.service.js';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly webSessions: WebSessionService) {
    super();
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    const hasBearer = hasBearerAuthorization(request);
    const webToken = extractWebSessionToken(
      request,
      this.webSessions.cookieSecure,
    );

    if (hasBearer && webToken) {
      throw new ApiException(
        401,
        'AMBIGUOUS_AUTH',
        'Provide either a Bearer token or a web session cookie, not both.',
      );
    }

    if (hasBearer) {
      return Boolean(await super.canActivate(context));
    }

    if (webToken) {
      const mutating = isStateChangingMethod(request.method);
      if (
        mutating &&
        !isTrustedOrigin(request, this.webSessions.allowedOrigins)
      ) {
        throw new ApiException(
          403,
          'INVALID_ORIGIN',
          'Request origin is not allowed.',
        );
      }

      const session = await this.webSessions.resolve(webToken);
      if (!session) {
        throw new ApiException(
          401,
          'SESSION_INVALID',
          'Your session has expired. Please sign in again.',
        );
      }

      if (mutating) {
        const csrfHeader = request.get(CSRF_HEADER_NAME);
        if (!this.webSessions.verifyCsrfToken(session.csrfToken, csrfHeader)) {
          throw new ApiException(
            403,
            'INVALID_CSRF_TOKEN',
            'Invalid or missing CSRF token.',
          );
        }
      }

      request.user = {
        userId: session.user.id,
        email: session.user.email,
        role: session.user.role,
        expiresAt: Math.floor(session.expiresAt.getTime() / 1000),
        authType: 'web',
        sessionId: session.id,
      };
      return true;
    }

    return Boolean(await super.canActivate(context));
  }
}
