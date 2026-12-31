import { issueWaitlistOffers, reservedByWorkflow, waitlistEnabled, notify } from '../common/room-workflows.js';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import { verifyCheckInToken } from '../common/check-in-token.js';
import { ApiException } from '../common/api-exception.js';
import {
  CHECK_IN_EARLY_MS,
  CHECK_IN_GRACE_MS,
  computePendingExpiresAt,
  isWithinCheckInWindow,
  MAX_PENDING_PER_STUDENT,
  validateBookingWindow,
} from '../common/booking-policy.js';
import { parseTimeRange } from '../common/time-range.js';
import { activeReservationOverlap } from '../common/active-reservation-overlap.js';
import { ReservationStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateReservationDto } from './dto/create-reservation.dto.js';
import type { ListReservationsPagedDto } from './dto/list-reservations-paged.dto.js';
import type { AuthUser } from '../auth/auth-user.js';
import { ChangesService } from './changes.service.js';
import { DocumentsService } from './documents.service.js';
import { reservationWithRoom, toReservationDto } from './reservation.mapper.js';
import { campusDay, campusWeek, CAMPUS_TIME_ZONE } from '../common/campus-date.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { CacheService } from '../redis/cache.service.js';
import { RedisService } from '../redis/redis.service.js';
import { RoomImagesService } from '../rooms/room-images.service.js';
import { AuditLogService } from '../audit/audit-log.module.js';

const MAINTENANCE_LOCK_KEY = 'lock:reservation-maintenance';
const MAINTENANCE_LOCK_TTL_MS = 55_000;
const RELEASE_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

@Injectable()
export class ReservationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ReservationsService.name);
  private maintenance?: ReturnType<typeof setInterval>;
  private maintenanceRunning = false;
  constructor(
    private readonly prisma: PrismaService,
    private readonly documents: DocumentsService,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly changes?: ChangesService,
    @Optional() private readonly roomImages?: RoomImagesService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly audit?: AuditLogService,
  ) {}

  onModuleInit() {
    void this.maintain().catch(() => this.logger.error('Reservation maintenance failed.'));
    this.maintenance = setInterval(() => {
      void this.maintain().catch(() => this.logger.error('Reservation maintenance failed.'));
    }, 60_000);
    this.maintenance.unref?.();
  }

  onModuleDestroy() {
    if (this.maintenance) clearInterval(this.maintenance);
  }

  private notifyWaitlistOffers(offeredIds: string[]) {
    if (!this.notifications?.waitlistOffer || !offeredIds.length) return;
    for (const entryId of offeredIds) {
      void this.notifications
        .waitlistOffer(entryId)
        .catch(() => this.logger.warn('Waitlist offer push failed.'));
    }
  }

  private async maintain() {
    if (this.maintenanceRunning) return;
    this.maintenanceRunning = true;
    const lockToken = randomUUID();
    const redisClient = this.redis?.client;
    let redisLockAcquired = false;
    try {
      if (redisClient) {
        try {
          const locked = await redisClient.set(
            MAINTENANCE_LOCK_KEY,
            lockToken,
            'PX',
            MAINTENANCE_LOCK_TTL_MS,
            'NX',
          );
          if (locked !== 'OK') return;
          redisLockAcquired = true;
        } catch {
          this.logger.warn('Reservation maintenance skipped because Redis lock was unavailable.');
          return;
        }
      }
      await this.changes?.expire();
      const expiredPending = await this.expirePending();
      const releasedNoShows = await this.releaseNoShows();
      if (expiredPending > 0 || releasedNoShows > 0) {
        await this.cache?.bumpVersion('availability');
      }
      if (waitlistEnabled()) {
        const rooms = await this.prisma.waitlistEntry.findMany({
          where: { startsAt: { gt: new Date() }, withdrawnAt: null, offerExpiresAt: null, reservationId: null },
          distinct: ['roomId'], select: { roomId: true },
        });
        for (const { roomId } of rooms) {
          const offeredIds = await this.prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE`;
            return issueWaitlistOffers(tx, roomId);
          });
          this.notifyWaitlistOffers(offeredIds);
        }
      }
      const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const retentionFilter = {
        documentKey: { not: null },
        OR: [
          {
            status: { in: [ReservationStatus.REJECTED, ReservationStatus.EXPIRED] },
            decidedAt: { lt: cutoff },
          },
          {
            status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW] },
            endsAt: { lt: cutoff },
          },
        ],
      };
      const expired = await this.prisma.reservation.findMany({
        where: retentionFilter,
        select: { id: true, documentKey: true },
        take: 100,
      });
      const detached = expired.length
        ? (await this.prisma.reservation.updateMany({
            where: { AND: [retentionFilter, { OR: expired }] },
            data: { documentKey: null },
          })).count
        : 0;
      let detachedIssuePhotos = 0;
      if (
        typeof this.prisma.facilityIssue?.findMany === 'function' &&
        typeof this.prisma.facilityIssue?.updateMany === 'function'
      ) {
        const issueRetentionFilter = {
          photoKey: { not: null },
          status: { in: ['RESOLVED' as const, 'REJECTED' as const] },
          updatedAt: { lt: cutoff },
        };
        const expiredIssues = await this.prisma.facilityIssue.findMany({
          where: issueRetentionFilter,
          select: { id: true, photoKey: true },
          take: 100,
        });
        if (expiredIssues.length) {
          detachedIssuePhotos = (
            await this.prisma.facilityIssue.updateMany({
              where: {
                AND: [
                  issueRetentionFilter,
                  { id: { in: expiredIssues.map((row) => row.id) } },
                ],
              },
              data: { photoKey: null },
            })
          ).count;
        }
      }
      const removedStaging = await this.documents.cleanupStaleStaging?.() ?? 0;
      let removedOrphans = 0;
      if (typeof this.documents.cleanupOrphanedFiles === 'function') {
        try {
          const [reservations, changes, issues] = await this.prisma.$transaction(
            [
              this.prisma.reservation.findMany({
                where: { documentKey: { not: null } },
                select: { documentKey: true },
              }),
              this.prisma.reservationChangeRequest.findMany({ select: { documentKey: true } }),
              this.prisma.facilityIssue.findMany({
                where: { photoKey: { not: null } },
                select: { photoKey: true },
              }),
            ],
            { isolationLevel: 'RepeatableRead' },
          );
          const keys = new Set<string>();
          for (const row of reservations) if (row.documentKey) keys.add(row.documentKey);
          for (const row of changes) keys.add(row.documentKey);
          for (const row of issues) if (row.photoKey) keys.add(row.photoKey);
          removedOrphans = await this.documents.cleanupOrphanedFiles(keys);
        } catch {
          this.logger.warn('Reservation orphan cleanup failed.');
        }
      }
      let removedRoomImageOrphans = 0;
      if (
        typeof this.roomImages?.cleanupOrphanedFiles === 'function' &&
        this.prisma.room?.findMany
      ) {
        const [roomsWithImages, galleryImages] = await Promise.all([
          this.prisma.room.findMany({
            where: { imageKey: { not: null } },
            select: { imageKey: true },
          }),
          this.prisma.roomImage?.findMany
            ? this.prisma.roomImage.findMany({ select: { imageKey: true } })
            : Promise.resolve([]),
        ]);
        const imageKeys = new Set<string>();
        for (const row of roomsWithImages) {
          if (row.imageKey) imageKeys.add(row.imageKey);
        }
        for (const row of galleryImages) {
          if (row.imageKey) imageKeys.add(row.imageKey);
        }
        removedRoomImageOrphans =
          await this.roomImages.cleanupOrphanedFiles(imageKeys);
      }
      const nowMs = Date.now();
      let prunedRefreshTokens = 0;
      if (
        typeof this.prisma.refreshToken?.findMany === 'function' &&
        typeof this.prisma.refreshToken?.deleteMany === 'function'
      ) {
        const refreshCutoff = new Date(nowMs - 7 * 24 * 60 * 60 * 1000);
        const staleTokens = await this.prisma.refreshToken.findMany({
          where: {
            OR: [
              { expiresAt: { lt: refreshCutoff } },
              { revokedAt: { lt: refreshCutoff } },
            ],
          },
          select: { id: true },
          take: 500,
        });
        if (staleTokens.length) {
          prunedRefreshTokens = (
            await this.prisma.refreshToken.deleteMany({
              where: { id: { in: staleTokens.map((row) => row.id) } },
            })
          ).count;
        }
      }
      let prunedInboxNotifications = 0;
      if (
        typeof this.prisma.inboxNotification?.findMany === 'function' &&
        typeof this.prisma.inboxNotification?.deleteMany === 'function'
      ) {
        const readCutoff = new Date(nowMs - 30 * 24 * 60 * 60 * 1000);
        const unreadCutoff = new Date(nowMs - 90 * 24 * 60 * 60 * 1000);
        const staleInbox = await this.prisma.inboxNotification.findMany({
          where: {
            OR: [
              { readAt: { lt: readCutoff } },
              { createdAt: { lt: unreadCutoff } },
            ],
          },
          select: { id: true },
          take: 500,
        });
        if (staleInbox.length) {
          prunedInboxNotifications = (
            await this.prisma.inboxNotification.deleteMany({
              where: { id: { in: staleInbox.map((row) => row.id) } },
            })
          ).count;
        }
      }
      if (
        expiredPending > 0 ||
        releasedNoShows > 0 ||
        detached > 0 ||
        detachedIssuePhotos > 0 ||
        removedStaging > 0 ||
        removedOrphans > 0 ||
        removedRoomImageOrphans > 0 ||
        prunedRefreshTokens > 0 ||
        prunedInboxNotifications > 0
      ) {
        this.logger.log(
          JSON.stringify({
            event: 'reservation_maintenance_completed',
            expiredPending,
            releasedNoShows,
            detachedDocuments: detached,
            detachedIssuePhotos,
            removedStaging,
            removedOrphans,
            removedRoomImageOrphans,
            prunedRefreshTokens,
            prunedInboxNotifications,
            rssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
          }),
        );
      }
    } finally {
      if (redisLockAcquired && redisClient) {
        await redisClient
          .eval(RELEASE_LOCK_SCRIPT, 1, MAINTENANCE_LOCK_KEY, lockToken)
          .catch(() => {});
      }
      this.maintenanceRunning = false;
    }
  }

  private async expirePending(): Promise<number> {
    const now = new Date();
    const result = await this.prisma.reservation.updateMany({
      where: {
        status: ReservationStatus.PENDING,
        OR: [{ endsAt: { lte: now } }, { pendingExpiresAt: { lte: now } }],
      },
      data: { status: ReservationStatus.EXPIRED, decidedAt: now },
    });
    return result?.count ?? 0;
  }

  private async releaseNoShows(): Promise<number> {
    const now = new Date();
    const cutoff = new Date(now.getTime() - CHECK_IN_GRACE_MS);
    const result = await this.prisma.reservation.updateMany({
      where: {
        status: ReservationStatus.CONFIRMED,
        checkedInAt: null,
        startsAt: { lte: cutoff },
      },
      data: { status: ReservationStatus.NO_SHOW, noShowAt: now },
    });
    return result?.count ?? 0;
  }

  private student(user: AuthUser) {
    if (user.role !== 'STUDENT') {
      throw new ApiException(403, 'STUDENT_REQUIRED', 'Student access required.');
    }
  }
  private admin(user: AuthUser) {
    if (user.role !== 'ADMIN') {
      throw new ApiException(403, 'ADMIN_REQUIRED', 'Admin access required.');
    }
  }

  async create(user: AuthUser, input: CreateReservationDto, file?: Express.Multer.File) {
    const savedDocument: { current: Awaited<ReturnType<DocumentsService['save']>> | null } = {
      current: null,
    };
    try {
      this.student(user);
      const { startsAt, endsAt } = parseTimeRange(input.startsAt, input.endsAt);
      if (!input.offerId) validateBookingWindow(startsAt, endsAt);
      const validatedMime =
        !input.offerId && file ? await this.documents.validate(file) : undefined;
      const reservation = await this.prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.userId} FOR UPDATE`;
        const lockedRooms = await transaction.$queryRaw<
          Array<{
            id: string;
            status?: string;
            statusNote?: string | null;
            capacity?: number;
            requiresApproval?: boolean;
            autoApproveMaxMinutes?: number | null;
          }>
        >`
          SELECT "id", "status", "statusNote", "capacity", "requiresApproval", "autoApproveMaxMinutes" FROM "Room" WHERE "id" = ${input.roomId} FOR UPDATE
        `;
        if (!lockedRooms.length) {
          throw new ApiException(
            404,
            'ROOM_NOT_FOUND',
            'The requested room does not exist.',
          );
        }
        const offer = input.offerId
          ? await transaction.waitlistEntry.findFirst({
              where: { id: input.offerId, userId: user.userId, roomId: input.roomId, startsAt, endsAt },
              include: { reservation: { include: reservationWithRoom } },
            })
          : null;
        if (offer?.reservation) return offer.reservation;
        if (input.offerId && (!offer?.offerExpiresAt || offer.withdrawnAt || offer.offerExpiresAt <= new Date())) {
          throw new ApiException(409, 'WAITLIST_OFFER_UNAVAILABLE', 'This waitlist offer is no longer available.');
        }
        const room = lockedRooms[0];
        if (room.status && room.status !== 'ACTIVE') {
          throw new ApiException(
            409,
            'ROOM_UNAVAILABLE',
            room.statusNote?.trim() ||
              (room.status === 'MAINTENANCE'
                ? 'This room is currently under renovation and cannot be booked.'
                : 'This room is currently disabled and cannot be booked.'),
          );
        }
        if (
          input.expectedAttendees !== undefined &&
          room.capacity !== undefined &&
          input.expectedAttendees > room.capacity
        ) {
          throw new ApiException(
            400,
            'CAPACITY_EXCEEDED',
            `Expected attendees (${input.expectedAttendees}) exceeds room capacity (${room.capacity}).`,
          );
        }
        if (!offer) await issueWaitlistOffers(transaction, input.roomId);
        const now = new Date();
        validateBookingWindow(startsAt, endsAt, +now);
        const durationMinutes = Math.round(
          (endsAt.getTime() - startsAt.getTime()) / 60_000,
        );
        const autoApproved =
          room.requiresApproval === false &&
          (room.autoApproveMaxMinutes == null ||
            durationMinutes <= room.autoApproveMaxMinutes);
        if (!autoApproved) {
          const pendingCount = await transaction.reservation.count({
            where: {
              userId: user.userId,
              status: ReservationStatus.PENDING,
              pendingExpiresAt: { gt: now },
              endsAt: { gt: now },
            },
          });
          if (pendingCount >= MAX_PENDING_PER_STUDENT) {
            throw new ApiException(
              429,
              'PENDING_LIMIT',
              'You can have at most three requests awaiting approval.',
            );
          }
        }

        const [scheduleConflict, reservationConflict] = await Promise.all([
          transaction.classSchedule.count({
            where: {
              roomId: input.roomId,
              startsAt: { lt: endsAt },
              endsAt: { gt: startsAt },
            },
          }),
          transaction.reservation.count({
            where: { roomId: input.roomId, ...activeReservationOverlap(startsAt, endsAt) },
          }),
        ]);

        if (scheduleConflict || reservationConflict ||
            await reservedByWorkflow(transaction, input.roomId, startsAt, endsAt, offer?.id)) return null;

        if (!autoApproved || file) {
          const mime = validatedMime ?? (await this.documents.validate(file));
          savedDocument.current = await this.documents.save(file!, mime);
        }
        if (offer && (offer.offerExpiresAt! <= new Date() || startsAt <= new Date())) {
          throw new ApiException(409, 'WAITLIST_OFFER_UNAVAILABLE', 'This waitlist offer is no longer available.');
        }

        const created = await transaction.reservation.create({
          data: {
            userId: user.userId,
            roomId: input.roomId,
            startsAt,
            endsAt,
            status: autoApproved
              ? ReservationStatus.CONFIRMED
              : ReservationStatus.PENDING,
            ...(autoApproved
              ? { decidedAt: now, pendingExpiresAt: null }
              : { pendingExpiresAt: computePendingExpiresAt(startsAt, now.getTime()) }),
            ...(input.purpose !== undefined ? { purpose: input.purpose } : {}),
            ...(input.organization !== undefined
              ? { organization: input.organization }
              : {}),
            ...(input.expectedAttendees !== undefined
              ? { expectedAttendees: input.expectedAttendees }
              : {}),
            ...savedDocument.current,
          },
          include: reservationWithRoom,
        });
        if (offer) {
          await transaction.waitlistEntry.update({ where: { id: offer.id }, data: { reservationId: created.id } });
        }
        return created;
      });

      if (!reservation) throw new ApiException(409, 'RESERVATION_CONFLICT', 'The room is no longer available for the selected time.');
      await this.cache?.bumpVersion('availability');
      return toReservationDto(reservation);
    } catch (error) {
      if (savedDocument.current) await this.documents.remove(savedDocument.current.documentKey);
      throw error;
    } finally {
      if (file?.path) {
        await unlink(file.path).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') {
            this.logger.warn(
              JSON.stringify({ event: 'staging_unlink_failed', code: error.code }),
            );
          }
        });
      }
    }
  }

  async mine(user: AuthUser) {
    this.student(user);
    const now = new Date();
    const reservations = await this.prisma.reservation.findMany({
      where: { userId: user.userId },
      include: reservationWithRoom,
      orderBy: [{ startsAt: 'asc' }, { createdAt: 'desc' }],
      take: 200,
    });
    return reservations.map((item) =>
      toReservationDto(
        this.isExpiredPending(item, now)
          ? { ...item, status: ReservationStatus.EXPIRED }
          : item,
      ),
    );
  }

  async minePaged(user: AuthUser, query: ListReservationsPagedDto) {
    this.student(user);
    const now = new Date();
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const expiredPendingWhere = {
      status: ReservationStatus.PENDING,
      OR: [{ endsAt: { lte: now } }, { pendingExpiresAt: { lte: now } }],
    };
    const where = {
      userId: user.userId,
      ...(query.status === 'ACTIVE'
        ? { OR: [
            { status: ReservationStatus.CONFIRMED, endsAt: { gt: now }, checkedOutAt: null },
            { status: ReservationStatus.PENDING, endsAt: { gt: now }, pendingExpiresAt: { gt: now } },
          ] }
        : query.status === 'HISTORY'
        ? {
            OR: [
              { status: { notIn: [ReservationStatus.PENDING, ReservationStatus.CONFIRMED] } },
              { status: ReservationStatus.CONFIRMED, OR: [{ endsAt: { lte: now } }, { checkedOutAt: { not: null } }] },
              expiredPendingWhere,
            ],
          }
        : query.status === ReservationStatus.PENDING
          ? {
              status: ReservationStatus.PENDING,
              endsAt: { gt: now },
              pendingExpiresAt: { gt: now },
            }
          : query.status === ReservationStatus.EXPIRED
            ? {
                OR: [
                  { status: ReservationStatus.EXPIRED },
                  expiredPendingWhere,
                ],
              }
            : query.status
              ? { status: query.status as ReservationStatus }
              : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.reservation.findMany({
        where,
        include: reservationWithRoom,
        orderBy: [{ startsAt: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.reservation.count({ where }),
    ]);
    return {
      items: items.map((item) =>
        toReservationDto(
          this.isExpiredPending(item, now)
            ? { ...item, status: ReservationStatus.EXPIRED }
            : item,
        ),
      ),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
  }

  async detail(user: AuthUser, reservationId: string) {
    this.student(user);
    const item = await this.prisma.reservation.findFirst({
      where: { id: reservationId, userId: user.userId },
      include: reservationWithRoom,
    });
    if (!item) {
      throw new ApiException(404, 'RESERVATION_NOT_FOUND', 'The reservation does not exist.');
    }
    return toReservationDto(this.isExpiredPending(item, new Date())
      ? { ...item, status: ReservationStatus.EXPIRED } : item);
  }

  async cancel(user: AuthUser, reservationId: string) {
    this.student(user);
    const reservation = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
    });
    if (!reservation) {
      throw new ApiException(
        404,
        'RESERVATION_NOT_FOUND',
        'The reservation does not exist.',
      );
    }
    if (reservation.userId !== user.userId) {
      throw new ApiException(
        403,
        'RESERVATION_FORBIDDEN',
        'You cannot manage this reservation.',
      );
    }
    const now = new Date();
    if (reservation.status === ReservationStatus.CANCELLED) {
      throw new ApiException(
        409,
        'RESERVATION_ALREADY_CANCELLED',
        'The reservation is already cancelled.',
      );
    }
    if (
      reservation.status !== ReservationStatus.PENDING &&
      reservation.status !== ReservationStatus.CONFIRMED
    ) {
      throw new ApiException(
        409,
        'RESERVATION_NOT_CANCELLABLE',
        'This reservation can no longer be cancelled.',
      );
    }
    if (
      reservation.checkedOutAt || reservation.endsAt <= now ||
      (reservation.status === ReservationStatus.PENDING &&
        reservation.pendingExpiresAt !== null &&
        reservation.pendingExpiresAt <= now)
    ) {
      throw new ApiException(
        409,
        'RESERVATION_NOT_CANCELLABLE',
        'Past or expired reservations cannot be cancelled.',
      );
    }

    const runCancel = async (tx: PrismaService | import('../generated/prisma/client.js').Prisma.TransactionClient) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${reservation.roomId} FOR UPDATE`;
      }
      const result = await tx.reservation.updateMany({
        where: {
          id: reservationId,
          userId: user.userId,
          roomId: reservation.roomId,
          checkedOutAt: null,
          endsAt: { gt: now },
          OR: [
            { status: ReservationStatus.CONFIRMED },
            {
              status: ReservationStatus.PENDING,
              pendingExpiresAt: { gt: now },
            },
          ],
        },
        data: { status: ReservationStatus.CANCELLED, cancelledAt: now },
      });
      if (result.count !== 1) {
        throw new ApiException(
          409,
          'RESERVATION_NOT_CANCELLABLE',
          'This reservation can no longer be cancelled.',
        );
      }
      if (tx.reservationChangeRequest) {
        await tx.reservationChangeRequest.updateMany({
          where: { reservationId, status: 'PENDING' },
          data: { status: 'EXPIRED', decidedAt: now },
        });
      }
      const offeredIds = await issueWaitlistOffers(
        tx as import('../generated/prisma/client.js').Prisma.TransactionClient,
        reservation.roomId,
      );
      const updated = await tx.reservation.findUniqueOrThrow({
        where: { id: reservationId },
        include: reservationWithRoom,
      });
      return { updated, offeredIds };
    };

    const { updated, offeredIds } =
      typeof this.prisma.$transaction === 'function'
        ? await this.prisma.$transaction((tx) => runCancel(tx))
        : await runCancel(this.prisma);
    await this.cache?.bumpVersion('availability');
    this.notifyWaitlistOffers(offeredIds);
    return toReservationDto(updated);
  }

  async checkout(user: AuthUser, id: string) {
    this.student(user);
    const result = await this.prisma.$transaction(async (tx) => {
      const initial = await tx.reservation.findFirst({ where: { id, userId: user.userId } });
      if (!initial) throw new ApiException(404, 'RESERVATION_NOT_FOUND', 'Reservation not found.');
      await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${initial.roomId} FOR UPDATE`;
      const booking = await tx.reservation.findUniqueOrThrow({ where: { id }, include: reservationWithRoom });
      const now = new Date();
      if (booking.checkedOutAt) return { dto: toReservationDto(booking), offeredIds: [] as string[] };
      if (booking.roomId !== initial.roomId || booking.status !== 'CONFIRMED' ||
          !booking.checkedInAt || booking.endsAt <= now) {
        throw new ApiException(409, 'CHECKOUT_NOT_ALLOWED', 'Check out during your checked-in reservation.');
      }
      const changed = await tx.reservation.updateMany({
        where: { id, status: 'CONFIRMED', checkedOutAt: null },
        data: { checkedOutAt: now },
      });
      if (!changed.count) throw new ApiException(409, 'CHECKOUT_NOT_ALLOWED', 'This reservation changed.');
      await tx.reservationChangeRequest.updateMany({
        where: { reservationId: id, status: 'PENDING' },
        data: { status: 'EXPIRED', decidedAt: now },
      });
      const offeredIds = await issueWaitlistOffers(tx, booking.roomId);
      return { dto: toReservationDto({ ...booking, checkedOutAt: now }), offeredIds };
    });
    await this.cache?.bumpVersion('availability');
    this.notifyWaitlistOffers(result.offeredIds);
    return result.dto;
  }

  async checkIn(user: AuthUser, reservationId: string, roomCode: string, token?: string) {
    this.student(user);
    const reservation = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      include: reservationWithRoom,
    });
    if (!reservation) {
      throw new ApiException(
        404,
        'RESERVATION_NOT_FOUND',
        'The reservation does not exist.',
      );
    }
    if (reservation.userId !== user.userId) {
      throw new ApiException(
        403,
        'RESERVATION_FORBIDDEN',
        'You cannot check in to this reservation.',
      );
    }
    if (reservation.status !== ReservationStatus.CONFIRMED) {
      throw new ApiException(
        409,
        'CHECK_IN_NOT_ALLOWED',
        'Only confirmed reservations can be checked in.',
      );
    }
    if (reservation.checkedInAt) {
      throw new ApiException(
        409,
        'ALREADY_CHECKED_IN',
        'You have already checked in for this reservation.',
      );
    }
    if (reservation.room.code.toUpperCase() !== roomCode.trim().toUpperCase()) {
      throw new ApiException(
        400,
        'WRONG_ROOM_QR',
        `This QR code does not match room ${reservation.room.code}.`,
      );
    }
    const now = new Date();
    verifyCheckInToken(reservation.roomId, token, now.getTime());
    if (!isWithinCheckInWindow(reservation.startsAt, now.getTime(), reservation.endsAt)) {
      throw new ApiException(
        409,
        'OUTSIDE_CHECK_IN_WINDOW',
        'Check-in is open from 15 minutes before until 15 minutes after the start time.',
      );
    }

    const result = await this.prisma.reservation.updateMany({
      where: {
        id: reservationId,
        userId: user.userId,
        status: ReservationStatus.CONFIRMED,
        checkedInAt: null,
        roomId: reservation.roomId, startsAt: reservation.startsAt, endsAt: reservation.endsAt,
      },
      data: { checkedInAt: now },
    });
    if (result.count !== 1) {
      throw new ApiException(
        409,
        'ALREADY_CHECKED_IN',
        'This reservation can no longer be checked in.',
      );
    }

    const updated = await this.prisma.reservation.findUniqueOrThrow({
      where: { id: reservationId },
      include: reservationWithRoom,
    });
    await this.cache?.bumpVersion('availability');
    return toReservationDto(updated);
  }

  async checkInByRoom(user: AuthUser, roomCode: string, token?: string) {
    this.student(user);
    const normalized = roomCode.trim().toUpperCase();
    const now = new Date();
    const earliestStart = new Date(now.getTime() - CHECK_IN_GRACE_MS);
    const latestStart = new Date(now.getTime() + CHECK_IN_EARLY_MS);
    const candidate = await this.prisma.reservation.findFirst({
      where: {
        userId: user.userId,
        status: ReservationStatus.CONFIRMED,
        checkedInAt: null,
        startsAt: { gte: earliestStart, lte: latestStart },
        endsAt: { gt: now },
        room: { code: normalized },
      },
      include: reservationWithRoom,
      orderBy: { startsAt: 'asc' },
    });
    if (!candidate) {
      throw new ApiException(
        404,
        'NO_ELIGIBLE_CHECK_IN',
        'No confirmed booking is open for check-in in this room right now.',
      );
    }
    return this.checkIn(user, candidate.id, normalized, token);
  }

  async adminStats(user: AuthUser) {
    this.admin(user);
    const today = campusDay();
    const week = campusWeek();
    const now = new Date();
    const [pendingToday, groups] = await Promise.all([
      this.prisma.reservation.count({
        where: {
          status: ReservationStatus.PENDING,
          startsAt: { gte: today.startsAt, lt: today.endsAt },
          endsAt: { gt: now },
          pendingExpiresAt: { gt: now },
        },
      }),
      this.prisma.reservation.groupBy({
        by: ['roomId'],
        where: {
          status: ReservationStatus.CONFIRMED,
          startsAt: { gte: week.startsAt, lt: week.endsAt },
        },
        _count: { _all: true },
      }),
    ]);
    const rooms = groups.length
      ? await this.prisma.room.findMany({
          where: { id: { in: groups.map((group) => group.roomId) } },
          select: { id: true, code: true, name: true },
        })
      : [];
    const counts = new Map(groups.map((group) => [group.roomId, group._count._all]));
    const ranked = rooms
      .map((room) => ({ ...room, bookings: counts.get(room.id) ?? 0 }))
      .sort((a, b) => b.bookings - a.bookings || a.code.localeCompare(b.code));
    return {
      timeZone: CAMPUS_TIME_ZONE,
      date: today.date,
      weekStart: week.date,
      pendingToday,
      confirmedThisWeek: groups.reduce((sum, group) => sum + group._count._all, 0),
      busiestRoom: ranked[0] ?? null,
    };
  }

  private isExpiredPending(
    item: {
      status: ReservationStatus;
      endsAt: Date;
      pendingExpiresAt?: Date | null;
    },
    now: Date,
  ): boolean {
    return (
      item.status === ReservationStatus.PENDING &&
      (item.endsAt <= now ||
        (item.pendingExpiresAt !== null &&
          item.pendingExpiresAt !== undefined &&
          item.pendingExpiresAt <= now))
    );
  }

  private buildAdminWhere(
    now: Date,
    status?: string,
    date?: string,
    search?: string,
    roomId?: string,
  ) {
    if (
      status &&
      status !== 'HISTORY' &&
      !Object.values(ReservationStatus).includes(status as ReservationStatus)
    ) {
      throw new ApiException(400, 'INVALID_STATUS', 'Invalid status.');
    }
    const expiredPendingWhere = {
      status: ReservationStatus.PENDING,
      OR: [{ endsAt: { lte: now } }, { pendingExpiresAt: { lte: now } }],
    };
    const day = date === undefined ? undefined : campusDay(date);
    const trimmedSearch = search?.trim().slice(0, 100);
    return {
      ...(status === 'HISTORY'
        ? {
            OR: [
              { status: { not: ReservationStatus.PENDING } },
              expiredPendingWhere,
            ],
          }
        : status === ReservationStatus.PENDING
          ? {
              status: ReservationStatus.PENDING,
              endsAt: { gt: now },
              pendingExpiresAt: { gt: now },
            }
          : status === ReservationStatus.EXPIRED
            ? {
                OR: [
                  { status: ReservationStatus.EXPIRED },
                  expiredPendingWhere,
                ],
              }
            : status
              ? { status: status as ReservationStatus }
              : {}),
      ...(day ? { startsAt: { gte: day.startsAt, lt: day.endsAt } } : {}),
      ...(roomId ? { roomId } : {}),
      ...(trimmedSearch
        ? {
            AND: [
              {
                OR: [
                  {
                    user: {
                      email: {
                        contains: trimmedSearch,
                        mode: 'insensitive' as const,
                      },
                    },
                  },
                  {
                    user: {
                      fullName: {
                        contains: trimmedSearch,
                        mode: 'insensitive' as const,
                      },
                    },
                  },
                  {
                    user: {
                      studentId: {
                        contains: trimmedSearch,
                        mode: 'insensitive' as const,
                      },
                    },
                  },
                  {
                    room: {
                      code: {
                        contains: trimmedSearch,
                        mode: 'insensitive' as const,
                      },
                    },
                  },
                  {
                    room: {
                      name: {
                        contains: trimmedSearch,
                        mode: 'insensitive' as const,
                      },
                    },
                  },
                  {
                    purpose: {
                      contains: trimmedSearch,
                      mode: 'insensitive' as const,
                    },
                  },
                  {
                    organization: {
                      contains: trimmedSearch,
                      mode: 'insensitive' as const,
                    },
                  },
                ],
              },
            ],
          }
        : {}),
    };
  }

  async adminList(
    user: AuthUser,
    status?: string,
    page?: string,
    date?: string,
    limit?: string,
    search?: string,
    roomId?: string,
  ) {
    this.admin(user);
    const parsedPage = Number(page ?? 1);
    if (!Number.isInteger(parsedPage) || parsedPage < 1 || parsedPage > 100) {
      throw new ApiException(400, 'INVALID_PAGE', 'Invalid page.');
    }
    const parsedLimit = Number(limit ?? 20);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 50) {
      throw new ApiException(400, 'INVALID_LIMIT', 'Invalid page size.');
    }
    const now = new Date();
    const where = this.buildAdminWhere(now, status, date, search, roomId);
    const [items, total] = await Promise.all([
      this.prisma.reservation.findMany({
        where,
        include: {
          ...reservationWithRoom,
          user: {
            select: { id: true, email: true, fullName: true, studentId: true },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (parsedPage - 1) * parsedLimit,
        take: parsedLimit,
      }),
      this.prisma.reservation.count({ where }),
    ]);
    return {
      items: items.map((item) => {
        const effective = this.isExpiredPending(item, now)
          ? { ...item, status: ReservationStatus.EXPIRED }
          : item;
        return { ...toReservationDto(effective), student: item.user };
      }),
      total,
      page: parsedPage,
    };
  }

  private escapeCsvCell(value: string | number | null | undefined): string {
    const raw = value == null ? '' : String(value);
    const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${neutralized.replaceAll('"', '""')}"`;
  }

  async adminExportCsv(
    user: AuthUser,
    status?: string,
    date?: string,
    search?: string,
    roomId?: string,
  ): Promise<string> {
    this.admin(user);
    const now = new Date();
    const where = this.buildAdminWhere(now, status, date, search, roomId);
    const items = await this.prisma.reservation.findMany({
      where,
      include: {
        ...reservationWithRoom,
        user: {
          select: { id: true, email: true, fullName: true, studentId: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 2_000,
    });
    const headers = [
      'id',
      'status',
      'roomCode',
      'roomName',
      'startsAt',
      'endsAt',
      'studentEmail',
      'studentName',
      'studentId',
      'organization',
      'purpose',
      'expectedAttendees',
      'checkedInAt',
      'checkedOutAt',
      'rejectionReason',
      'createdAt',
    ];
    const lines = [headers.join(',')];
    for (const item of items) {
      const effectiveStatus = this.isExpiredPending(item, now)
        ? ReservationStatus.EXPIRED
        : item.status;
      lines.push(
        [
          item.id,
          effectiveStatus,
          item.room.code,
          item.room.name,
          item.startsAt.toISOString(),
          item.endsAt.toISOString(),
          item.user.email,
          item.user.fullName ?? '',
          item.user.studentId ?? '',
          item.organization ?? '',
          item.purpose ?? '',
          item.expectedAttendees ?? '',
          item.checkedInAt?.toISOString() ?? '',
          item.checkedOutAt?.toISOString() ?? '',
          item.rejectionReason ?? '',
          item.createdAt.toISOString(),
        ]
          .map((cell) => this.escapeCsvCell(cell))
          .join(','),
      );
    }
    return lines.join('\r\n');
  }

  async cancelAffectedForRoom(
    user: AuthUser,
    roomId: string,
    reason?: string,
  ) {
    this.admin(user);
    const trimmedReason =
      reason?.trim().slice(0, 500) ||
      'Cancelled by administrator due to room unavailability.';
    const now = new Date();
    const cancelledCount = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{ id: string }>
      >`SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE`;
      if (!locked.length) {
        throw new ApiException(404, 'ROOM_NOT_FOUND', 'Room not found.');
      }
      const affected = await tx.reservation.findMany({
        where: {
          roomId,
          endsAt: { gt: now },
          checkedOutAt: null,
          OR: [
            { status: ReservationStatus.CONFIRMED },
            {
              status: ReservationStatus.PENDING,
              pendingExpiresAt: { gt: now },
            },
          ],
        },
        select: { id: true, userId: true },
      });
      if (!affected.length) return 0;
      const ids = affected.map((row) => row.id);
      await tx.reservation.updateMany({
        where: { id: { in: ids } },
        data: {
          status: ReservationStatus.CANCELLED,
          cancelledAt: now,
          decidedAt: now,
          decidedById: user.userId,
          rejectionReason: trimmedReason,
        },
      });
      if (tx.reservationChangeRequest?.updateMany) {
        await tx.reservationChangeRequest.updateMany({
          where: { reservationId: { in: ids }, status: 'PENDING' },
          data: { status: 'EXPIRED', decidedAt: now },
        });
      }
      for (const row of affected) {
        await notify(
          tx,
          row.userId,
          'REJECTED',
          row.id,
          `bulk-cancel:${row.id}`,
        );
      }
      return affected.length;
    });
    if (cancelledCount > 0) {
      await this.cache?.bumpVersion('availability');
    }
    await this.audit?.record({
      actorId: user.userId,
      action: 'room_bulk_cancel_affected',
      targetType: 'Room',
      targetId: roomId,
      metadata: { cancelledCount },
    });
    return { roomId, cancelledCount };
  }

  async adminDetail(user: AuthUser, id: string) {
    this.admin(user);
    const item = await this.prisma.reservation.findUnique({
      where: { id },
      include: {
        ...reservationWithRoom,
        user: {
          select: { id: true, email: true, fullName: true, studentId: true },
        },
      },
    });
    if (!item) {
      throw new ApiException(404, 'RESERVATION_NOT_FOUND', 'The request does not exist.');
    }
    const now = new Date();
    const effective = this.isExpiredPending(item, now)
      ? { ...item, status: ReservationStatus.EXPIRED }
      : item;
    return { ...toReservationDto(effective), student: item.user };
  }

  async decide(user: AuthUser, id: string, status: 'CONFIRMED' | 'REJECTED', reason?: string) {
    this.admin(user);
    const trimmed = reason?.trim();
    if (status === 'REJECTED' && (!trimmed || trimmed.length > 500)) {
      throw new ApiException(
        400,
        'REASON_REQUIRED',
        'Enter a rejection reason up to 500 characters.',
      );
    }
    let rejectedOfferedIds: string[] = [];
    const result = await this.prisma.$transaction(async (transaction) => {
      const request = await transaction.reservation.findUnique({
        where: { id },
        select: { roomId: true, startsAt: true, endsAt: true, updatedAt: true },
      });
      if (!request) {
        throw new ApiException(
          409,
          'REQUEST_ALREADY_DECIDED',
          'This request is no longer pending.',
        );
      }
      const lockedRooms = await transaction.$queryRaw<
        Array<{ id: string; status?: string; statusNote?: string | null }>
      >`SELECT "id", "status", "statusNote" FROM "Room" WHERE "id" = ${request.roomId} FOR UPDATE`;
      const lockedRoom = lockedRooms[0];
      if (status === 'CONFIRMED' && lockedRoom?.status && lockedRoom.status !== 'ACTIVE') {
        throw new ApiException(
          409,
          'ROOM_UNAVAILABLE',
          lockedRoom.statusNote?.trim() ||
            'Cannot approve a booking while the room is under renovation or disabled.',
        );
      }
      if (status === 'CONFIRMED') {
        const conflicts = await transaction.classSchedule.count({
          where: { roomId: request.roomId, startsAt: { lt: request.endsAt }, endsAt: { gt: request.startsAt } },
        });
        if (conflicts || await reservedByWorkflow(transaction, request.roomId, request.startsAt, request.endsAt)) {
          throw new ApiException(409, 'CLASS_SCHEDULE_CONFLICT',
            'This booking overlaps a class schedule and cannot be approved.');
        }
      }
      const now = new Date();
      const result = await transaction.reservation.updateMany({
        where: {
          id,
          updatedAt: request.updatedAt,
          status: ReservationStatus.PENDING,
          endsAt: { gt: now },
          pendingExpiresAt: { gt: now },
        },
        data: {
          status:
            status === 'CONFIRMED'
              ? ReservationStatus.CONFIRMED
              : ReservationStatus.REJECTED,
          decidedAt: now,
          decidedById: user.userId,
          rejectionReason: status === 'REJECTED' ? trimmed : null,
        },
      });
      if (result.count !== 1) {
        throw new ApiException(
          409,
          'REQUEST_ALREADY_DECIDED',
          'This request is no longer pending.',
        );
      }
      if (status === 'REJECTED') {
        rejectedOfferedIds = await issueWaitlistOffers(transaction, request.roomId);
      }
      const item = await transaction.reservation.findUniqueOrThrow({
        where: { id },
        include: reservationWithRoom,
      });
      if (item.userId) await notify(transaction, item.userId, status, id, `reservation:${id}:${status}`);
      return toReservationDto(item);
    });
    await this.cache?.bumpVersion('availability');
    this.notifyWaitlistOffers(rejectedOfferedIds);
    // Notification failures must never roll back a committed reservation decision.
    if (this.notifications) {
      void this.notifications.decision(id).catch(() => this.logger.error('Decision push failed.'));
    }
    return result;
  }

  async document(user: AuthUser, id: string) {
    const item = await this.prisma.reservation.findUnique({
      where: { id },
      select: {
        userId: true,
        documentKey: true,
        documentMime: true,
        documentName: true,
      },
    });
    if (!item || (user.role !== 'ADMIN' && item.userId !== user.userId)) {
      throw new ApiException(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
    }
    if (!item.documentKey || !item.documentMime) {
      throw new ApiException(
        404,
        'DOCUMENT_NOT_FOUND',
        'Document is no longer available.',
      );
    }
    try {
      if (typeof this.documents.openStream === 'function') {
        const { stream, size } = await this.documents.openStream(item.documentKey);
        return {
          mime: item.documentMime,
          name: item.documentName,
          stream,
          size,
        };
      }
      const bytes = await this.documents.read(item.documentKey);
      return {
        mime: item.documentMime,
        name: item.documentName,
        bytes,
        size: bytes.length,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ApiException(
          404,
          'DOCUMENT_NOT_FOUND',
          'Document is no longer available.',
        );
      }
      throw error;
    }
  }
}
