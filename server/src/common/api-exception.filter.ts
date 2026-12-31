import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { unlink } from 'node:fs/promises';
import type { Request, Response } from 'express';
import { captureServerError } from './error-telemetry.js';

type RequestWithFile = Request & { file?: Express.Multer.File };

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const request = context.getRequest<RequestWithFile>();
    const response = context.getResponse<Response>();

    if (request.file?.path) {
      void unlink(request.file.path).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') {
          this.logger.warn(
            JSON.stringify({
              event: 'staging_cleanup_failed',
              code: error.code,
            }),
          );
        }
      });
    }

    const isBodyTooLarge =
      typeof exception === 'object' &&
      exception !== null &&
      'type' in exception &&
      (exception as { type?: unknown }).type === 'entity.too.large';

    const isExclusionConflict = this.isReservationExclusionConflict(exception);

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : isBodyTooLarge
          ? HttpStatus.PAYLOAD_TOO_LARGE
          : isExclusionConflict
            ? HttpStatus.CONFLICT
            : HttpStatus.INTERNAL_SERVER_ERROR;

    if (
      !(exception instanceof HttpException) &&
      !isBodyTooLarge &&
      !isExclusionConflict
    ) {
      this.logger.error(
        `Unhandled error on ${request.method} ${request.route?.path ?? 'unmatched'}`,
        exception,
      );
      captureServerError(exception, {
        method: request.method,
        route: request.route?.path ?? 'unmatched',
        requestId: (request as Request & { requestId?: string }).requestId,
      });
    }

    const exceptionResponse =
      exception instanceof HttpException ? exception.getResponse() : undefined;
    const structured =
      typeof exceptionResponse === 'object' &&
      exceptionResponse !== null &&
      'code' in exceptionResponse &&
      'message' in exceptionResponse
        ? exceptionResponse
        : undefined;

    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      this.logger.warn(
        JSON.stringify({
          event: 'rate_limit_rejected',
          method: request.method,
          route: request.route?.path ?? request.path,
          code:
            structured && 'code' in structured
              ? structured.code
              : 'TOO_MANY_REQUESTS',
        }),
      );
    } else if (
      request.path.endsWith('/reservations') &&
      request.method === 'POST' &&
      status >= 400
    ) {
      this.logger.warn(
        JSON.stringify({
          event: 'booking_upload_rejected',
          status,
          code:
            structured && 'code' in structured
              ? structured.code
              : status === HttpStatus.PAYLOAD_TOO_LARGE
                ? 'FILE_TOO_LARGE'
                : 'REQUEST_ERROR',
        }),
      );
    }

    const isRoomPreviewUpload = /\/rooms\/[^/]+\/(preview|images)$/i.test(
      request.path,
    );
    const isReservationUpload =
      request.path.endsWith('/reservations') && request.method === 'POST';

    const body = structured ?? (isExclusionConflict
      ? {
          statusCode: HttpStatus.CONFLICT,
          code: 'TIME_SLOT_CONFLICT',
          message: 'This room is already booked for the selected time slot.',
        }
      : {
          statusCode: status,
      code:
        status === HttpStatus.INTERNAL_SERVER_ERROR
          ? 'INTERNAL_SERVER_ERROR'
          : status === HttpStatus.TOO_MANY_REQUESTS
            ? 'TOO_MANY_REQUESTS'
            : status === HttpStatus.PAYLOAD_TOO_LARGE
              ? isBodyTooLarge
                ? 'PAYLOAD_TOO_LARGE'
                : 'FILE_TOO_LARGE'
              : status === HttpStatus.NOT_FOUND
                ? 'NOT_FOUND'
                : status === HttpStatus.UNAUTHORIZED
                  ? 'UNAUTHORIZED'
                  : status === HttpStatus.FORBIDDEN
                    ? 'FORBIDDEN'
                    : 'REQUEST_ERROR',
      message:
        status === HttpStatus.INTERNAL_SERVER_ERROR
          ? 'An unexpected error occurred.'
          : status === HttpStatus.TOO_MANY_REQUESTS
            ? 'Too many requests. Please try again later.'
            : status === HttpStatus.PAYLOAD_TOO_LARGE
              ? isBodyTooLarge
                ? 'The request body is too large.'
                : isRoomPreviewUpload
                  ? 'Attach one JPG, PNG, or WebP photo up to 5 MB.'
                  : isReservationUpload
                    ? 'Attach one file up to 10 MB.'
                    : 'The uploaded payload is too large.'
              : status === HttpStatus.NOT_FOUND
                ? 'The requested resource was not found.'
                : status === HttpStatus.UNAUTHORIZED
                  ? 'Your session has expired. Please sign in again.'
                  : status === HttpStatus.FORBIDDEN
                    ? 'You do not have permission to perform this action.'
                    : 'The request could not be completed.',
        });
    response.locals.apiErrorCode = body.code;
    response.status(status).json(body);
  }

  private isReservationExclusionConflict(exception: unknown): boolean {
    if (!exception || typeof exception !== 'object') return false;
    const record = exception as {
      code?: unknown;
      message?: unknown;
      meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } };
      cause?: { code?: unknown };
    };
    const pgCode =
      record.cause?.code ??
      record.meta?.driverAdapterError?.cause?.originalCode ??
      record.code;
    if (pgCode === '23P01') return true;
    return (
      typeof record.message === 'string' &&
      record.message.includes('reservation_no_confirmed_overlap')
    );
  }
}
