import { issueWaitlistOffers, notify, reservedByWorkflow } from '../common/room-workflows.js';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { CacheService } from '../redis/cache.service.js';
import { unlink } from 'node:fs/promises';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { AuthUser } from '../auth/auth-user.js';
import { ApiException } from '../common/api-exception.js';
import { activeReservationOverlap } from '../common/active-reservation-overlap.js';
import { validateBookingWindow } from '../common/booking-policy.js';
import { parseTimeRange } from '../common/time-range.js';
import { DocumentsService } from './documents.service.js';
import { reservationWithRoom, toReservationDto } from './reservation.mapper.js';
import type { ChangeReservationDto, ListChangesDto } from './dto/change-reservation.dto.js';
import { NotificationsService } from '../notifications/notifications.service.js';

const changeInclude = {
  room: true,
  reservation: { include: reservationWithRoom },
} as const;
@Injectable()
export class ChangesService {
  private readonly logger = new Logger(ChangesService.name);
  constructor(
    private readonly prisma: PrismaService,
    private readonly documents: DocumentsService,
    private readonly notifications: NotificationsService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  async expire() {
    await this.prisma.reservationChangeRequest.updateMany({
      where: {
        status: 'PENDING',
        OR: [
          { startsAt: { lte: new Date() } },
          { reservation: { status: { not: 'CONFIRMED' } } },
          { reservation: { checkedInAt: { not: null } } },
          { reservation: { startsAt: { lte: new Date() } } },
        ],
      },
      data: { status: 'EXPIRED', decidedAt: new Date() },
    });
  }

  private eligible(r: {
    status: string;
    startsAt: Date;
    checkedInAt: Date | null;
    pendingExpiresAt: Date | null;
  }) {
    const now = new Date();
    if (
      !['PENDING', 'CONFIRMED'].includes(r.status) ||
      r.startsAt <= now ||
      r.checkedInAt ||
      (r.status === 'PENDING' &&
        (!r.pendingExpiresAt || r.pendingExpiresAt <= now))
    ) {
      throw new ApiException(
        409,
        'CHANGE_NOT_ALLOWED',
        'This reservation can no longer be changed.',
      );
    }
  }

  private async lock(
    tx: Prisma.TransactionClient,
    id: string,
    targetRoomId: string,
  ) {
    const before = await tx.reservation.findUnique({ where: { id } });
    if (!before)
      throw new ApiException(
        404,
        'RESERVATION_NOT_FOUND',
        'Reservation not found.',
      );
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${before.userId} FOR UPDATE`;
    for (const roomId of [...new Set([before.roomId, targetRoomId])].sort()) {
      await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE`;
    }
    await tx.$queryRaw`SELECT "id" FROM "Reservation" WHERE "id" = ${id} FOR UPDATE`;
    const current = await tx.reservation.findUniqueOrThrow({ where: { id } });
    if (current.roomId !== before.roomId)
      throw new ApiException(
        409,
        'RESERVATION_CHANGED',
        'Reservation has changed. Please reload.',
      );
    return current;
  }

  private async available(
    tx: Prisma.TransactionClient,
    r: { id: string; expectedAttendees: number | null },
    roomId: string,
    startsAt: Date,
    endsAt: Date,
    facilityIds: string[] = [],
  ) {
    const room = await tx.room.findUnique({
      where: { id: roomId },
      include: { roomFacilities: true },
    });
    if (!room || room.status !== 'ACTIVE')
      throw new ApiException(
        409,
        'ROOM_UNAVAILABLE',
        'This room is unavailable.',
      );
    if ((r.expectedAttendees ?? 1) > room.capacity)
      throw new ApiException(
        400,
        'CAPACITY_EXCEEDED',
        'Room capacity is insufficient for the expected attendees.',
      );
    if (
      facilityIds.some(
        (id) => !room.roomFacilities.some((f) => f.facilityId === id),
      )
    ) {
      throw new ApiException(
        400,
        'FACILITY_UNAVAILABLE',
        'The required facilities are not available in this room.',
      );
    }
    const [classes, reservations] = await Promise.all([
      tx.classSchedule.count({
        where: { roomId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      }),
      tx.reservation.count({
        where: {
          id: { not: r.id },
          roomId,
          ...activeReservationOverlap(startsAt, endsAt),
        },
      }),
    ]);
    if (classes || reservations || await reservedByWorkflow(tx, roomId, startsAt, endsAt))
      throw new ApiException(
        409,
        'RESERVATION_CONFLICT',
        'The requested slot is already taken. Your original reservation remains active.',
      );
  }

  async submit(
    user: AuthUser,
    id: string,
    input: ChangeReservationDto,
    file?: Express.Multer.File,
  ) {
    let saved: Awaited<ReturnType<DocumentsService['save']>> | undefined;
    try {
      if (user.role !== 'STUDENT')
        throw new ApiException(
          403,
          'STUDENT_REQUIRED',
          'Student access required.',
        );
      const { startsAt, endsAt } = parseTimeRange(input.startsAt, input.endsAt);
      validateBookingWindow(startsAt, endsAt);
      const mime = await this.documents.validate(file);
      await this.expire();
      const result = await this.prisma.$transaction(async (tx) => {
        const r = await this.lock(tx, id, input.roomId);
        if (r.userId !== user.userId)
          throw new ApiException(
            404,
            'RESERVATION_NOT_FOUND',
            'Reservation not found.',
          );
        this.eligible(r);
        if (
          r.roomId === input.roomId &&
          +r.startsAt === +startsAt &&
          +r.endsAt === +endsAt
        ) {
          throw new ApiException(
            400,
            'NO_CHANGE',
            'Select a different room or time slot.',
          );
        }
        if (
          await tx.reservationChangeRequest.count({
            where: { reservationId: id, status: 'PENDING' },
          })
        ) {
          throw new ApiException(
            409,
            'CHANGE_ALREADY_PENDING',
            'Withdraw your previous change request first.',
          );
        }
        await this.available(
          tx,
          r,
          input.roomId,
          startsAt,
          endsAt,
          input.facilityIds,
        );
        saved = await this.documents.save(file!, mime);
        if (r.status === 'PENDING') {
          const updated = await tx.reservation.update({
            where: { id },
            data: {
              roomId: input.roomId,
              startsAt,
              endsAt,
              ...saved,
              pendingExpiresAt: new Date(
                Math.min(+r.pendingExpiresAt!, +startsAt),
              ),
            },
            include: reservationWithRoom,
          });
          const offeredIds = await issueWaitlistOffers(tx, r.roomId);
          return { dto: toReservationDto(updated), availabilityChanged: true, offeredIds };
        }
        await tx.reservationChangeRequest.create({
          data: {
            reservationId: id,
            roomId: input.roomId,
            startsAt,
            endsAt,
            originalRoomCode: (
              await tx.room.findUniqueOrThrow({ where: { id: r.roomId } })
            ).code,
            facilityIds: input.facilityIds,
            originalRoomId: r.roomId,
            originalStartsAt: r.startsAt,
            originalEndsAt: r.endsAt,
            ...saved,
          },
        });
        return {
          dto: toReservationDto(
            await tx.reservation.findUniqueOrThrow({
              where: { id },
              include: reservationWithRoom,
            }),
          ),
          availabilityChanged: false,
          offeredIds: [] as string[],
        };
      });
      if (result.availabilityChanged) {
        await this.cache?.bumpVersion('availability');
      }
      for (const entryId of result.offeredIds) {
        void this.notifications?.waitlistOffer?.(entryId).catch(() => undefined);
      }
      return result.dto;
    } catch (error) {
      if (saved) await this.documents.remove(saved.documentKey);
      throw error;
    } finally {
      if (file?.path) await unlink(file.path).catch(() => undefined);
    }
  }

  async list(user: AuthUser, reservationId?: string, query: ListChangesDto = {}) {
    await this.expire();
    const scopeWhere =
      user.role === 'ADMIN' ? {} : { reservation: { userId: user.userId } };
    const anchor = query.cursor
      ? await this.prisma.reservationChangeRequest.findFirst({
          where: { id: query.cursor, ...scopeWhere },
          select: { id: true, createdAt: true },
        })
      : null;
    if (query.cursor && !anchor) {
      throw new ApiException(
        400,
        'INVALID_CURSOR',
        'Invalid change request cursor.',
      );
    }
    const items = await this.prisma.reservationChangeRequest.findMany({
      where: {
        ...(reservationId ? { reservationId } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...scopeWhere,
        ...(anchor
          ? {
              OR: [
                { createdAt: { lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      include: changeInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 31,
    });
    return items.map(({ documentKey: _key, ...c }) => ({
      ...c,
      document: {
        name: c.documentName,
        mime: c.documentMime,
        size: c.documentSize,
      },
      reservation: toReservationDto(c.reservation),
    }));
  }

  async page(user: AuthUser, query: ListChangesDto) {
    const items = await this.list(user, query.reservationId, query);
    return { items: items.slice(0, 30), nextCursor: items.length > 30 ? items[29].id : null };
  }

  async decide(
    user: AuthUser,
    changeId: string,
    action: 'APPROVED' | 'REJECTED' | 'WITHDRAWN',
    reason?: string,
  ) {
    if (action !== 'WITHDRAWN' && user.role !== 'ADMIN')
      throw new ApiException(403, 'ADMIN_REQUIRED', 'Admin access required.');
    if (action === 'REJECTED' && !reason?.trim())
      throw new ApiException(
        400,
        'REASON_REQUIRED',
        'A rejection reason is required.',
      );
    await this.expire();
    let approvedOfferedIds: string[] = [];
    const result = await this.prisma.$transaction(async (tx) => {
      const snapshot = await tx.reservationChangeRequest.findUnique({
        where: { id: changeId },
      });
      if (!snapshot)
        throw new ApiException(
          404,
          'CHANGE_NOT_FOUND',
          'Change request not found.',
        );
      const r = await this.lock(tx, snapshot.reservationId, snapshot.roomId);
      await tx.$queryRaw`SELECT "id" FROM "ReservationChangeRequest" WHERE "id" = ${changeId} FOR UPDATE`;
      const c = await tx.reservationChangeRequest.findUniqueOrThrow({
        where: { id: changeId },
      });
      if (action === 'WITHDRAWN' && r.userId !== user.userId)
        throw new ApiException(
          404,
          'CHANGE_NOT_FOUND',
          'Change request not found.',
        );
      if (c.status !== 'PENDING')
        throw new ApiException(
          409,
          'CHANGE_ALREADY_DECIDED',
          'This change request has already been decided.',
        );
      this.eligible(r);
      if (r.status !== 'CONFIRMED' || c.startsAt <= new Date())
        throw new ApiException(
          409,
          'CHANGE_EXPIRED',
          'This change request has expired.',
        );
      if (action === 'APPROVED') {
        validateBookingWindow(c.startsAt, c.endsAt);
        await this.available(
          tx,
          r,
          c.roomId,
          c.startsAt,
          c.endsAt,
          c.facilityIds,
        );
        await tx.reservation.update({
          where: { id: r.id },
          data: {
            policyReviewRequired: false,
            roomId: c.roomId,
            startsAt: c.startsAt,
            endsAt: c.endsAt,
            documentKey: c.documentKey,
            documentName: c.documentName,
            documentMime: c.documentMime,
            documentSize: c.documentSize,
            decidedAt: new Date(),
            decidedById: user.userId,
          },
        });
      }
      if (action === 'APPROVED') {
        approvedOfferedIds = await issueWaitlistOffers(tx, r.roomId);
      }
      if (action !== 'WITHDRAWN') {
        await notify(tx, r.userId, `CHANGE_${action}`, r.id, `change:${changeId}:${action}`);
      }
      await tx.reservationChangeRequest.update({
        where: { id: changeId },
        data: {
          status: action,
          decidedAt: new Date(),
          decidedById: user.userId,
          rejectionReason: action === 'REJECTED' ? reason!.trim() : null,
        },
      });
      return toReservationDto(
        await tx.reservation.findUniqueOrThrow({
          where: { id: r.id },
          include: reservationWithRoom,
        }),
      );
    });
    if (action === 'APPROVED') {
      await this.cache?.bumpVersion('availability');
      for (const entryId of approvedOfferedIds) {
        void this.notifications?.waitlistOffer?.(entryId).catch(() => undefined);
      }
    }
    if (action !== 'WITHDRAWN')
      void this.notifications
        .decision(
          result.id,
          action === 'APPROVED' ? 'Change approved' : 'Change rejected',
        )
        .catch(() => this.logger.warn('Change push failed.'));
    return result;
  }

  async document(user: AuthUser, id: string) {
    const c = await this.prisma.reservationChangeRequest.findFirst({
      where: {
        id,
        ...(user.role === 'ADMIN'
          ? {}
          : { reservation: { userId: user.userId } }),
      },
    });
    if (!c)
      throw new ApiException(
        404,
        'DOCUMENT_NOT_FOUND',
        'Document not found.',
      );
    try {
      return {
        ...(await this.documents.openStream(c.documentKey)),
        mime: c.documentMime,
        name: c.documentName,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new ApiException(
          404,
          'DOCUMENT_NOT_FOUND',
          'Document not found.',
        );
      }
      throw error;
    }
  }
}
