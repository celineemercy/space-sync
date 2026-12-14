import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ClassSchedulesService } from './class-schedules.service.js';

describe('ClassSchedulesService', () => {
  it('creates recurring weekly class schedules and reports affected reservations', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 3 });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]),
      classSchedule: {
        findFirst: vi.fn().mockResolvedValue(null),
        createMany,
      },
      reservation: {
        count: vi.fn().mockResolvedValue(2),
      },
    };
    const service = new ClassSchedulesService({
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    } as unknown as PrismaService);

    const result = await service.create({
      roomId: 'room-1',
      title: 'Algorithms 101',
      startsAt: '2027-01-11T01:00:00.000Z',
      endsAt: '2027-01-11T03:00:00.000Z',
      repeatWeeks: 3,
    });

    expect(result).toEqual({ createdCount: 3, affectedReservations: 2 });
    expect(createMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({
          roomId: 'room-1',
          title: 'Algorithms 101',
          startsAt: new Date('2027-01-11T01:00:00.000Z'),
        }),
        expect.objectContaining({
          startsAt: new Date('2027-01-18T01:00:00.000Z'),
        }),
        expect.objectContaining({
          startsAt: new Date('2027-01-25T01:00:00.000Z'),
        }),
      ]),
    });
  });

  it('rejects overlapping class schedules with 409 CLASS_SCHEDULE_CONFLICT', async () => {
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]),
      classSchedule: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'cs-1',
          title: 'Calculus',
          startsAt: new Date('2027-01-11T01:00:00.000Z'),
        }),
      },
    };
    const service = new ClassSchedulesService({
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    } as unknown as PrismaService);

    await expect(
      service.create({
        roomId: 'room-1',
        title: 'Physics',
        startsAt: '2027-01-11T02:00:00.000Z',
        endsAt: '2027-01-11T04:00:00.000Z',
      }),
    ).rejects.toMatchObject({
      status: 409,
      response: { code: 'CLASS_SCHEDULE_CONFLICT' },
    });
  });

  it('validates and imports bulk semester schedules atomically', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 2 });
    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'room-1' }]),
      classSchedule: {
        findFirst: vi.fn().mockResolvedValue(null),
        createMany,
      },
      reservation: {
        count: vi.fn().mockResolvedValue(0),
      },
    };
    const service = new ClassSchedulesService({
      room: {
        findMany: vi.fn().mockResolvedValue([{ id: 'room-1', code: 'R101' }]),
      },
      $transaction: (cb: (client: typeof tx) => Promise<unknown>) => cb(tx),
    } as unknown as PrismaService);

    const res = await service.importBulk({
      items: [
        {
          roomCode: 'R101',
          title: 'Databases',
          date: '2027-01-11',
          startTime: '08:00',
          endTime: '10:00',
          repeatWeeks: 2,
        },
      ],
    });
    expect(res).toEqual({ createdCount: 2, affectedReservations: 0 });
    expect(createMany).toHaveBeenCalledTimes(1);
  });
});
