import { z } from 'zod';

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

const optionalBooleanString = z.preprocess(
  emptyToUndefined,
  z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
);

const environmentSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DATABASE_URL: z.string().min(1),
  DATABASE_POOL_MAX: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(5).max(100).default(20),
  ),
  REDIS_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  REDIS_HOST: optionalString,
  REDIS_PORT: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(65_535).optional(),
  ),
  REDIS_PASSWORD: optionalString,
  CHECK_IN_QR_SECRET: z.preprocess(
    emptyToUndefined,
    z.string().min(32).optional(),
  ),
  WAITLIST_ENABLED: optionalBooleanString,
  CHECK_IN_QR_REQUIRED: optionalBooleanString,
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^[1-9]\d*[smhd]$/)
    .default('1h'),
  WEB_SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(86_400)
    .default(3600),
  WEB_SESSION_COOKIE_SECURE: optionalBooleanString,
  TRUST_PROXY: optionalString,
  EXPO_ACCESS_TOKEN: optionalString,
  CAMPUS_TIMEZONE: z
    .string()
    .default('Asia/Jakarta')
    .refine(
      (value) => {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      },
      { message: 'CAMPUS_TIMEZONE must be a valid IANA time zone.' },
    ),
  CORS_ORIGIN: optionalString,
  DOCUMENT_STORAGE_DIR: optionalString,
  ADMIN_SETUP_TOKEN: z.preprocess(
    emptyToUndefined,
    z.string().min(16).max(256).optional(),
  ),
  ALLOWED_EMAIL_DOMAINS: optionalString,
  REGISTRATION_SMTP_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^smtps?$/ }).optional(),
  ),
  REGISTRATION_EMAIL_FROM: z.preprocess(emptyToUndefined, z.email().optional()),
  REGISTRATION_CODE_SECRET: z.preprocess(
    emptyToUndefined,
    z.string().min(32).optional(),
  ),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(14),
  THROTTLER_FAIL_OPEN_READS: optionalBooleanString,
  MIN_ANDROID_VERSION_CODE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).default(1),
  ),
  LATEST_ANDROID_VERSION_CODE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).optional(),
  ),
  PLAY_STORE_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  PRIVACY_POLICY_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  TERMS_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  ACCOUNT_DELETION_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  SUPPORT_EMAIL: z.preprocess(emptyToUndefined, z.email().optional()),
  APP_ATTESTATION_REQUIRED: optionalBooleanString,
  TURNSTILE_SECRET_KEY: optionalString,
  PLAY_INTEGRITY_EXPECTED_PACKAGE: optionalString,
  PLAY_INTEGRITY_VERIFY_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  PLAY_INTEGRITY_VERIFY_TOKEN: optionalString,
  S3_BUCKET: optionalString,
  S3_ENDPOINT: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  S3_REGION: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  S3_FORCE_PATH_STYLE: optionalBooleanString,
  PUBLIC_CDN_URL: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).optional(),
  ),
  METRICS_TOKEN: z.preprocess(
    emptyToUndefined,
    z.string().min(16).max(256).optional(),
  ),
  SENTRY_DSN: z.preprocess(
    emptyToUndefined,
    z.url({ protocol: /^https?$/ }).optional(),
  ),
});

export function parseAllowedEmailDomains(raw?: string): string[] {
  if (!raw?.trim()) return [];
  return [
    ...new Set(
      raw
        .split(',')
        .map((item) => item.trim().toLowerCase().replace(/^@+/, ''))
        .filter(Boolean),
    ),
  ];
}

export function parseAllowedOrigins(raw?: string): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => {
      if (item === '*') {
        throw new Error('CORS_ORIGIN cannot contain wildcard "*".');
      }
      let parsed: URL;
      try {
        parsed = new URL(item);
      } catch {
        throw new Error(`Invalid CORS_ORIGIN entry: ${item}`);
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`CORS_ORIGIN must use http or https: ${item}`);
      }
      return parsed.origin;
    });
}

export function validateEnvironment(values: Record<string, unknown>) {
  const result = environmentSchema.safeParse(values);
  if (!result.success) {
    throw new Error(`Invalid server configuration: ${result.error.message}`);
  }
  parseAllowedOrigins(result.data.CORS_ORIGIN);
  if (result.data.CHECK_IN_QR_REQUIRED && !result.data.CHECK_IN_QR_SECRET) {
    throw new Error(
      'CHECK_IN_QR_SECRET is required when dynamic check-in QR is mandatory.',
    );
  }
  if (
    result.data.NODE_ENV === 'production' &&
    !result.data.REDIS_URL &&
    !result.data.REDIS_HOST
  ) {
    throw new Error(
      'REDIS_URL is required in production for shared rate limits.',
    );
  }
  return result.data;
}

export function parseTrustProxy(raw?: string): boolean | number | string {
  const value = raw?.trim();
  if (!value || value.toLowerCase() === 'false' || value === '0') return false;
  if (value.toLowerCase() === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}

export function jwtExpirationSeconds(value: string): number {
  const match = /^([1-9]\d*)([smhd])$/.exec(value);
  if (!match) {
    throw new Error(
      'JWT_EXPIRES_IN must use a positive integer with s, m, h, or d.',
    );
  }
  const amount = Number(match[1]);
  const factors: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400 };
  return amount * factors[match[2]];
}
