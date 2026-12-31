const SENSITIVE_PATTERN =
  /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|Bearer\s+[A-Za-z0-9._-]+|eyJ[A-Za-z0-9._-]+)/gi;

function scrubPii(value: string): string {
  return value.replace(SENSITIVE_PATTERN, "[REDACTED]").slice(0, 800);
}

function parseSentryDsn(dsn: string): {
  envelopeUrl: string;
  publicKey: string;
} | null {
  try {
    const parsed = new URL(dsn);
    const projectId = parsed.pathname.replace(/^\/+|\/+$/g, "");
    if (!projectId || !parsed.username) return null;
    return {
      envelopeUrl: `${parsed.protocol}//${parsed.host}/api/${projectId}/envelope/`,
      publicKey: parsed.username,
    };
  } catch {
    return null;
  }
}

export function reportClientCrash(error: Error, componentStack?: string) {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return;
  const parsed = parseSentryDsn(dsn);
  if (!parsed) return;

  const eventId = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`.padEnd(32, "0").slice(0, 32);
  const envelopeHeader = JSON.stringify({
    event_id: eventId,
    sent_at: new Date().toISOString(),
    dsn,
  });
  const itemHeader = JSON.stringify({ type: "event" });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: "javascript",
    level: "error",
    exception: {
      values: [
        {
          type: error.name || "Error",
          value: scrubPii(error.message || "Unexpected render error"),
        },
      ],
    },
    ...(componentStack
      ? { extra: { componentStack: scrubPii(componentStack) } }
      : {}),
  });

  void fetch(parsed.envelopeUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-sentry-envelope",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=space-sync-mobile/1.0`,
    },
    body: `${envelopeHeader}\n${itemHeader}\n${payload}`,
  }).catch(() => undefined);
}
