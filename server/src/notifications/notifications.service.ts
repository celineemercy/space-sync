import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service.js';
import { ApiException } from '../common/api-exception.js';
import { campusTimeZone } from '../common/campus-date.js';
import type { AuthUser } from '../auth/auth-user.js';
import { PushQueueService, type PushJobData } from '../jobs/jobs.module.js';

type Receipt = { status?: string; id?: string; details?: { error?: string } };
type Registration = { userId: string; token: string; expiresAt: Date };

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
function getDateFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = dateFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
    dateFormatters.set(timeZone, formatter);
  }
  return formatter;
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readonly sleepResolvers = new Set<() => void>();
  private stopped = false;
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly pushQueue?: PushQueueService,
  ) {}

  onModuleInit() {
    this.pushQueue?.registerHandler((job) => this.handleQueuedJob(job));
  }

  private async handleQueuedJob(job: PushJobData) {
    if (job.type === 'decision') {
      await this.deliverDecision(job.reservationId, job.changeTitle);
    } else if (job.type === 'waitlist_offer') {
      await this.deliverWaitlistOffer(job.waitlistEntryId);
    } else if (job.type === 'check_receipt') {
      await this.checkReceipt(
        job.ticketId,
        {
          userId: job.userId,
          token: job.token,
          expiresAt: new Date(job.expiresAtIso),
        },
        job.attempt,
      );
    }
  }

  private scheduleReceiptCheck(
    ticketId: string,
    registration: Registration,
    delayMs: number,
    attempt = 0,
  ) {
    if (this.pushQueue?.enabled) {
      void this.pushQueue
        .enqueue(
          {
            type: 'check_receipt',
            ticketId,
            userId: registration.userId,
            token: registration.token,
            expiresAtIso: registration.expiresAt.toISOString(),
            attempt,
          },
          { delayMs },
        )
        .then((queued) => {
          if (!queued) {
            this.later(() => {
              void this.checkReceipt(ticketId, registration, attempt);
            }, delayMs);
          }
        });
      return;
    }
    this.later(() => {
      void this.checkReceipt(ticketId, registration, attempt);
    }, delayMs);
  }

  private expiration(user: AuthUser) {
    if (!user.expiresAt || user.expiresAt * 1000 <= Date.now()) throw new ApiException(401, 'UNAUTHORIZED', 'Sign in again to register notifications.');
    return new Date(user.expiresAt * 1000);
  }

  async register(user: AuthUser, token: string) {
    const expiresAt = this.expiration(user);
    try {
    await this.prisma.$transaction(async (tx) => {
      // Serialize claims for the same device token across accounts.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${token}, 0))`;
      await tx.user.updateMany({ where: { pushToken: token, id: { not: user.userId } }, data: { pushToken: null, pushTokenExpiresAt: null } });
      await tx.user.update({ where: { id: user.userId }, data: { pushToken: token, pushTokenExpiresAt: expiresAt } });
    });
    } catch { throw new ApiException(503, 'PUSH_REGISTRATION_FAILED', 'Unable to register notifications. Try again.'); }
    return { registered: true };
  }

  async remove(user: AuthUser, token: string) {
    const expiresAt = this.expiration(user);
    try {
      await this.prisma.user.updateMany({ where: { id: user.userId, pushToken: token, pushTokenExpiresAt: { lte: expiresAt } }, data: { pushToken: null, pushTokenExpiresAt: null } });
    } catch { throw new ApiException(503, 'PUSH_REGISTRATION_FAILED', 'Unable to update notifications. Try again.'); }
    return { registered: false };
  }

  private async current(registration: Registration) {
    const user = await this.prisma.user.findUnique({ where: { id: registration.userId }, select: { pushToken: true, pushTokenExpiresAt: true } });
    return user?.pushToken === registration.token && user.pushTokenExpiresAt?.getTime() === registration.expiresAt.getTime() && user.pushTokenExpiresAt.getTime() > Date.now();
  }

  private async clear(registration: Registration) {
    await this.prisma.user.updateMany({ where: { id: registration.userId, pushToken: registration.token, pushTokenExpiresAt: registration.expiresAt }, data: { pushToken: null, pushTokenExpiresAt: null } });
  }

  private later(work: () => void, delay: number) {
    const timer = setTimeout(() => { this.timers.delete(timer); if (!this.stopped) work(); }, delay);
    timer.unref?.();
    this.timers.add(timer);
  }

  private sleep(delay: number): Promise<void> {
    if (this.stopped) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        this.sleepResolvers.delete(done);
        resolve();
      };
      this.sleepResolvers.add(done);
      this.later(done, delay);
    });
  }

  private async request(path: 'send' | 'getReceipts', body: unknown) {
    const expoToken =
      this.config?.get<string>('EXPO_ACCESS_TOKEN') ??
      process.env.EXPO_ACCESS_TOKEN;
    const response = await fetch(`https://exp.host/--/api/v2/push/${path}`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(expoToken ? { Authorization: `Bearer ${expoToken}` } : {}) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw Object.assign(new Error('Expo request failed'), { retryable: response.status === 429 || response.status >= 500 });
    return response.json() as Promise<{ data?: Receipt | Receipt[] | Record<string, Receipt> }>;
  }

  private async checkReceipt(id: string, registration: Registration, attempt = 0) {
    try {
      const result = await this.request('getReceipts', { ids: [id] });
      const receipt = (result.data as Record<string, Receipt> | undefined)?.[id];
      if (receipt?.details?.error === 'DeviceNotRegistered') await this.clear(registration);
      else if (receipt?.status !== 'ok') {
        this.logger.warn('Decision push receipt unavailable or rejected.');
        if (!receipt && attempt === 0) this.scheduleReceiptCheck(id, registration, 5 * 60_000, 1);
      }
    } catch {
      this.logger.warn('Decision push receipt request failed.');
      if (attempt === 0) this.scheduleReceiptCheck(id, registration, 5 * 60_000, 1);
    }
  }

  async decision(reservationId: string, changeTitle?: string) {
    if (this.pushQueue?.enabled) {
      const queued = await this.pushQueue.enqueue({
        type: 'decision',
        reservationId,
        ...(changeTitle ? { changeTitle } : {}),
      });
      if (queued) return;
    }
    return this.deliverDecision(reservationId, changeTitle);
  }

  private async deliverDecision(reservationId: string, changeTitle?: string) {
    const reservation = await this.prisma.reservation.findUnique({ where: { id: reservationId }, select: {
      userId: true, startsAt: true, endsAt: true, status: true,
      room: { select: { code: true, name: true } }, user: { select: { pushToken: true, pushTokenExpiresAt: true } },
    } });
    if (!reservation || !['CONFIRMED', 'REJECTED'].includes(reservation.status) || !reservation.user.pushToken || !reservation.user.pushTokenExpiresAt || reservation.user.pushTokenExpiresAt.getTime() <= Date.now()) return;
    const registration = { userId: reservation.userId, token: reservation.user.pushToken, expiresAt: reservation.user.pushTokenExpiresAt };
    const timeZone = campusTimeZone();
    const format = getDateFormatter(timeZone);
    const tzLabel = timeZone === 'Asia/Jakarta' ? 'WIB' : timeZone;
    const payload = {
      to: registration.token, sound: 'default', channelId: 'reservation-decisions',
      title: `${changeTitle ?? (reservation.status === 'CONFIRMED' ? 'Approved' : 'Rejected')}: ${reservation.room.code}`,
      body: `${reservation.room.name.slice(0, 160)} · ${format.format(reservation.startsAt)}–${format.format(reservation.endsAt)} ${tzLabel} · ${reservation.status}`,
      data: { reservationId, status: reservation.status },
    };
    for (let attempt = 0; attempt < 3 && !this.stopped; attempt++) {
      if (!await this.current(registration)) return;
      try {
        const response = await this.request('send', payload);
        const ticket = (Array.isArray(response.data) ? response.data[0] : response.data) as Receipt | undefined;
        if (ticket?.details?.error === 'DeviceNotRegistered') { await this.clear(registration); return; }
        if (ticket?.status === 'ok' && ticket.id) {
          this.scheduleReceiptCheck(ticket.id, registration, 15 * 60_000, 0);
          return;
        }
        if (ticket?.details?.error !== 'MessageRateExceeded') { this.logger.warn('Decision push ticket rejected.'); return; }
      } catch (error) {
        if ((error as { retryable?: boolean }).retryable === false) { this.logger.warn('Decision push request rejected.'); return; }
      }
      if (attempt < 2) await this.sleep(1000 * 2 ** attempt);
    }
    this.logger.warn('Decision push delivery attempts exhausted.');
  }

  async waitlistOffer(waitlistEntryId: string) {
    if (this.pushQueue?.enabled) {
      const queued = await this.pushQueue.enqueue({
        type: 'waitlist_offer',
        waitlistEntryId,
      });
      if (queued) return;
    }
    return this.deliverWaitlistOffer(waitlistEntryId);
  }

  private async deliverWaitlistOffer(waitlistEntryId: string) {
    if (!this.prisma.waitlistEntry?.findUnique) return;
    const entry = await this.prisma.waitlistEntry.findUnique({
      where: { id: waitlistEntryId },
      select: {
        id: true,
        userId: true,
        startsAt: true,
        endsAt: true,
        offerExpiresAt: true,
        withdrawnAt: true,
        reservationId: true,
        room: { select: { code: true, name: true } },
        user: { select: { pushToken: true, pushTokenExpiresAt: true } },
      },
    });
    if (
      !entry ||
      entry.withdrawnAt ||
      entry.reservationId ||
      !entry.offerExpiresAt ||
      entry.offerExpiresAt.getTime() <= Date.now() ||
      !entry.user.pushToken ||
      !entry.user.pushTokenExpiresAt ||
      entry.user.pushTokenExpiresAt.getTime() <= Date.now()
    ) {
      return;
    }
    const registration = {
      userId: entry.userId,
      token: entry.user.pushToken,
      expiresAt: entry.user.pushTokenExpiresAt,
    };
    const timeZone = campusTimeZone();
    const format = getDateFormatter(timeZone);
    const tzLabel = timeZone === 'Asia/Jakarta' ? 'WIB' : timeZone;
    const payload = {
      to: registration.token,
      sound: 'default',
      channelId: 'reservation-decisions',
      title: `Waitlist slot available: ${entry.room.code}`,
      body: `${entry.room.name.slice(0, 140)} · ${format.format(entry.startsAt)}–${format.format(entry.endsAt)} ${tzLabel} · Claim within 10 min`,
      data: { waitlistEntryId: entry.id, kind: 'WAITLIST_OFFER' },
    };
    for (let attempt = 0; attempt < 3 && !this.stopped; attempt++) {
      if (!(await this.current(registration))) return;
      try {
        const response = await this.request('send', payload);
        const ticket = (Array.isArray(response.data) ? response.data[0] : response.data) as Receipt | undefined;
        if (ticket?.details?.error === 'DeviceNotRegistered') {
          await this.clear(registration);
          return;
        }
        if (ticket?.status === 'ok' && ticket.id) {
          this.scheduleReceiptCheck(ticket.id, registration, 15 * 60_000, 0);
          return;
        }
        if (ticket?.details?.error !== 'MessageRateExceeded') {
          this.logger.warn('Waitlist offer push ticket rejected.');
          return;
        }
      } catch (error) {
        if ((error as { retryable?: boolean }).retryable === false) {
          this.logger.warn('Waitlist offer push request rejected.');
          return;
        }
      }
      if (attempt < 2) await this.sleep(1000 * 2 ** attempt);
    }
    this.logger.warn('Waitlist offer push delivery attempts exhausted.');
  }

  onModuleDestroy() {
    this.stopped = true;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    for (const resolve of this.sleepResolvers) resolve();
    this.sleepResolvers.clear();
  }
}
