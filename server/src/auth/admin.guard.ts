import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { ApiException } from '../common/api-exception.js';
import type { AuthUser } from './auth-user.js';

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: AuthUser }>();
    if (request.user?.role !== 'ADMIN') {
      throw new ApiException(403, 'ADMIN_REQUIRED', 'Admin access required.');
    }
    return true;
  }
}
