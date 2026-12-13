import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { unlink } from 'node:fs/promises';
import { finalize, type Observable } from 'rxjs';
import type { RequestWithUploadPermit } from './booking-upload.guard.js';

@Injectable()
export class StagingCleanupInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RequestWithUploadPermit>();
    return next.handle().pipe(
      finalize(() => {
        const filePath = request.file?.path;
        if (filePath) {
          void unlink(filePath).catch((error: NodeJS.ErrnoException) => {
            if (error.code !== 'ENOENT') {
              /* Stale staging files are also swept by background maintenance. */
            }
          });
        }
        if (request.uploadPermit) {
          void request.uploadPermit.release();
        }
      }),
    );
  }
}
