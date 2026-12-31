import {
  Controller,
  Get,
  Global,
  Injectable,
  Module,
  Optional,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { ApiException } from '../common/api-exception.js';

function sanitizeLabel(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').slice(0, 80);
}

@Injectable()
export class MetricsService {
  private readonly requestCounts = new Map<string, number>();
  private readonly durationSums = new Map<string, number>();
  private readonly durationCounts = new Map<string, number>();

  observeHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    durationMs: number,
  ) {
    const statusClass = `${Math.floor(statusCode / 100)}xx`;
    const key = `${method.toUpperCase()}|${route}|${statusClass}`;
    if (this.requestCounts.size < 500 || this.requestCounts.has(key)) {
      this.requestCounts.set(key, (this.requestCounts.get(key) ?? 0) + 1);
      this.durationSums.set(
        key,
        (this.durationSums.get(key) ?? 0) + Math.max(0, durationMs),
      );
      this.durationCounts.set(key, (this.durationCounts.get(key) ?? 0) + 1);
    }
  }

  renderPrometheus(): string {
    const lines: string[] = [
      '# HELP space_sync_http_requests_total Total HTTP requests handled by method, route, and status class.',
      '# TYPE space_sync_http_requests_total counter',
    ];
    for (const [key, count] of this.requestCounts.entries()) {
      const [method, route, statusClass] = key.split('|');
      lines.push(
        `space_sync_http_requests_total{method="${sanitizeLabel(method)}",route="${sanitizeLabel(route)}",status_class="${sanitizeLabel(statusClass)}"} ${count}`,
      );
    }
    lines.push(
      '# HELP space_sync_http_request_duration_ms_sum Sum of HTTP request durations in milliseconds.',
      '# TYPE space_sync_http_request_duration_ms_sum counter',
    );
    for (const [key, sum] of this.durationSums.entries()) {
      const [method, route, statusClass] = key.split('|');
      lines.push(
        `space_sync_http_request_duration_ms_sum{method="${sanitizeLabel(method)}",route="${sanitizeLabel(route)}",status_class="${sanitizeLabel(statusClass)}"} ${Math.round(sum)}`,
      );
    }
    lines.push(
      '# HELP space_sync_http_request_duration_ms_count Count of observed HTTP request durations.',
      '# TYPE space_sync_http_request_duration_ms_count counter',
    );
    for (const [key, count] of this.durationCounts.entries()) {
      const [method, route, statusClass] = key.split('|');
      lines.push(
        `space_sync_http_request_duration_ms_count{method="${sanitizeLabel(method)}",route="${sanitizeLabel(route)}",status_class="${sanitizeLabel(statusClass)}"} ${count}`,
      );
    }
    const mem = process.memoryUsage();
    lines.push(
      '# HELP space_sync_process_resident_memory_bytes Process resident set size in bytes.',
      '# TYPE space_sync_process_resident_memory_bytes gauge',
      `space_sync_process_resident_memory_bytes ${mem.rss}`,
      '# HELP space_sync_process_uptime_seconds Node process uptime in seconds.',
      '# TYPE space_sync_process_uptime_seconds gauge',
      `space_sync_process_uptime_seconds ${Math.floor(process.uptime())}`,
      '',
    );
    return lines.join('\n');
  }
}

@Controller('metrics')
@SkipThrottle()
export class MetricsController {
  constructor(
    private readonly metrics: MetricsService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  @Get()
  scrape(@Req() request: Request, @Res() response: Response) {
    const expected = this.config?.get<string>('METRICS_TOKEN')?.trim();
    if (!expected) {
      throw new ApiException(
        404,
        'NOT_FOUND',
        'The requested resource was not found.',
      );
    }
    const auth = request.get('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const expectedDigest = createHash('sha256').update(expected).digest();
    const providedDigest = createHash('sha256').update(token).digest();
    if (!token || !timingSafeEqual(expectedDigest, providedDigest)) {
      throw new ApiException(401, 'UNAUTHORIZED', 'Metrics token invalid.');
    }
    response.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.send(this.metrics.renderPrometheus());
  }
}

@Global()
@Module({
  controllers: [MetricsController],
  providers: [MetricsService],
  exports: [MetricsService],
})
export class MetricsModule {}
