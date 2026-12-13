import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AuthUser } from '../auth/auth-user.js';
import { ApiException } from '../common/api-exception.js';
import {
  UploadLimiterService,
  type UploadPermit,
} from '../common/upload-limiter.service.js';

export type RequestWithUploadPermit = Request & {
  user?: AuthUser;
  uploadPermit?: UploadPermit;
  file?: Express.Multer.File;
};

@Injectable()
export class BookingUploadLimitGuard implements CanActivate {
  constructor(private readonly limiter: UploadLimiterService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithUploadPermit>();
    const response = context.switchToHttp().getResponse<Response>();
    const user = request.user;
    if (!user) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Authentication required.');
    }
    if (user.role !== 'STUDENT') {
      throw new ApiException(403, 'STUDENT_REQUIRED', 'Student access required.');
    }

    const permit = await this.limiter.acquire(user.userId);
    request.uploadPermit = permit;
    const release = () => {
      void permit.release();
    };
    response.once('finish', release);
    response.once('close', release);
    return true;
  }
}
