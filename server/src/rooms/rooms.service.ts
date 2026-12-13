import { Injectable } from '@nestjs/common';
import { ApiException } from '../common/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ListRoomsDto, ListRoomsPagedDto } from './dto/list-rooms.dto.js';
import { roomWithFacilities, toRoomDto } from './room.mapper.js';
import { campusDay, CAMPUS_TIME_ZONE } from '../common/campus-date.js';

@Injectable()
export class RoomsService {
  constructor(private readonly prisma: PrismaService) {}

  private buildWhere(filters: ListRoomsDto) {
    const facilityIds = [...new Set(filters.facilityIds ?? [])];
    return {
      ...(filters.minCapacity
        ? { capacity: { gte: filters.minCapacity } }
        : {}),
      ...(facilityIds.length
        ? {
            AND: facilityIds.map((facilityId) => ({
              roomFacilities: { some: { facilityId } },
            })),
          }
        : {}),
    };
  }

  async list(filters: ListRoomsDto) {
    const rooms = await this.prisma.room.findMany({
      where: this.buildWhere(filters),
      include: roomWithFacilities,
      orderBy: { code: 'asc' },
      take: 200,
    });
    return rooms.map(toRoomDto);
  }

  async listPaged(filters: ListRoomsPagedDto) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const where = this.buildWhere(filters);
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
      items: rooms.map(toRoomDto),
      total,
      page,
      limit,
      hasMore: page * limit < total,
    };
  }

  async detail(roomId: string) {
    const room = await this.prisma.room.findUnique({
      where: { id: roomId },
      include: roomWithFacilities,
    });
    if (!room) {
      throw new ApiException(
        404,
        'ROOM_NOT_FOUND',
        'The requested room does not exist.',
      );
    }
    return toRoomDto(room);
  }

  async schedule(roomId: string, date?: string) {
    const day = campusDay(date);
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: { id: true } });
    if (!room) throw new ApiException(404, 'ROOM_NOT_FOUND', 'The requested room does not exist.');
    const overlap = { roomId, startsAt: { lt: day.endsAt }, endsAt: { gt: day.startsAt } };
    const select = { id: true, startsAt: true, endsAt: true } as const;
    const [classes, reservations] = await Promise.all([
      this.prisma.classSchedule.findMany({ where: overlap, select, take: 500 }),
      this.prisma.reservation.findMany({ where: { ...overlap, status: 'CONFIRMED' }, select, take: 500 }),
    ]);
    const entry = (item: { id: string; startsAt: Date; endsAt: Date }, kind: 'class' | 'reservation') => ({
      id: item.id,
      kind,
      startsAt: item.startsAt.toISOString(),
      endsAt: item.endsAt.toISOString(),
    });
    return {
      date: day.date,
      timeZone: CAMPUS_TIME_ZONE,
      items: [
        ...classes.map((item) => entry(item, 'class')),
        ...reservations.map((item) => entry(item, 'reservation')),
      ].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id)),
    };
  }

  async scheduleWeek(roomId: string, start?: string) {
    const first = campusDay(start);
    const room = await this.prisma.room.findUnique({ where: { id: roomId }, select: { id: true } });
    if (!room) throw new ApiException(404, 'ROOM_NOT_FOUND', 'The requested room does not exist.');
    const end = new Date(first.startsAt.getTime() + 7 * 86_400_000);
    const overlap = { roomId, startsAt: { lt: end }, endsAt: { gt: first.startsAt } };
    const select = { id: true, startsAt: true, endsAt: true } as const;
    const [classes, reservations] = await Promise.all([
      this.prisma.classSchedule.findMany({ where: overlap, select, take: 500 }),
      this.prisma.reservation.findMany({ where: { ...overlap, status: 'CONFIRMED' }, select, take: 500 }),
    ]);
    return Array.from({ length: 7 }, (_, offset) => {
      const date = new Date(Date.parse(`${first.date}T00:00:00Z`) + offset * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const day = campusDay(date);
      const inDay = (item: { startsAt: Date; endsAt: Date }) =>
        item.startsAt < day.endsAt && item.endsAt > day.startsAt;
      const entry = (item: { id: string; startsAt: Date; endsAt: Date }, kind: 'class' | 'reservation') => ({
        id: item.id,
        kind,
        startsAt: item.startsAt.toISOString(),
        endsAt: item.endsAt.toISOString(),
      });
      return {
        date,
        timeZone: CAMPUS_TIME_ZONE,
        items: [
          ...classes.filter(inDay).map((item) => entry(item, 'class')),
          ...reservations.filter(inDay).map((item) => entry(item, 'reservation')),
        ].sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.id.localeCompare(b.id)),
      };
    });
  }
}
