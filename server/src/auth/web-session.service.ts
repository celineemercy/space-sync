import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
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
    user: { id: string; email: string; role: 'STUDENT' | 'ADMIN' },
    now = new Date(),
  ): Promise<CreatedWebSession> {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    const ttl = this.ttlSeconds;
    const expiresAt = new Date(now.getTime() + ttl * 1000);

    const session = await this.prisma.webSession.create({
      data: {
        tokenHash,
        userId: user.id,
        createdAt: now,
        expiresAt,
      },
      select: {
        id: true,
        createdAt: true,
        expiresAt: true,
      },
    });

    return {
      id: session.id,
      user: { id: user.id, email: user.email, role: user.role },
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      csrfToken: this.deriveCsrfToken(session.id, tokenHash),
      rawToken,
      maxAgeSeconds: ttl,
    };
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
          },
        },
      },
    });

    if (!session || !session.user) return null;
    if (session.expiresAt.getTime() <= now.getTime()) return null;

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
    const result = await this.prisma.webSession.deleteMany({
      where: { tokenHash },
    });
    return result.count > 0;
  }

  async cleanupExpired(now = new Date(), limit = 200): Promise<number> {
    if (this.cleanupRunning) return 0;
    this.cleanupRunning = true;
    let lockAcquired = false;
    try {
      if (typeof this.prisma.$queryRaw === 'function') {
        const rows = await this.prisma.$queryRaw<
          Array<{ acquired: boolean }>
        >`SELECT pg_try_advisory_lock(${WEB_SESSION_CLEANUP_LOCK_KEY}) AS acquired`;
        lockAcquired = Boolean(rows[0]?.acquired);
        if (!lockAcquired) return 0;
      }
      const expired = await this.prisma.webSession.findMany({
        where: { expiresAt: { lte: now } },
        select: { id: true },
        take: limit,
      });
      if (!expired.length) return 0;
      const result = await this.prisma.webSession.deleteMany({
        where: { id: { in: expired.map((row) => row.id) } },
      });
      return result.count;
    } finally {
      if (lockAcquired && typeof this.prisma.$queryRaw === 'function') {
        await this.prisma
          .$queryRaw`SELECT pg_advisory_unlock(${WEB_SESSION_CLEANUP_LOCK_KEY})`
          .catch(() => {});
      }
      this.cleanupRunning = false;
    }
  }
}
