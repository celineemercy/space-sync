import { randomUUID } from 'node:crypto';

const SENSITIVE_PATTERN =
  /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|Bearer\s+[A-Za-z0-9._-]+|eyJ[A-Za-z0-9._-]+)/gi;

export function scrubPii(input: string): string {
  return input.replace(SENSITIVE_PATTERN, '[REDACTED]').slice(0, 1_000);
}

function parseSentryEnvelopeUrl(dsn: string): {
  envelopeUrl: string;
  publicKey: string;
} | null {
  try {
    const url = new URL(dsn);
    const projectId = url.pathname.replace(/^\/+|\/+$/g, '');
    const publicKey = url.username;
    if (!projectId || !publicKey) return null;
    return {
      envelopeUrl: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

export function captureServerError(
  error: unknown,
  context: { method: string; route: string; requestId?: string },
) {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;
  const parsed = parseSentryEnvelopeUrl(dsn);
  if (!parsed) return;

  const eventId = randomUUID().replaceAll('-', '');
  const errName = error instanceof Error ? error.name : 'UnhandledError';
  const errMessage = scrubPii(
    error instanceof Error ? error.message : String(error),
  );

  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: new Date().toISOString(),
    dsn,
  });
  const itemHeader = JSON.stringify({ type: 'event' });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'node',
    level: 'error',
    environment: process.env.NODE_ENV ?? 'production',
    tags: {
      method: context.method,
      route: context.route,
    },
    ...(context.requestId ? { extra: { requestId: context.requestId } } : {}),
    exception: {
      values: [{ type: errName, value: errMessage }],
    },
  });

  void fetch(parsed.envelopeUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-sentry-envelope',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=space-sync-server/1.0`,
    },
    body: `${envelopeHeader}\n${itemHeader}\n${payload}`,
    signal: AbortSignal.timeout(3_000),
  }).catch(() => undefined);
}
