import {
  jwtExpirationSeconds,
  parseAllowedOrigins,
  validateEnvironment,
} from './environment.js';

describe('environment configuration', () => {
  const valid = {
    DATABASE_URL: 'postgresql://user:password@localhost:5432/database',
    JWT_SECRET: 'a-secret-with-at-least-thirty-two-characters',
  };

  it('applies safe defaults', () => {
    expect(validateEnvironment(valid)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      JWT_EXPIRES_IN: '1h',
      WEB_SESSION_TTL_SECONDS: 3600,
      CAMPUS_TIMEZONE: 'Asia/Jakarta',
    });
  });

  it('accepts custom web session ttl and cookie secure overrides', () => {
    expect(
      validateEnvironment({
        ...valid,
        WEB_SESSION_TTL_SECONDS: '1800',
        WEB_SESSION_COOKIE_SECURE: 'true',
        CORS_ORIGIN: 'https://app.space-sync.example.com, https://admin.space-sync.example.com/',
      }),
    ).toMatchObject({
      WEB_SESSION_TTL_SECONDS: 1800,
      WEB_SESSION_COOKIE_SECURE: true,
    });
  });

  it('parses explicit allowed origins and rejects wildcards or invalid URLs', () => {
    expect(
      parseAllowedOrigins(
        'https://app.space-sync.example.com/, http://localhost:8081',
      ),
    ).toEqual(['https://app.space-sync.example.com', 'http://localhost:8081']);
    expect(parseAllowedOrigins(undefined)).toEqual([]);
    expect(() => parseAllowedOrigins('*')).toThrow(/wildcard/i);
    expect(() => parseAllowedOrigins('not-a-url')).toThrow(/Invalid CORS_ORIGIN/i);
    expect(() => parseAllowedOrigins('ftp://example.com')).toThrow(/http or https/i);
  });

  it('rejects a short JWT secret', () => {
    expect(() =>
      validateEnvironment({ ...valid, JWT_SECRET: 'short' }),
    ).toThrow();
  });

  it('rejects an invalid CAMPUS_TIMEZONE and accepts valid IANA time zones', () => {
    expect(() =>
      validateEnvironment({ ...valid, CAMPUS_TIMEZONE: 'Mars/Olympus_Mons' }),
    ).toThrow(/CAMPUS_TIMEZONE/i);
    expect(
      validateEnvironment({ ...valid, CAMPUS_TIMEZONE: 'Asia/Makassar' }),
    ).toMatchObject({ CAMPUS_TIMEZONE: 'Asia/Makassar' });
  });

  it.each([
    ['30s', 30],
    ['15m', 900],
    ['2h', 7200],
    ['3d', 259_200],
  ])('converts %s to seconds', (value, seconds) => {
    expect(jwtExpirationSeconds(value)).toBe(seconds);
  });
});
