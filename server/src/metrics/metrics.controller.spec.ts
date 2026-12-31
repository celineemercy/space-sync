import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { MetricsController, MetricsService } from './metrics.module.js';

describe('MetricsController', () => {
  it('returns 404 when METRICS_TOKEN is not configured', () => {
    const controller = new MetricsController(
      new MetricsService(),
      { get: () => undefined } as unknown as ConfigService,
    );
    expect(() =>
      controller.scrape({ get: () => '' } as unknown as Request, {} as Response),
    ).toThrow();
  });

  it('rejects invalid token with 401 and returns Prometheus text for valid token', () => {
    const metrics = new MetricsService();
    metrics.observeHttpRequest('GET', '/api/v1/rooms', 200, 14);
    const controller = new MetricsController(
      metrics,
      { get: () => 'super-secret-metrics-token' } as unknown as ConfigService,
    );

    expect(() =>
      controller.scrape(
        { get: () => 'Bearer wrong' } as unknown as Request,
        {} as Response,
      ),
    ).toThrow();

    const setHeader = vi.fn();
    const send = vi.fn();
    controller.scrape(
      { get: () => 'Bearer super-secret-metrics-token' } as unknown as Request,
      { setHeader, send } as unknown as Response,
    );

    expect(setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/plain; version=0.0.4; charset=utf-8',
    );
    const body = send.mock.calls[0]?.[0] as string;
    expect(body).toContain(
      'space_sync_http_requests_total{method="GET",route="/api/v1/rooms",status_class="2xx"} 1',
    );
  });
});
