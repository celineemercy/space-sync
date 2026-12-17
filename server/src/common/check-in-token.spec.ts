import { issueCheckInToken, verifyCheckInToken } from './check-in-token.js';

const now = Date.parse('2030-01-01T00:00:00Z');

afterEach(() => vi.unstubAllEnvs());

it('allows legacy check-in during rollout and requires a live token when enforced', () => {
  vi.stubEnv('CHECK_IN_QR_REQUIRED', 'false');
  expect(() => verifyCheckInToken('A', undefined, now)).not.toThrow();
  vi.stubEnv('CHECK_IN_QR_REQUIRED', 'true');
  expect(() => verifyCheckInToken('A', undefined, now)).toThrow();
  vi.stubEnv('CHECK_IN_QR_SECRET', 'x'.repeat(32));
  const qr = issueCheckInToken('A', now);
  expect(qr.expiresAt).toBe(new Date(now + 60_000).toISOString());
  expect(() => verifyCheckInToken('A', qr.token, now + 59_999)).not.toThrow();
  expect(() => verifyCheckInToken('A', qr.token, now + 60_000)).toThrow();
  expect(() => verifyCheckInToken('B', qr.token, now)).toThrow();
  expect(() => verifyCheckInToken('A', qr.token.replace(/^./, '9'), now)).toThrow();
});
