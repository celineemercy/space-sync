import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';
import { ApiException } from '../common/api-exception.js';
import { parseAllowedEmailDomains } from '../config/environment.js';
import { PrismaService } from '../prisma/prisma.service.js';

const CODE_LIFETIME_MS = 10 * 60_000;
const RESEND_DELAY_MS = 60_000;
const SEND_WINDOW_MS = 60 * 60_000;
const MAX_SENDS_PER_WINDOW = 5;
const MAX_ATTEMPTS = 5;

@Injectable()
export class StudentRegistrationService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(StudentRegistrationService.name);
  private readonly secret: string | undefined;
  private readonly sender: string | undefined;
  private readonly mailer:
    ReturnType<typeof nodemailer.createTransport> | undefined;
  private cleanupTimer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.secret = config.get<string>('REGISTRATION_CODE_SECRET');
    this.sender = config.get<string>('REGISTRATION_EMAIL_FROM');
    const url = config.get<string>('REGISTRATION_SMTP_URL');
    if (
      url &&
      this.secret &&
      this.sender &&
      parseAllowedEmailDomains(config.get<string>('ALLOWED_EMAIL_DOMAINS'))
        .length
    ) {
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
        DELETE FROM "StudentRegistrationCode" WHERE "email" IN (
          SELECT "email" FROM "StudentRegistrationCode" WHERE "windowStartedAt" <= ${cutoff}
          ORDER BY "windowStartedAt" LIMIT 500 FOR UPDATE SKIP LOCKED
        )
      `.catch(() =>
        this.logger.warn('Expired student registration code cleanup failed.'),
      );
    }, 60_000);
    this.cleanupTimer.unref();
  }

  onModuleDestroy() {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    this.mailer?.close();
  }

  private assertAvailable() {
    if (!this.mailer || !this.secret || !this.sender) {
      throw new ApiException(
        503,
        'REGISTRATION_UNAVAILABLE',
        'Student registration is temporarily unavailable.',
      );
    }
    return { mailer: this.mailer, secret: this.secret, sender: this.sender };
  }

  private digest(secret: string, email: string, code: string) {
    return createHmac('sha256', secret)
      .update(email)
      .update(':')
      .update(code)
      .digest('hex');
  }

  async requestCode(email: string) {
    const { mailer, secret, sender } = this.assertAvailable();
    const existingUser = await this.prisma.user?.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existingUser) {
      return { accepted: true, resendAfterSeconds: RESEND_DELAY_MS / 1000 };
    }
    const code = randomInt(1_000_000).toString().padStart(6, '0');
    const digest = this.digest(secret, email, code);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CODE_LIFETIME_MS);
    const cooldown = new Date(now.getTime() - RESEND_DELAY_MS);
    const windowCutoff = new Date(now.getTime() - SEND_WINDOW_MS);
    const changed = await this.prisma.$executeRaw`
      INSERT INTO "StudentRegistrationCode" ("email", "digest", "sentAt", "expiresAt", "windowStartedAt")
      VALUES (${email}, ${digest}, ${now}, ${expiresAt}, ${now})
      ON CONFLICT ("email") DO UPDATE
      SET "digest" = EXCLUDED."digest", "sentAt" = EXCLUDED."sentAt",
          "expiresAt" = EXCLUDED."expiresAt", "attempts" = 0,
          "windowStartedAt" = CASE WHEN "StudentRegistrationCode"."windowStartedAt" <= ${windowCutoff}
            THEN EXCLUDED."windowStartedAt" ELSE "StudentRegistrationCode"."windowStartedAt" END,
          "sentCount" = CASE WHEN "StudentRegistrationCode"."windowStartedAt" <= ${windowCutoff}
            THEN 1 ELSE "StudentRegistrationCode"."sentCount" + 1 END
      WHERE "StudentRegistrationCode"."sentAt" <= ${cooldown}
        AND "StudentRegistrationCode"."digest" <> EXCLUDED."digest"
        AND ("StudentRegistrationCode"."windowStartedAt" <= ${windowCutoff}
             OR "StudentRegistrationCode"."sentCount" < ${MAX_SENDS_PER_WINDOW})
    `;
    if (changed) {
      try {
        await mailer.sendMail({
          from: sender,
          to: email,
          subject: 'Space Sync verification code / Kode verifikasi',
          text: `Space Sync verification code: ${code}\nThis code expires in 10 minutes.\n\nKode verifikasi Space Sync: ${code}\nKode berlaku selama 10 menit.`,
        });
        this.logger.log(JSON.stringify({ event: 'registration_smtp', outcome: 'accepted', timestamp: new Date().toISOString() }));
      } catch {
        this.logger.warn(JSON.stringify({ event: 'registration_smtp', outcome: 'failed', timestamp: new Date().toISOString() }));
      }
    }
    return { accepted: true, resendAfterSeconds: RESEND_DELAY_MS / 1000 };
  }

  async createAccount(
    email: string,
    code: string,
    hashPassword: () => Promise<string>,
  ) {
    const { secret } = this.assertAvailable();
    const digest = this.digest(secret, email, code);
    const result = await this.prisma.$transaction(async (tx) => {
      const [challenge] = await tx.$queryRaw<
        { digest: string; expiresAt: Date; attempts: number }[]
      >`
        SELECT "digest", "expiresAt", "attempts" FROM "StudentRegistrationCode"
        WHERE "email" = ${email} FOR UPDATE
      `;
      if (
        !challenge ||
        challenge.expiresAt <= new Date() ||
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
        await tx.studentRegistrationCode.update({
          where: { email },
          data: { attempts: { increment: 1 } },
        });
        return { status: 'invalid' } as const;
      }

      await tx.studentRegistrationCode.update({
        where: { email },
        data: { expiresAt: new Date(0) },
      });
      const accounts = await tx.user.createManyAndReturn({
        data: [{ email, passwordHash: await hashPassword(), role: 'STUDENT' }],
        skipDuplicates: true,
        select: { id: true, email: true, role: true, sessionVersion: true },
      });
      const [account] = accounts;
      return account
        ? ({ status: 'created', account } as const)
        : ({ status: 'duplicate' } as const);
    });
    if (result.status === 'invalid') {
      throw new ApiException(
        400,
        'INVALID_REGISTRATION_CODE',
        'The code is invalid or expired. Check it or request a new code.',
      );
    }
    if (result.status === 'duplicate') {
      throw new ApiException(
        409,
        'EMAIL_IN_USE',
        'An account with this email already exists. Please sign in.',
      );
    }
    this.logger.log('Student registration completed.');
    return result.account;
  }
}
