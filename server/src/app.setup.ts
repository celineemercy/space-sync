import {
  type INestApplication,
  Logger,
  ValidationPipe,
  type ValidationError,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { json } from 'express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { ApiExceptionFilter } from './common/api-exception.filter.js';
import { ApiException } from './common/api-exception.js';
import { parseAllowedOrigins, parseTrustProxy } from './config/environment.js';
import { MetricsService } from './metrics/metrics.module.js';

function flattenValidationErrors(
  errors: ValidationError[],
  prefix = '',
): Array<{ field: string; messages: string[] }> {
  const result: Array<{ field: string; messages: string[] }> = [];
  for (const error of errors) {
    const field = prefix ? `${prefix}.${error.property}` : error.property;
    const messages = Object.values(error.constraints ?? {});
    if (messages.length > 0) {
      result.push({ field, messages });
    }
    if (error.children && error.children.length > 0) {
      result.push(...flattenValidationErrors(error.children, field));
    } else if (messages.length === 0) {
      result.push({ field, messages: [] });
    }
  }
  return result;
}

export function configureApp(app: INestApplication) {
  const requestLogger = new Logger('HttpRequest');
  const config = app.get(ConfigService);
  let metrics: MetricsService | undefined;
  try {
    metrics = app.get(MetricsService, { strict: false });
  } catch {
    metrics = undefined;
  }
  const trustProxy = parseTrustProxy(
    config.get<string>('TRUST_PROXY') ?? process.env.TRUST_PROXY,
  );
  app.getHttpAdapter().getInstance().set('trust proxy', trustProxy);
  app.setGlobalPrefix('api/v1');
  app.use((request: Request & { requestId?: string }, response: Response, next: NextFunction) => {
    const incoming = request.get('x-request-id')?.trim();
    const requestId =
      incoming && /^[a-zA-Z0-9_-]{1,64}$/.test(incoming)
        ? incoming
        : randomUUID();
    request.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);
    const startedAt = Date.now();
    response.on('finish', () => {
      const path = request.path.toLowerCase().replace(/\/$/, '');
      const knownBookingRoute = request.method === 'POST' &&
        (path === '/api/v1/reservations' || path === '/api/v1/auth/refresh');
      const route = knownBookingRoute ? path : request.route?.path ?? 'unmatched';
      const durationMs = Date.now() - startedAt;
      metrics?.observeHttpRequest(
        request.method,
        route,
        response.statusCode,
        durationMs,
      );
      requestLogger.log(
        JSON.stringify({
          requestId,
          method: request.method,
          route,
          status: response.statusCode,
          timestamp: new Date().toISOString(),
          ...(typeof response.locals.apiErrorCode === 'string' ? { code: response.locals.apiErrorCode } : {}),
          durationMs,
        }),
      );
    });
    next();
  });
  app.use(helmet());
  app.use('/api/v1/class-schedules/import', json({ limit: '256kb' }));
  app.use(json({ limit: '32kb' }));

  const allowedOrigins = parseAllowedOrigins(
    config.get<string>('CORS_ORIGIN') ?? process.env.CORS_ORIGIN,
  );
  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      callback(null, allowedOrigins.includes(origin));
    },
    credentials: true,
    exposedHeaders: ['Content-Disposition'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token'],
  });

  app.enableShutdownHooks();
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) =>
        new ApiException(
          400,
          'VALIDATION_ERROR',
          'The request contains invalid data.',
          {
            fields: flattenValidationErrors(errors),
          },
        ),
    }),
  );
}
