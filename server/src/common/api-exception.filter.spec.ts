import type { ArgumentsHost } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { ApiExceptionFilter } from './api-exception.filter.js';

describe('ApiExceptionFilter', () => {
  it('maps PostgreSQL exclusion constraint violation 23P01 to 409 TIME_SLOT_CONFLICT', () => {
    const filter = new ApiExceptionFilter();
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const response = { status, locals: {} as Record<string, unknown> };
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({ method: 'POST', path: '/api/v1/reservations' }),
        getResponse: () => response,
      }),
    } as unknown as ArgumentsHost;

    filter.catch(
      {
        message:
          'conflicting key value violates exclusion constraint "reservation_no_confirmed_overlap"',
        cause: { code: '23P01' },
      },
      host,
    );

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      code: 'TIME_SLOT_CONFLICT',
      message: 'This room is already booked for the selected time slot.',
    });
  });
});
