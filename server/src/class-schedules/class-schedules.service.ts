import { issueWaitlistOffers, reservedByWorkflow } from '../common/room-workflows.js';
import { Injectable, Optional } from '@nestjs/common';
import { CacheService } from '../redis/cache.service.js';
import { ApiException } from '../common/api-exception.js';
import { activeReservationOverlap } from '../common/active-reservation-overlap.js';
import { campusDay } from '../common/campus-date.js';
import { parseTimeRange } from '../common/time-range.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type {
  CreateClassScheduleDto,
  ImportClassSchedulesDto,
  ListClassSchedulesDto,
  UpdateClassScheduleDto,
} from './dto/class-schedule.dto.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_IMPORT_SESSIONS = 500;

function parseWallTimeMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map(Number);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    throw new ApiException(
      400,
      'INVALID_TIME',
      `Invalid time "${value}". Use 24-hour HH:mm format.`,
    );
  }
  return hours * 60 + minutes;
}

const scheduleWithRoom = {
  room: {
    select: {
      id: true,
      code: true,
      name: true,
      location: true,
    },
  },
} as const;

@Injectable()
export class ClassSchedulesService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async list(query: ListClassSchedulesDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    const fromDay = query.from ? campusDay(query.from) : undefined;
    const toDay = query.to ? campusDay(query.to) : undefined;
    const where = {
      ...(query.roomId ? { roomId: query.roomId } : {}),
      ...(fromDay || toDay
        ? {
            startsAt: {
              ...(fromDay ? { gte: fromDay.startsAt } : {}),
              ...(toDay ? { lt: toDay.endsAt } : {}),
            },
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.classSchedule.findMany({
        where,
        include: scheduleWithRoom,
        orderBy: { startsAt: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.classSchedule.count({ where }),
    ]);

    return {
      items: items.map((item) => ({
        id: item.id,
        roomId: item.roomId,
        title: item.title,
        startsAt: item.startsAt.toISOString(),
        endsAt: item.endsAt.toISOString(),
        room: item.room,
      })),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
  }

  async create(input: CreateClassScheduleDto) {
    const { startsAt, endsAt } = parseTimeRange(input.startsAt, input.endsAt);
    const weeks = input.repeatWeeks ?? 1;
    const occurrences = Array.from({ length: weeks }, (_, index) => ({
      roomId: input.roomId,
      title: input.title,
      startsAt: new Date(startsAt.getTime() + index * WEEK_MS),
      endsAt: new Date(endsAt.getTime() + index * WEEK_MS),
    }));

    const created = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Room" WHERE "id" = ${input.roomId} FOR UPDATE
      `;
      if (!locked.length) {
        throw new ApiException(
          404,
          'ROOM_NOT_FOUND',
          'The requested room does not exist.',
        );
      }

      const conflict = await tx.classSchedule.findFirst({
        where: {
          roomId: input.roomId,
          OR: occurrences.map((slot) => ({
            startsAt: { lt: slot.endsAt },
            endsAt: { gt: slot.startsAt },
          })),
        },
        select: { id: true, title: true, startsAt: true },
      });
      if (conflict) {
        throw new ApiException(
          409,
          'CLASS_SCHEDULE_CONFLICT',
          `Overlaps existing class "${conflict.title}" on ${conflict.startsAt.toISOString().slice(0, 10)}.`,
        );
      }

      const affectedReservations = await tx.reservation.count({
        where: {
          roomId: input.roomId,
          OR: occurrences.map((slot) =>
            activeReservationOverlap(slot.startsAt, slot.endsAt),
          ),
        },
      });

      const workflow = await Promise.all(occurrences.map((slot) =>
        reservedByWorkflow(tx, slot.roomId, slot.startsAt, slot.endsAt),
      ));
      if (affectedReservations || workflow.some(Boolean)) {
        throw new ApiException(409, 'RESERVATION_CONFLICT',
          'This class schedule overlaps an active student booking. Choose another room or time.');
      }
      await tx.classSchedule.createMany({
        data: occurrences.map(({ roomId, title, startsAt, endsAt }) => ({ roomId, title, startsAt, endsAt })),
      });
      return { createdCount: occurrences.length, affectedReservations: 0 };
    });
    await this.cache?.bumpVersion('availability');
    return created;
  }

  async update(id: string, input: UpdateClassScheduleDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      const initial = await tx.classSchedule.findUnique({ where: { id } });
      if (!initial) {
        throw new ApiException(404, 'CLASS_SCHEDULE_NOT_FOUND', 'The class schedule does not exist.');
      }
      const targetRoomId = input.roomId ?? initial.roomId;
      // Lock rooms in sorted order BEFORE locking the class schedule to match booking/workflow lock order.
      for (const roomId of [...new Set([initial.roomId, targetRoomId])].sort()) {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE
        `;
        if (!locked.length) {
          throw new ApiException(404, 'ROOM_NOT_FOUND', 'The requested room does not exist.');
        }
      }
      await tx.$queryRaw`SELECT "id" FROM "ClassSchedule" WHERE "id" = ${id} FOR UPDATE`;
      const existing = await tx.classSchedule.findUnique({ where: { id } });
      if (!existing) {
        throw new ApiException(404, 'CLASS_SCHEDULE_NOT_FOUND', 'The class schedule does not exist.');
      }
      if (existing.roomId !== initial.roomId) {
        throw new ApiException(409, 'CLASS_SCHEDULE_CHANGED', 'The class schedule changed concurrently. Please retry.');
      }
      const nextRoomId = input.roomId ?? existing.roomId;
      const { startsAt, endsAt } = parseTimeRange(
        input.startsAt ?? existing.startsAt.toISOString(),
        input.endsAt ?? existing.endsAt.toISOString(),
      );

      const conflict = await tx.classSchedule.findFirst({
        where: {
          id: { not: id },
          roomId: nextRoomId,
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
        select: { id: true, title: true },
      });
      if (conflict) {
        throw new ApiException(
          409,
          'CLASS_SCHEDULE_CONFLICT',
          `Overlaps existing class "${conflict.title}".`,
        );
      }

      const reservationConflict = await tx.reservation.count({
        where: { roomId: nextRoomId, ...activeReservationOverlap(startsAt, endsAt) },
      });
      if (await reservedByWorkflow(tx, nextRoomId, startsAt, endsAt) || reservationConflict) {
        throw new ApiException(409, 'RESERVATION_CONFLICT',
          'This class schedule overlaps an active student booking. Choose another room or time.');
      }

      const updated = await tx.classSchedule.update({
        where: { id },
        data: {
          roomId: nextRoomId,
          title: input.title ?? existing.title,
          startsAt,
          endsAt,
        },
        include: scheduleWithRoom,
      });

      return {
        id: updated.id,
        roomId: updated.roomId,
        title: updated.title,
        startsAt: updated.startsAt.toISOString(),
        endsAt: updated.endsAt.toISOString(),
        room: updated.room,
      };
    });
    await this.cache?.bumpVersion('availability');
    return result;
  }

  async remove(id: string) {
    const runDelete = async (
      tx: PrismaService | import('../generated/prisma/client.js').Prisma.TransactionClient,
    ) => {
      const existing = await tx.classSchedule.findUnique({
        where: { id },
        select: { id: true, roomId: true },
      });
      if (!existing) {
        throw new ApiException(
          404,
          'CLASS_SCHEDULE_NOT_FOUND',
          'The class schedule does not exist.',
        );
      }
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${existing.roomId} FOR UPDATE`;
      }
      const deleted = await tx.classSchedule.deleteMany({ where: { id } });
      if (!deleted.count) {
        throw new ApiException(
          404,
          'CLASS_SCHEDULE_NOT_FOUND',
          'The class schedule does not exist.',
        );
      }
      return issueWaitlistOffers(
        tx as import('../generated/prisma/client.js').Prisma.TransactionClient,
        existing.roomId,
      );
    };

    const offeredIds =
      typeof this.prisma.$transaction === 'function'
        ? await this.prisma.$transaction((tx) => runDelete(tx))
        : await runDelete(this.prisma);
    await this.cache?.bumpVersion('availability');
    for (const entryId of offeredIds) {
      void this.notifications?.waitlistOffer?.(entryId).catch(() => undefined);
    }
    return { deleted: true, id };
  }

  async importBulk(input: ImportClassSchedulesDto) {
    const codes = [...new Set(input.items.map((row) => row.roomCode))];
    const rooms = await this.prisma.room.findMany({
      where: { code: { in: codes } },
      select: { id: true, code: true },
    });
    const roomByCode = new Map(rooms.map((room) => [room.code.toUpperCase(), room.id]));

    const occurrences: Array<{
      roomId: string;
      roomCode: string;
      title: string;
      startsAt: Date;
      endsAt: Date;
      rowIndex: number;
    }> = [];

    for (let i = 0; i < input.items.length; i++) {
      const row = input.items[i];
      const roomId = roomByCode.get(row.roomCode.toUpperCase());
      if (!roomId) {
        throw new ApiException(
          400,
          'IMPORT_ROOM_NOT_FOUND',
          `Row ${i + 1}: unknown room code "${row.roomCode}".`,
        );
      }
      const day = campusDay(row.date);
      const startMinutes = parseWallTimeMinutes(row.startTime);
      const endMinutes = parseWallTimeMinutes(row.endTime);
      if (endMinutes <= startMinutes) {
        throw new ApiException(
          400,
          'INVALID_TIME_RANGE',
          `Row ${i + 1}: endTime must be after startTime.`,
        );
      }
      const baseStart = new Date(day.startsAt.getTime() + startMinutes * 60_000);
      const baseEnd = new Date(day.startsAt.getTime() + endMinutes * 60_000);
      const weeks = row.repeatWeeks ?? 1;
      for (let w = 0; w < weeks; w++) {
        occurrences.push({
          roomId,
          roomCode: row.roomCode,
          title: row.title,
          startsAt: new Date(baseStart.getTime() + w * WEEK_MS),
          endsAt: new Date(baseEnd.getTime() + w * WEEK_MS),
          rowIndex: i + 1,
        });
        if (occurrences.length > MAX_IMPORT_SESSIONS) {
          throw new ApiException(
            400,
            'IMPORT_TOO_LARGE',
            `Import expands to more than ${MAX_IMPORT_SESSIONS} sessions.`,
          );
        }
      }
    }

    // Detect intra-batch overlaps per room.
    const byRoom = new Map<string, typeof occurrences>();
    for (const slot of occurrences) {
      const list = byRoom.get(slot.roomId) ?? [];
      list.push(slot);
      byRoom.set(slot.roomId, list);
    }
    for (const list of byRoom.values()) {
      list.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
      for (let i = 1; i < list.length; i++) {
        if (list[i].startsAt < list[i - 1].endsAt) {
          throw new ApiException(
            409,
            'CLASS_SCHEDULE_CONFLICT',
            `Rows ${list[i - 1].rowIndex} and ${list[i].rowIndex} overlap in room ${list[i].roomCode}.`,
          );
        }
      }
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const roomIds = [...byRoom.keys()].sort();
      for (const roomId of roomIds) {
        await tx.$queryRaw`SELECT "id" FROM "Room" WHERE "id" = ${roomId} FOR UPDATE`;
      }

      const existingConflict = await tx.classSchedule.findFirst({
        where: {
          OR: occurrences.map((slot) => ({
            roomId: slot.roomId,
            startsAt: { lt: slot.endsAt },
            endsAt: { gt: slot.startsAt },
          })),
        },
        select: { title: true, startsAt: true },
      });
      if (existingConflict) {
        throw new ApiException(
          409,
          'CLASS_SCHEDULE_CONFLICT',
          `Overlaps existing class "${existingConflict.title}" on ${existingConflict.startsAt.toISOString().slice(0, 10)}.`,
        );
      }

      const affectedReservations = await tx.reservation.count({
        where: {
          OR: occurrences.map((slot) => ({
            roomId: slot.roomId,
            ...activeReservationOverlap(slot.startsAt, slot.endsAt),
          })),
        },
      });

      const workflow = await Promise.all(occurrences.map((slot) =>
        reservedByWorkflow(tx, slot.roomId, slot.startsAt, slot.endsAt),
      ));
      if (affectedReservations || workflow.some(Boolean)) {
        throw new ApiException(409, 'RESERVATION_CONFLICT',
          'This class schedule overlaps an active student booking. Choose another room or time.');
      }
      await tx.classSchedule.createMany({
        data: occurrences.map(({ roomId, title, startsAt, endsAt }) => ({ roomId, title, startsAt, endsAt })),
      });
      return { createdCount: occurrences.length, affectedReservations: 0 };
    });
    await this.cache?.bumpVersion('availability');
    return created;
  }
}
