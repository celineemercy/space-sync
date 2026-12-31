import {
  Injectable,
  Logger,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash } from '@node-rs/argon2';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';
import { ApiException } from '../common/api-exception.js';
import { passwordHashingGate } from '../common/concurrency-gate.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CacheService } from '../redis/cache.service.js';
import { authUserCacheKey } from './jwt.strategy.js';

const CODE_LIFETIME_MS = 10 * 60_000;
const RESEND_DELAY_MS = 60_000;
const SEND_WINDOW_MS = 60 * 60_000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;

const ARGON2_OPTIONS = {
  algorithm: 2, // Argon2id
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

@Injectable()
export class PasswordResetService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly secret: string | undefined;
  private readonly sender: string | undefined;
  private readonly mailer:
    | ReturnType<typeof nodemailer.createTransport>
    | undefined;
  private cleanupTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
    @Optional() private readonly cache?: CacheService,
    @Optional()
    mailerOverride?: ReturnType<typeof nodemailer.createTransport>,
  ) {
    this.secret = config.get<string>('REGISTRATION_CODE_SECRET');
    this.sender = config.get<string>('REGISTRATION_EMAIL_FROM');
    if (mailerOverride) {
      this.mailer = mailerOverride;
      return;
    }
    const url = config.get<string>('REGISTRATION_SMTP_URL');
    if (url && this.secret && this.sender) {
      const smtp = new URL(url);
      const secure = smtp.protocol === 'smtps:';
      this.mailer = nodemailer.createTransport({
        host: smtp.hostname,
        port: smtp.port ? Number(smtp.port) : secure ? 465 : 587,
        secure,
        auth: smtp.username
          ? {
              user: decodeURIComponent(smtp.username),
              pass: decodeURIComponent(smtp.password),
            }
          : undefined,
        requireTLS: true,
        connectionTimeout: 5_000,
        greetingTimeout: 5_000,
        socketTimeout: 10_000,
      });
    }
  }

  onModuleInit() {
    if (!this.mailer) return;
    this.cleanupTimer = setInterval(() => {
      const cutoff = new Date(Date.now() - SEND_WINDOW_MS - CODE_LIFETIME_MS);
      void this.prisma.$executeRaw`
        DELETE FROM "PasswordResetCode" WHERE "email" IN (
          SELECT "email" FROM "PasswordResetCode" WHERE "windowStartedAt" <= ${cutoff}
          ORDER BY "windowStartedAt" LIMIT 500 FOR UPDATE SKIP LOCKED
        )
      `.catch(() =>
        this.logger.warn('Expired password reset code cleanup failed.'),
      );
    }, 60_000);
    this.cleanupTimer.unref();
  }

  onModuleDestroy() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    this.mailer?.close?.();
  }

  private assertAvailable() {
    if (!this.mailer || !this.secret || !this.sender) {
      throw new ApiException(
        503,
        'PASSWORD_RESET_UNAVAILABLE',
        'Password reset is temporarily unavailable. Contact your campus administrator.',
      );
    }
    return { mailer: this.mailer, secret: this.secret, sender: this.sender };
  }

  private digest(secret: string, email: string, code: string) {
    return createHmac('sha256', secret)
      .update('password-reset:')
      .update(email)
      .update(':')
      .update(code)
      .digest('hex');
  }

  async requestCode(rawEmail: string) {
    const { mailer, secret, sender } = this.assertAvailable();
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { id: true, deletedAt: true },
    });
    if (!user || user.deletedAt) {
      // Never disclose whether an account exists.
      return { accepted: true, resendAfterSeconds: RESEND_DELAY_MS / 1000 };
    }

    const code = randomInt(1_000_000).toString().padStart(6, '0');
    const digest = this.digest(secret, email, code);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS);
    const cooldown = new Date(now.getTime() - RESEND_DELAY_MS);
    const windowCutoff = new Date(now.getTime() - SEND_WINDOW_MS);

    const changed = await this.prisma.$executeRaw`
      INSERT INTO "PasswordResetCode" ("email", "digest", "sentAt", "expiresAt", "windowStartedAt")
      VALUES (${email}, ${digest}, ${now}, ${expiresAt}, ${now})
      ON CONFLICT ("email") DO UPDATE
      SET "digest" = EXCLUDED."digest", "sentAt" = EXCLUDED."sentAt",
          "expiresAt" = EXCLUDED."expiresAt", "attempts" = 0,
          "windowStartedAt" = CASE WHEN "PasswordResetCode"."windowStartedAt" <= ${windowCutoff}
            THEN EXCLUDED."windowStartedAt" ELSE "PasswordResetCode"."windowStartedAt" END,
          "sentCount" = CASE WHEN "PasswordResetCode"."windowStartedAt" <= ${windowCutoff}
            THEN 1 ELSE "PasswordResetCode"."sentCount" + 1 END
      WHERE "PasswordResetCode"."sentAt" <= ${cooldown}
        AND "PasswordResetCode"."digest" <> EXCLUDED."digest"
        AND ("PasswordResetCode"."windowStartedAt" <= ${windowCutoff}
             OR "PasswordResetCode"."sentCount" < ${MAX_SENDS_PER_WINDOW})
    `;

    if (changed) {
      try {
        await mailer.sendMail({
          from: sender,
          to: email,
          subject: 'Space Sync password reset code / Kode reset kata sandi',
          text: `Space Sync password reset code: ${code}\nThis code expires in 10 minutes. If you did not request a reset, ignore this email.\n\nKode reset kata sandi Space Sync: ${code}\nKode berlaku selama 10 menit.`,
        });
        this.logger.log(
          JSON.stringify({ event: 'password_reset_smtp', outcome: 'accepted' }),
        );
      } catch {
        this.logger.warn(
          JSON.stringify({ event: 'password_reset_smtp', outcome: 'failed' }),
        );
      }
    }
    return { accepted: true, resendAfterSeconds: RESEND_DELAY_MS / 1000 };
  }

  async confirmReset(rawEmail: string, code: string, newPassword: string) {
    const { secret } = this.assertAvailable();
    const email = rawEmail.trim().toLowerCase();
    const digest = this.digest(secret, email, code);
    const passwordHash = await passwordHashingGate.run(() =>
      hash(newPassword, ARGON2_OPTIONS),
    );
    const now = new Date();

    const outcome = await this.prisma.$transaction(async (tx) => {
      const [challenge] = await tx.$queryRaw<
        { digest: string; expiresAt: Date; attempts: number }[]
      >`
        SELECT "digest", "expiresAt", "attempts" FROM "PasswordResetCode"
        WHERE "email" = ${email} FOR UPDATE
      `;
      if (
        !challenge ||
        challenge.expiresAt <= now ||
        challenge.attempts >= MAX_ATTEMPTS
      ) {
        return { status: 'invalid' } as const;
      }
      if (
        !timingSafeEqual(
          Buffer.from(challenge.digest, 'hex'),
          Buffer.from(digest, 'hex'),
        )
      ) {
        await tx.passwordResetCode.update({
          where: { email },
          data: { attempts: { increment: 1 } },
        });
        return { status: 'invalid' } as const;
      }

      const user = await tx.user.findUnique({
        where: { email },
        select: { id: true, deletedAt: true },
      });
      if (!user || user.deletedAt) {
        return { status: 'invalid' } as const;
      }

      await tx.passwordResetCode.update({
        where: { email },
        data: { expiresAt: new Date(0) },
      });
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          passwordChangedAt: now,
          sessionVersion: { increment: 1 },
        },
      });
      await tx.webSession.deleteMany({ where: { userId: user.id } });
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });

      return { status: 'updated', userId: user.id } as const;
    });

    if (outcome.status !== 'updated') {
      throw new ApiException(
        400,
        'INVALID_RESET_CODE',
        'The reset code is invalid or expired. Check it or request a new code.',
      );
    }

    await this.cache?.deleteDirect(authUserCacheKey(outcome.userId));
    this.logger.log(
      JSON.stringify({ event: 'password_reset_completed', userId: outcome.userId }),
    );
    return { updated: true };
  }
}
