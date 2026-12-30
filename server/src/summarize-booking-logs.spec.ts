import { spawnSync } from 'node:child_process';

it('summarizes nested log exports within a period without counting OTP HTTP acknowledgements', () => {
  const timestamp = '2030-01-01T09:00:00.000Z';
  const record = (route: string, status: number, code?: string) => ({
    route,
    method: 'POST',
    status,
    code,
    timestamp,
  });
  const rows = [
    JSON.stringify({
      timestamp,
      message: JSON.stringify({
        event: 'registration_smtp',
        outcome: 'accepted',
      }),
    }),
    JSON.stringify({
      time: timestamp,
      log:
        '[Nest] WARN [StudentRegistrationService] ' +
        JSON.stringify({ event: 'registration_smtp', outcome: 'failed' }),
    }),
    JSON.stringify(record('/api/v1/auth/register/request-code', 202)),
    JSON.stringify(record('/api/v1/auth/refresh', 200)),
    JSON.stringify(record('/auth/refresh', 401, 'SESSION_INVALID')),
    JSON.stringify(record('/auth/web/session', 401)),
    JSON.stringify(record('/reservations', 201)),
    JSON.stringify(record('/api/v1/reservations', 409, 'RESERVATION_CONFLICT')),
    JSON.stringify(record('/reservations', 409, 'WAITLIST_OFFER_UNAVAILABLE')),
    JSON.stringify(record('/reservations', 429)),
    JSON.stringify({
      event: 'rate_limit_rejected',
      method: 'POST',
      route: '/api/v1/reservations',
    }),
    JSON.stringify(record('/reservations', 413)),
    JSON.stringify(record('/reservations', 503)),
    JSON.stringify({
      ...record('/reservations', 201),
      timestamp: '2030-01-01T10:00:00.000Z',
    }),
    JSON.stringify({ ...record('/reservations', 201), timestamp: undefined }),
  ];
  const result = spawnSync(
    process.execPath,
    [
      'scripts/summarize-booking-logs.mjs',
      '-',
      '--since',
      timestamp,
      '--until',
      '2030-01-01T10:00:00Z',
    ],
    {
      input: rows.join('\n'),
      encoding: 'utf8',
    },
  );
  expect(result.status).toBe(0);
  expect(JSON.parse(result.stdout)).toEqual({
    smtp: { accepted: 1, failed: 1 },
    nativeRefresh: {
      succeeded: 1,
      rejected: 1,
      rateLimited: 0,
      serviceError: 0,
      other: 0,
    },
    reservations: {
      succeeded: 1,
      validation: 1,
      slotConflict: 1,
      otherConflict: 1,
      rateLimited: 1,
      serviceError: 1,
      other: 0,
    },
    relevantRecordsWithoutTimestamp: 1,
  });
});
