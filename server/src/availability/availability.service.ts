import { Injectable } from '@nestjs/common';
import { validateBookingWindow } from '../common/booking-policy.js';
import { parseTimeRange } from '../common/time-range.js';
import { activeReservationOverlap } from '../common/active-reservation-overlap.js';
import { RoomStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { roomWithFacilities, toRoomDto } from '../rooms/room.mapper.js';
import type {
  AvailabilityPagedQueryDto,
  AvailabilityQueryDto,
} from './dto/availability-query.dto.js';

@Injectable()
export class AvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  private buildWhere(query: AvailabilityQueryDto, startsAt: Date, endsAt: Date) {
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
      classSchedules: {
        none: { startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      },
      reservations: {
        none: activeReservationOverlap(startsAt, endsAt),
      },
    };
  }

  async search(query: AvailabilityQueryDto) {
    const { startsAt, endsAt } = parseTimeRange(query.startsAt, query.endsAt);
    validateBookingWindow(startsAt, endsAt, Date.now(), 'search');
    const rooms = await this.prisma.room.findMany({
      where: this.buildWhere(query, startsAt, endsAt),
      include: roomWithFacilities,
      orderBy: { code: 'asc' },
      take: 200,
    });

    return {
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      rooms: rooms.map(toRoomDto),
    };
  }

  async searchPaged(query: AvailabilityPagedQueryDto) {
    const { startsAt, endsAt } = parseTimeRange(query.startsAt, query.endsAt);
    validateBookingWindow(startsAt, endsAt, Date.now(), 'search');
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = this.buildWhere(query, startsAt, endsAt);
    const [rooms, total] = await Promise.all([
      this.prisma.room.findMany({
        where,
        include: roomWithFacilities,
        orderBy: { code: 'asc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.room.count({ where }),
    ]);

    return {
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      items: rooms.map(toRoomDto),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
  }
}
