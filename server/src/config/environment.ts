import { z } from 'zod';

const optionalBooleanString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true')
  .optional();

const environmentSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().url().optional(),
  JWT_SECRET: z.string().min(32),
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^\d+[smhd]$/)
    .default('1h'),
  WEB_SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(86_400)
    .default(3600),
  WEB_SESSION_COOKIE_SECURE: optionalBooleanString,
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
  CORS_ORIGIN: z.string().optional(),
  DOCUMENT_STORAGE_DIR: z.string().optional(),
});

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
  if (result.data.NODE_ENV === 'production' && !result.data.REDIS_URL) {
    throw new Error('REDIS_URL is required in production for shared rate limits.');
  }
  return result.data;
}

export function jwtExpirationSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match) {
    throw new Error('JWT_EXPIRES_IN must use s, m, h, or d.');
  }
  const amount = Number(match[1]);
  const factors: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86_400 };
  return amount * factors[match[2]];
}
