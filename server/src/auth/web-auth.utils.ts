import type { Request } from 'express';

export const WEB_SESSION_COOKIE_NAME = 'space_sync_session';
export const HOST_WEB_SESSION_COOKIE_NAME = '__Host-space_sync_session';
export const CSRF_HEADER_NAME = 'x-csrf-token';

export function sessionCookieName(secure: boolean): string {
  return secure ? HOST_WEB_SESSION_COOKIE_NAME : WEB_SESSION_COOKIE_NAME;
}

export function parseCookies(header?: string): Record<string, string> {
  const cookies: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name || name in cookies) continue;
    const rawValue = part.slice(separator + 1).trim();
    const unquoted =
      rawValue.length >= 2 && rawValue.startsWith('"') && rawValue.endsWith('"')
        ? rawValue.slice(1, -1)
        : rawValue;
    try {
      cookies[name] = decodeURIComponent(unquoted);
    } catch {
      cookies[name] = unquoted;
    }
  }
  return cookies;
}

export function extractWebSessionToken(
  request: Pick<Request, 'headers'>,
  cookieSecure?: boolean,
): string | null {
  const header = request.headers?.cookie;
  const rawHeader = Array.isArray(header) ? header.join('; ') : header;
  const cookies = parseCookies(rawHeader);
  const token =
    typeof cookieSecure === 'boolean'
      ? cookies[sessionCookieName(cookieSecure)]
      : cookies[HOST_WEB_SESSION_COOKIE_NAME] ?? cookies[WEB_SESSION_COOKIE_NAME];
  return token && token.length > 0 ? token : null;
}

export function hasBearerAuthorization(request: Pick<Request, 'headers'>): boolean {
  const header = request.headers?.authorization;
  const raw = Array.isArray(header) ? header[0] : header;
  return typeof raw === 'string' && /^Bearer\s+\S+/i.test(raw.trim());
}

export function formatSessionCookie(
  token: string,
  maxAgeSeconds: number,
  secure: boolean,
): string {
  const clampedMaxAge = Math.max(0, Math.floor(maxAgeSeconds));
  const parts = [
    `${sessionCookieName(secure)}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${clampedMaxAge}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function formatClearSessionCookie(secure: boolean): string {
  const parts = [
    `${sessionCookieName(secure)}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function requestSelfOrigin(request: Request): string | null {
  const host = request.get('host');
  if (!host) return null;
  const protocol = request.protocol || 'http';
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return null;
  }
}

export function isTrustedOrigin(
  request: Request,
  allowedOrigins: readonly string[],
): boolean {
  const originHeader = request.get('origin');
  if (!originHeader || originHeader === 'null') return false;
  let normalized: string;
  try {
    normalized = new URL(originHeader).origin;
  } catch {
    return false;
  }
  if (allowedOrigins.includes(normalized)) return true;
  const selfOrigin = requestSelfOrigin(request);
  return selfOrigin !== null && normalized === selfOrigin;
}

export function isStateChangingMethod(method?: string): boolean {
  if (!method) return false;
  return !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
}
