import {
  Body,
  Controller,
  Delete,
  Get,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  IsISO8601,
  Matches,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { AdminGuard } from '../auth/admin.guard.js';
import type { AuthUser } from '../auth/auth-user.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { activeReservationOverlap } from '../common/active-reservation-overlap.js';
import { ApiException } from '../common/api-exception.js';
import { validateBookingWindow } from '../common/booking-policy.js';
import {
  blockOverlap,
  issueWaitlistOffers,
  offerOverlap,
  overlapWindow,
  waitlistEnabled,
} from '../common/room-workflows.js';
import { parseTimeRange } from '../common/time-range.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CacheService } from '../redis/cache.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';

class SlotDto {
  @IsISO8601({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/i, {
    message: 'Use an explicit time zone offset.',
  })
  startsAt!: string;

  @IsISO8601({ strict: true })
  @Matches(/(?:Z|[+-]\d{2}:\d{2})$/i, {
    message: 'Use an explicit time zone offset.',
  })
  endsAt!: string;
}

class BlockDto extends SlotDto {
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  reason!: string;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class RoomWorkflowsController {
  constructor(
    private readonly db: PrismaService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private notifyWaitlistOffers(offeredIds: string[]) {
    if (!this.notifications || !offeredIds.length) return;
    for (const entryId of offeredIds) {
      void this.notifications.waitlistOffer(entryId).catch(() => undefined);
    }
  }

  private unreadCacheKey(userId: string) {
    return `inbox:unread:${userId}`;
  }

  @Get('inbox/unread-count')
  async unreadCount(@CurrentUser() user: AuthUser) {
    const key = this.unreadCacheKey(user.userId);
    const cached = await this.cache?.getDirect<{ unread: number }>(key);
    if (cached && typeof cached.unread === 'number') {
      return cached;
    }
    const unread = await this.db.inboxNotification.count({
      where: { userId: user.userId, readAt: null },
    });
    const result = { unread };
    await this.cache?.setDirect(key, result, 30);
    return result;
  }

  @Get('inbox')
  async inbox(@CurrentUser() user: AuthUser, @Query('cursor') cursor?: string) {
    const anchor = cursor
      ? await this.db.inboxNotification.findFirst({
          where: { id: cursor, userId: user.userId },
        })
      : null;
    if (cursor && !anchor)
      throw new ApiException(
        400,
        'INVALID_CURSOR',
        'Invalid notification cursor.',
      );
    const [rows, unread] = await Promise.all([
      this.db.inboxNotification.findMany({
        where: {
          userId: user.userId,
          ...(anchor
            ? {
                OR: [
                  { createdAt: { lt: anchor.createdAt } },
                  { createdAt: anchor.createdAt, id: { lt: anchor.id } },
                ],
              }
            : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 31,
        select: {
          id: true,
          kind: true,
          targetId: true,
          createdAt: true,
          readAt: true,
        },
      }),
      this.db.inboxNotification.count({
        where: { userId: user.userId, readAt: null },
      }),
    ]);
    const items = rows.slice(0, 30);
    const reservationIds = [
      ...new Set(
        items
          .filter((item) => item.kind !== 'WAITLIST_OFFER')
          .map((item) => item.targetId),
      ),
    ];
    const waitlistIds = [
      ...new Set(
        items
          .filter((item) => item.kind === 'WAITLIST_OFFER')
          .map((item) => item.targetId),
      ),
    ];
    const [reservations, waitlistEntries] = await Promise.all([
      reservationIds.length && this.db.reservation?.findMany
        ? this.db.reservation.findMany({
            where: { id: { in: reservationIds }, userId: user.userId },
            select: {
              id: true,
              startsAt: true,
              endsAt: true,
              room: { select: { code: true, name: true } },
            },
          })
        : Promise.resolve([]),
      waitlistIds.length && this.db.waitlistEntry?.findMany
        ? this.db.waitlistEntry.findMany({
            where: { id: { in: waitlistIds }, userId: user.userId },
            select: {
              id: true,
              startsAt: true,
              endsAt: true,
              offerExpiresAt: true,
              room: { select: { code: true, name: true } },
            },
          })
        : Promise.resolve([]),
    ]);
    const reservationMap = new Map(reservations.map((r) => [r.id, r]));
    const waitlistMap = new Map(waitlistEntries.map((w) => [w.id, w]));
    await this.cache?.setDirect(this.unreadCacheKey(user.userId), { unread }, 30);
    return {
      items: items.map((item) => {
        if (item.kind === 'WAITLIST_OFFER') {
          const entry = waitlistMap.get(item.targetId);
          return {
            ...item,
            ...(entry
              ? {
                  context: {
                    roomCode: entry.room.code,
                    roomName: entry.room.name,
                    startsAt: entry.startsAt.toISOString(),
                    endsAt: entry.endsAt.toISOString(),
                    offerExpiresAt: entry.offerExpiresAt?.toISOString() ?? null,
                  },
                }
              : {}),
          };
        }
        const booking = reservationMap.get(item.targetId);
        return {
          ...item,
          ...(booking
            ? {
                context: {
                  roomCode: booking.room.code,
                  roomName: booking.room.name,
                  startsAt: booking.startsAt.toISOString(),
                  endsAt: booking.endsAt.toISOString(),
                },
              }
            : {}),
        };
      }),
      unread,
      nextCursor: rows.length > 30 ? items[29].id : null,
    };
  }

  @Patch('inbox/read-all')
  async readAll(@CurrentUser() user: AuthUser) {
    await this.db.inboxNotification.updateMany({
      where: { userId: user.userId, readAt: null },
      data: { readAt: new Date() },
    });
    await this.cache?.setDirect(
      this.unreadCacheKey(user.userId),
      { unread: 0 },
      30,
    );
    return { ok: true };
  }

  @Patch('inbox/:id/read')
  async read(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.db.inboxNotification.updateMany({
      where: { userId: user.userId, id, readAt: null },
      data: { readAt: new Date() },
    });
    await this.cache?.deleteDirect(this.unreadCacheKey(user.userId));
    return { ok: true };
  }

  private student(user: AuthUser) {
    if (user.role !== 'STUDENT')
      throw new ApiException(
        403,
        'STUDENT_REQUIRED',
        'Student access required.',
      );
  }

  @Get('waitlist')
  async waitlist(@CurrentUser() user: AuthUser) {
    this.student(user);
    const rows = await this.db.waitlistEntry.findMany({
      where: { userId: user.userId },
      include: { room: { select: { id: true, name: true, code: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    const now = new Date();
    return {
      enabled: waitlistEnabled(),
      items: rows.map((row) => ({
        ...row,
        state: row.reservationId
          ? 'CLAIMED'
          : row.withdrawnAt
            ? 'WITHDRAWN'
            : row.startsAt <= now ||
                (row.offerExpiresAt && row.offerExpiresAt <= now)
              ? 'EXPIRED'
              : row.offerExpiresAt
                ? 'OFFERED'
                : 'QUEUED',
      })),
    };
  }

  @Post('rooms/:roomId/waitlist')
  async join(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Body() input: SlotDto,
  ) {
    this.student(user);
    if (!waitlistEnabled())
      throw new ApiException(
        503,
        'WAITLIST_DISABLED',
        'The waitlist is temporarily unavailable.',
      );
    const { startsAt, endsAt } = parseTimeRange(input.startsAt, input.endsAt);
    validateBookingWindow(startsAt, endsAt);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE`;
      const room = await tx.room.findUnique({
        where: { id: roomId },
        select: { status: true },
      });
      if (room?.status !== 'ACTIVE')
        throw new ApiException(
          409,
          'ROOM_UNAVAILABLE',
          'This room is unavailable.',
        );
      const now = new Date();
      validateBookingWindow(startsAt, endsAt, +now);
      const slot = { roomId, startsAt, endsAt };
      const existing = await tx.waitlistEntry.findFirst({
        where: {
          ...slot,
          userId: user.userId,
          withdrawnAt: null,
          reservationId: null,
          OR: [{ offerExpiresAt: null }, { offerExpiresAt: { gt: now } }],
        },
      });
      if (existing) return existing;
      const [bookings, offers] = await Promise.all([
        tx.reservation.count({
          where: {
            roomId,
            userId: { not: user.userId },
            ...activeReservationOverlap(startsAt, endsAt),
          },
        }),
        tx.waitlistEntry.count({
          where: { roomId, ...offerOverlap(startsAt, endsAt) },
        }),
      ]);
      if (!bookings && !offers) {
        throw new ApiException(
          409,
          'WAITLIST_NOT_NEEDED',
          'Join the waitlist for an occupied reservation slot.',
        );
      }
      return tx.waitlistEntry.create({
        data: { ...slot, userId: user.userId },
      });
    });
  }

  @Delete('waitlist/:id')
  async leave(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    this.student(user);
    const offeredIds = await this.db.$transaction(async (tx) => {
      const entry = await tx.waitlistEntry.findFirst({
        where: { id, userId: user.userId },
      });
      if (!entry) return [];
      await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${entry.roomId} FOR UPDATE`;
      await tx.waitlistEntry.updateMany({
        where: {
          id,
          userId: user.userId,
          reservationId: null,
          withdrawnAt: null,
        },
        data: { withdrawnAt: new Date() },
      });
      return issueWaitlistOffers(tx, entry.roomId);
    });
    this.notifyWaitlistOffers(offeredIds);
    return { ok: true };
  }

  @Get('rooms/:roomId/blocks')
  @UseGuards(AdminGuard)
  blocks(@Param('roomId') roomId: string) {
    return this.db.roomBlock.findMany({
      where: { roomId, cancelledAt: null, endsAt: { gt: new Date() } },
      orderBy: { startsAt: 'asc' },
    });
  }

  private async conflicts(
    tx: import('../generated/prisma/client.js').Prisma.TransactionClient,
    roomId: string,
    startsAt: Date,
    endsAt: Date,
    ignore?: string,
  ) {
    const overlap = { roomId, ...overlapWindow(startsAt, endsAt) };
    const select = { id: true, startsAt: true, endsAt: true };
    const [classes, reservations, blocks, offers] = await Promise.all([
      tx.classSchedule.findMany({ where: overlap, select }),
      tx.reservation.findMany({
        where: { roomId, ...activeReservationOverlap(startsAt, endsAt) },
        select,
      }),
      tx.roomBlock.findMany({
        where: {
          roomId,
          ...blockOverlap(startsAt, endsAt),
          ...(ignore && { id: { not: ignore } }),
        },
        select,
      }),
      tx.waitlistEntry.findMany({
        where: { roomId, ...offerOverlap(startsAt, endsAt) },
        select,
      }),
    ]);
    return { classes, reservations, blocks, offers };
  }

  @Post('rooms/:roomId/blocks/preview')
  @UseGuards(AdminGuard)
  preview(
    @Param('roomId') roomId: string,
    @Body() input: SlotDto,
    @Query('ignore') ignore?: string,
  ) {
    const { startsAt, endsAt } = parseTimeRange(input.startsAt, input.endsAt);
    return this.conflicts(this.db, roomId, startsAt, endsAt, ignore);
  }

  private async saveBlock(
    user: AuthUser,
    roomId: string,
    input: BlockDto,
    id?: string,
  ) {
    const { startsAt, endsAt } = parseTimeRange(input.startsAt, input.endsAt);
    const reason = input.reason.trim();
    if (!reason || endsAt <= new Date())
      throw new ApiException(
        400,
        'INVALID_ROOM_BLOCK',
        'Enter a reason and a future end time.',
      );
    const saved = await this.db.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        unknown[]
      >`SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE`;
      if (!locked.length)
        throw new ApiException(404, 'ROOM_NOT_FOUND', 'Room not found.');
      if (
        id &&
        !(await tx.roomBlock.findFirst({
          where: { id, roomId, cancelledAt: null },
        }))
      ) {
        throw new ApiException(
          404,
          'ROOM_BLOCK_NOT_FOUND',
          'Room block not found.',
        );
      }
      const conflicts = await this.conflicts(tx, roomId, startsAt, endsAt, id);
      if (Object.values(conflicts).some((items) => items.length)) {
        throw new ApiException(
          409,
          'ROOM_BLOCK_CONFLICT',
          'Resolve the overlapping bookings, classes, or holds before saving.',
          conflicts,
        );
      }
      const data = { startsAt, endsAt, reason };
      if (id) return tx.roomBlock.update({ where: { id }, data });
      return tx.roomBlock.create({
        data: { ...data, roomId, creatorId: user.userId },
      });
    });
    await this.cache?.bumpVersion('availability');
    return saved;
  }

  @Post('rooms/:roomId/blocks')
  @UseGuards(AdminGuard)
  create(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Body() input: BlockDto,
  ) {
    return this.saveBlock(user, roomId, input);
  }

  @Patch('rooms/:roomId/blocks/:id')
  @UseGuards(AdminGuard)
  update(
    @CurrentUser() user: AuthUser,
    @Param('roomId') roomId: string,
    @Param('id') id: string,
    @Body() input: BlockDto,
  ) {
    return this.saveBlock(user, roomId, input, id);
  }

  @Delete('rooms/:roomId/blocks/:id')
  @UseGuards(AdminGuard)
  async cancel(@Param('roomId') roomId: string, @Param('id') id: string) {
    const offeredIds = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE`;
      await tx.roomBlock.updateMany({
        where: { id, roomId, cancelledAt: null },
        data: { cancelledAt: new Date() },
      });
      return issueWaitlistOffers(tx, roomId);
    });
    await this.cache?.bumpVersion('availability');
    this.notifyWaitlistOffers(offeredIds);
    return { ok: true };
  }
}
