import { blockOverlap, offerOverlap, occupiedEnd } from '../common/room-workflows.js';
import { ApiException } from '../common/api-exception.js';
import {
  campusDate,
  campusDateTime,
  campusTimeZone,
} from '../common/campus-date.js';
import type { AuthUser } from '../auth/auth-user.js';
import { Injectable, Optional } from '@nestjs/common';
import { validateBookingWindow } from '../common/booking-policy.js';
import { parseTimeRange } from '../common/time-range.js';
import { activeReservationOverlap } from '../common/active-reservation-overlap.js';
import { RoomStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CacheService } from '../redis/cache.service.js';
import { roomSummaryInclude, toRoomDto } from '../rooms/room.mapper.js';
import type {
  AlternativeQueryDto,
  AvailabilityPagedQueryDto,
  AvailabilityQueryDto,
} from './dto/availability-query.dto.js';

const AVAILABILITY_CACHE_TTL_SECONDS = 10;

@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly cache?: CacheService,
  ) {}

  private buildWhere(query: AvailabilityQueryDto, startsAt: Date, endsAt: Date,
  ) {
    const facilityIds = [...new Set(query.facilityIds ?? [])];
    return {
      status: RoomStatus.ACTIVE,
      ...(query.minCapacity ? { capacity: { gte: query.minCapacity } } : {}),
      ...(facilityIds.length
        ? {
            AND: facilityIds.map((facilityId) => ({
              roomFacilities: { some: { facilityId } },
            })),
          }
        : {}),
      blocks: { none: blockOverlap(startsAt, endsAt) },
      waitlist: { none: offerOverlap(startsAt, endsAt) },
      classSchedules: {
        none: { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      },
      reservations: {
        none: activeReservationOverlap(startsAt, endsAt),
      },
    };
  }

  async alternatives(user: AuthUser, query: AlternativeQueryDto) {
    const { startsAt, endsAt } = parseTimeRange(query.startsAt, query.endsAt);
    validateBookingWindow(startsAt, endsAt, Date.now(), 'booking');
    let excludedId: string | undefined;
    let minCapacity = query.minCapacity;
    if (query.reservationId) {
      const r = await this.prisma.reservation.findFirst({
        where: { id: query.reservationId, userId: user.userId },
      });
      if (!r)
        throw new ApiException(
          404,
          'RESERVATION_NOT_FOUND',
          'Reservasi tidak ditemukan.',
        );
      if (
        !['PENDING', 'CONFIRMED'].includes(r.status) ||
        r.checkedInAt ||
        r.startsAt <= new Date() ||
        (r.status === 'PENDING' && (!r.pendingExpiresAt || r.pendingExpiresAt <= new Date()))
      ) {
        throw new ApiException(
          409,
          'CHANGE_NOT_ALLOWED',
          'Reservasi tidak dapat diubah.',
        );
      }
      excludedId = r.id;
      minCapacity = Math.max(minCapacity ?? 1, r.expectedAttendees ?? 1);
    }
    const adjusted = {
      startsAt: query.startsAt,
      endsAt: query.endsAt,
      facilityIds: query.facilityIds,
      minCapacity,
    };
    const base = this.buildWhere(adjusted, startsAt, endsAt);
    const sameTime = await this.prisma.room.findMany({
      where: {
        ...base,
        ...(query.roomId ? { id: { not: query.roomId } } : {}),
        reservations: {
          none: {
            ...activeReservationOverlap(startsAt, endsAt),
            ...(excludedId ? { id: { not: excludedId } } : {}),
          },
        },
      },
      include: roomSummaryInclude,
      orderBy: { code: 'asc' },
      take: 6,
    });
    const suggestions = sameTime.map((room) => ({
      kind: 'ROOM' as 'ROOM' | 'TIME',
      room: toRoomDto(room),
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
    }));
    if (query.roomId || sameTime.length === 0) {
      const zone = campusTimeZone();
      const date = campusDate(startsAt, zone);
      const opening = campusDateTime(date, zone, 8);
      const closing = campusDateTime(date, zone, 20);
      const timeRooms = await this.prisma.room.findMany({
        where: {
          ...(query.roomId ? { id: query.roomId } : {}),
          status: RoomStatus.ACTIVE,
          ...(minCapacity ? { capacity: { gte: minCapacity } } : {}),
          AND: (query.facilityIds ?? []).map((facilityId) => ({
            roomFacilities: { some: { facilityId } },
          })),
        },
        include: {
          ...roomSummaryInclude,
          blocks: { where: blockOverlap(opening, closing) },
          waitlist: { where: offerOverlap(opening, closing) },
          classSchedules: {
            where: { startsAt: { lt: closing }, endsAt: { gt: opening } },
            select: { startsAt: true, endsAt: true },
          },
          reservations: {
            where: {
              ...activeReservationOverlap(opening, closing),
              ...(excludedId ? { id: { not: excludedId } } : {}),
            },
            select: { startsAt: true, endsAt: true, checkedOutAt: true },
          },
        },
        orderBy: { code: 'asc' },
        take: query.roomId ? 1 : 200,
      });
      const timeSuggestions: typeof suggestions = [];
      for (const room of timeRooms) {
        const duration = +endsAt - +startsAt;
        const blocked = [...room.classSchedules, ...room.reservations.map(occupiedEnd), ...(room.blocks ?? []), ...(room.waitlist ?? [])];
        const candidates: number[] = [];
        for (let ms = +opening; ms + duration <= +closing; ms += 15 * 60000) {
          if (
            ms <= Date.now() ||
            ms === +startsAt ||
            ms > Date.now() + 30 * 86400000
          )
            continue;
          if (
            blocked.some((b) => +b.startsAt < ms + duration && +b.endsAt > ms)
          )
            continue;
          candidates.push(ms);
        }
        candidates.sort(
          (a, b) => Math.abs(a - +startsAt) - Math.abs(b - +startsAt) || a - b,
        );
        for (const ms of candidates.slice(0, 6))
          timeSuggestions.push({
            kind: 'TIME',
            room: toRoomDto(room),
            startsAt: new Date(ms).toISOString(),
            endsAt: new Date(ms + duration).toISOString(),
          });
      }
      timeSuggestions.sort(
        (a, b) =>
          Math.abs(Date.parse(a.startsAt) - +startsAt) -
            Math.abs(Date.parse(b.startsAt) - +startsAt) ||
          a.room.code.localeCompare(b.room.code),
      );
      suggestions.push(...timeSuggestions.slice(0, 6));
    }
    return {
      suggestions,
      timeZone: campusTimeZone(),
      generatedAt: new Date().toISOString(),
    };
  }

  async search(query: AvailabilityQueryDto) {
    const { startsAt, endsAt } = parseTimeRange(query.startsAt, query.endsAt);
    validateBookingWindow(startsAt, endsAt, Date.now(), 'search');
    const cacheKey = JSON.stringify({
      op: 'search',
      s: startsAt.toISOString(),
      e: endsAt.toISOString(),
      c: query.minCapacity ?? null,
      f: [...new Set(query.facilityIds ?? [])].sort(),
    });
    const cached = await this.cache?.getJson<{
      startsAt: string;
      endsAt: string;
      rooms: ReturnType<typeof toRoomDto>[];
    }>('availability', cacheKey);
    if (cached) return cached;

    const rooms = await this.prisma.room.findMany({
      where: this.buildWhere(query, startsAt, endsAt),
      include: roomSummaryInclude,
      orderBy: { code: 'asc' },
      take: 200,
    });

    const result = {
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      rooms: rooms.map(toRoomDto),
    };
    await this.cache?.setJson(
      'availability',
      cacheKey,
      result,
      AVAILABILITY_CACHE_TTL_SECONDS,
    );
    return result;
  }

  async searchPaged(query: AvailabilityPagedQueryDto) {
    const { startsAt, endsAt } = parseTimeRange(query.startsAt, query.endsAt);
    validateBookingWindow(startsAt, endsAt, Date.now(), 'search');
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const cacheKey = JSON.stringify({
      op: 'searchPaged',
      s: startsAt.toISOString(),
      e: endsAt.toISOString(),
      c: query.minCapacity ?? null,
      f: [...new Set(query.facilityIds ?? [])].sort(),
      p: page,
      l: limit,
    });
    const cached = await this.cache?.getJson<{
      startsAt: string;
      endsAt: string;
      items: ReturnType<typeof toRoomDto>[];
      total: number;
      page: number;
      limit: number;
      hasMore: boolean;
    }>('availability', cacheKey);
    if (cached) return cached;

    const where = this.buildWhere(query, startsAt, endsAt);
    const [rooms, total] = await Promise.all([
      this.prisma.room.findMany({
        where,
        include: roomSummaryInclude,
        orderBy: { code: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.room.count({ where }),
    ]);

    const result = {
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      items: rooms.map(toRoomDto),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
    await this.cache?.setJson(
      'availability',
      cacheKey,
      result,
      AVAILABILITY_CACHE_TTL_SECONDS,
    );
    return result;
  }
}
