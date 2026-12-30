import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { since: { type: 'string' }, until: { type: 'string' } },
});

function boundary(value, fallback) {
  if (!value) return fallback;
  if (
    !/(?:Z|[+-]\d\d:\d\d)$/i.test(value) ||
    !Number.isFinite(Date.parse(value))
  ) {
    throw new Error(
      'Specify --since and --until as ISO timestamps with a time zone.',
    );
  }
  return Date.parse(value);
}

function readRecord(line) {
  const clean = line.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  const start = clean.indexOf('{');
  if (start < 0) return undefined;
  try {
    return JSON.parse(clean.slice(start));
  } catch {
    return undefined;
  }
}

try {
  const since = boundary(values.since, -Infinity);
  const until = boundary(values.until, Infinity);
  if (positionals.length > 1 || since >= until) {
    throw new Error(
      'Usage: node scripts/summarize-booking-logs.mjs [file|-] [--since ISO] [--until ISO]',
    );
  }
  const [file] = positionals;
  const input = file && file !== '-' ? createReadStream(file) : process.stdin;
  const summary = {
    smtp: { accepted: 0, failed: 0 },
    nativeRefresh: {
      succeeded: 0,
      rejected: 0,
      rateLimited: 0,
      serviceError: 0,
      other: 0,
    },
    reservations: {
      succeeded: 0,
      validation: 0,
      slotConflict: 0,
      otherConflict: 0,
      rateLimited: 0,
      serviceError: 0,
      other: 0,
    },
    relevantRecordsWithoutTimestamp: 0,
  };

  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    const envelope = readRecord(line);
    if (!envelope) continue;
    const embedded = envelope.message ?? envelope.log;
    const record =
      typeof embedded === 'string'
        ? (readRecord(embedded) ?? envelope)
        : envelope;
    const smtp =
      record.event === 'registration_smtp' &&
      ['accepted', 'failed'].includes(record.outcome);
    const postResult =
      record.method === 'POST' && Number.isInteger(record.status);
    const refresh =
      postResult &&
      ['/auth/refresh', '/api/v1/auth/refresh'].includes(record.route);
    const booking =
      postResult &&
      ['/reservations', '/api/v1/reservations'].includes(record.route);
    if (!smtp && !refresh && !booking) continue;
    const time = Date.parse(
      record.timestamp ?? envelope.timestamp ?? envelope.time ?? '',
    );
    if (!Number.isFinite(time)) {
      summary.relevantRecordsWithoutTimestamp++;
      if (values.since || values.until) continue;
    } else if (time < since || time >= until) continue;

    if (smtp) {
      summary.smtp[record.outcome]++;
      continue;
    }
    const status = record.status;
    const counters = refresh ? summary.nativeRefresh : summary.reservations;
    if (status >= 200 && status < 300) counters.succeeded++;
    else if (status === 429) counters.rateLimited++;
    else if (status >= 500 && status < 600) counters.serviceError++;
    else if (refresh && (status === 401 || status === 403))
      summary.nativeRefresh.rejected++;
    else if (booking && status === 409) {
      summary.reservations[
        record.code === 'RESERVATION_CONFLICT'
          ? 'slotConflict'
          : 'otherConflict'
      ]++;
    } else if (booking && [400, 413, 415, 422].includes(status))
      summary.reservations.validation++;
    else counters.other++;
  }
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  console.error(
    error instanceof Error ? error.message : 'Unable to read server logs.',
  );
  process.exitCode = 1;
}
