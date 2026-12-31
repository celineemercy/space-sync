import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WEB_SESSION_CLEANUP_LOCK_KEY } from '../common/advisory-locks.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parseAllowedOrigins } from '../config/environment.js';
import { lockSessionAccount, sessionInvalid } from './session-account.js';

export type ResolvedWebSession = {
  id: string;
  user: {
    id: string;
    email: string;
    role: 'STUDENT' | 'ADMIN';
  };
  createdAt: Date;
  expiresAt: Date;
  csrfToken: string;
};

export type CreatedWebSession = ResolvedWebSession & {
  rawToken: string;
  maxAgeSeconds: number;
};

@Injectable()
export class WebSessionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WebSessionService.name);
  private readonly cachedAllowedOrigins: string[];
  private readonly throttleSessionCache = new Map<
    string,
    { userId: string; expiresAt: number }
  >();
  private cleanupTimer?: ReturnType<typeof setInterval>;
  private cleanupRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {
    this.cachedAllowedOrigins = parseAllowedOrigins(
      this.config.get<string>('CORS_ORIGIN'),
    );
  }

  onModuleInit() {
    if (this.config.get<string>('NODE_ENV') === 'test') return;
    this.cleanupTimer = setInterval(() => {
      void this.cleanupExpired().catch(() =>
        this.logger.error('Expired web session cleanup failed.'),
      );
    }, 5 * 60_000);
    this.cleanupTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
  }

  get ttlSeconds(): number {
    return this.config.get<number>('WEB_SESSION_TTL_SECONDS') ?? 3600;
  }

  get cookieSecure(): boolean {
    const explicit = this.config.get<boolean | undefined>(
      'WEB_SESSION_COOKIE_SECURE',
    );
    if (typeof explicit === 'boolean') return explicit;
    return this.config.get<string>('NODE_ENV') === 'production';
  }

  get allowedOrigins(): readonly string[] {
    return this.cachedAllowedOrigins;
  }

  hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken).digest('hex');
  }

  deriveCsrfToken(sessionId: string, tokenHash: string): string {
    const secret = this.config.getOrThrow<string>('JWT_SECRET');
    return createHmac('sha256', secret)
      .update(`space-sync-csrf:${sessionId}:${tokenHash}`)
      .digest('base64url');
  }

  verifyCsrfToken(expected: string, provided?: string | null): boolean {
    if (!provided) return false;
    const expectedBuffer = Buffer.from(expected, 'utf8');
    const providedBuffer = Buffer.from(provided, 'utf8');
    if (expectedBuffer.length !== providedBuffer.length) return false;
    return timingSafeEqual(expectedBuffer, providedBuffer);
  }

  async create(
    user: {
      id: string;
      email: string;
      role: 'STUDENT' | 'ADMIN';
      sessionVersion?: number;
    },
    now = new Date(),
  ): Promise<CreatedWebSession> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    const ttl = this.ttlSeconds;
    const expiresAt = new Date(now.getTime() + ttl * 1000);

    const data = {
      data: {
        tokenHash,
        userId: user.id,
        createdAt: now,
        expiresAt,
      },
      select: { id: true, createdAt: true, expiresAt: true } as const,
    };
    const session =
      user.sessionVersion === undefined
        ? await this.prisma.webSession.create(data)
        : await this.prisma.$transaction(async (tx) => {
            const account = await lockSessionAccount(tx, user.id);
            if (
              !account ||
              account.sessionVersion !== user.sessionVersion ||
              account.role !== user.role
            ) {
              throw sessionInvalid();
            }
            return tx.webSession.create(data);
          });

    const created = {
      id: session.id,
      user: { id: user.id, email: user.email, role: user.role },
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      csrfToken: this.deriveCsrfToken(session.id, tokenHash),
      rawToken,
      maxAgeSeconds: ttl,
    };
    this.rememberThrottleSession(tokenHash, user.id, session.expiresAt.getTime());
    return created;
  }

  private rememberThrottleSession(
    tokenHash: string,
    userId: string,
    expiresAtMs: number,
  ) {
    if (this.throttleSessionCache.size >= 10_000) {
      const now = Date.now();
      for (const [key, entry] of this.throttleSessionCache) {
        if (entry.expiresAt <= now) this.throttleSessionCache.delete(key);
      }
      if (this.throttleSessionCache.size >= 10_000) {
        const oldest = this.throttleSessionCache.keys().next().value;
        if (oldest !== undefined) this.throttleSessionCache.delete(oldest);
      }
    }
    this.throttleSessionCache.set(tokenHash, { userId, expiresAt: expiresAtMs });
  }

  lookupThrottleUserId(rawToken: string, now = Date.now()): string | null {
    const tokenHash = this.hashToken(rawToken);
    const entry = this.throttleSessionCache.get(tokenHash);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
      this.throttleSessionCache.delete(tokenHash);
      return null;
    }
    return entry.userId;
  }

  async resolve(
    rawToken: string,
    now = new Date(),
  ): Promise<ResolvedWebSession | null> {
    const tokenHash = this.hashToken(rawToken);
    const session = await this.prisma.webSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        tokenHash: true,
        createdAt: true,
        expiresAt: true,
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            deletedAt: true,
          },
        },
      },
    });

    if (!session || !session.user || session.user.deletedAt) {
      this.throttleSessionCache.delete(tokenHash);
      return null;
    }
    if (session.expiresAt.getTime() <= now.getTime()) {
      this.throttleSessionCache.delete(tokenHash);
      return null;
    }

    this.rememberThrottleSession(
      tokenHash,
      session.user.id,
      session.expiresAt.getTime(),
    );
    return {
      id: session.id,
      user: {
        id: session.user.id,
        email: session.user.email,
        role: session.user.role,
      },
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      csrfToken: this.deriveCsrfToken(session.id, session.tokenHash),
    };
  }

  async revoke(rawToken: string): Promise<boolean> {
    const tokenHash = this.hashToken(rawToken);
    this.throttleSessionCache.delete(tokenHash);
    const result = await this.prisma.webSession.deleteMany({
      where: { tokenHash },
    });
    return result.count > 0;
  }

  async cleanupExpired(now = new Date(), limit = 200): Promise<number> {
    if (this.cleanupRunning) return 0;
    this.cleanupRunning = true;
    try {
      const runBatch = async (client: {
        $queryRaw?: PrismaService['$queryRaw'];
        webSession: Pick<PrismaService['webSession'], 'findMany' | 'deleteMany'>;
      }) => {
        if (typeof client.$queryRaw === 'function') {
          const rows = await client.$queryRaw<
            Array<{ acquired: boolean }>
          >`SELECT pg_try_advisory_xact_lock(${WEB_SESSION_CLEANUP_LOCK_KEY}) AS acquired`;
          if (!rows[0]?.acquired) return 0;
        }
        const expired = await client.webSession.findMany({
          where: { expiresAt: { lte: now } },
          select: { id: true },
          take: limit,
        });
        if (!expired.length) return 0;
        const result = await client.webSession.deleteMany({
          where: { id: { in: expired.map((row) => row.id) } },
        });
        return result.count;
      };

      if (typeof this.prisma.$transaction === 'function') {
        return await this.prisma.$transaction((tx) => runBatch(tx));
      }
      return await runBatch(this.prisma);
    } finally {
      this.cleanupRunning = false;
    }
  }
}
