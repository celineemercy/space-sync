import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiException } from './api-exception.js';

const TOKEN_LIFETIME_MS = 60_000;

function signature(key: string, roomId: string, expiresAt: number) {
  return createHmac('sha256', key)
    .update(JSON.stringify(['space-sync:check-in:v1', roomId, expiresAt]))
    .digest();
}

export function issueCheckInToken(roomId: string, now = Date.now()) {
  const key = process.env.CHECK_IN_QR_SECRET;
  if (!key || key.length < 32) {
    throw new ApiException(503, 'CHECK_IN_QR_UNAVAILABLE', 'Dynamic check-in QR is not configured.');
  }
  const expiresAt = now + TOKEN_LIFETIME_MS;
  const token = `${expiresAt}.${signature(key, roomId, expiresAt).toString('base64url')}`;
  return { token, expiresAt: new Date(expiresAt).toISOString() };
}

export function verifyCheckInToken(roomId: string, token?: string, now = Date.now()) {
  if (token === undefined && process.env.CHECK_IN_QR_REQUIRED !== 'true') return;
  const key = process.env.CHECK_IN_QR_SECRET;
  const match = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(token ?? '');
  if (key && key.length >= 32 && match) {
    const expiresAt = Number(match[1]);
    if (expiresAt > now && expiresAt <= now + TOKEN_LIFETIME_MS &&
        timingSafeEqual(Buffer.from(match[2], 'base64url'), signature(key, roomId, expiresAt))) {
      return;
    }
  }
  throw new ApiException(400, 'CHECK_IN_QR_INVALID', 'Scan a current check-in QR displayed in the room.');
}
