import { RoomsService } from './rooms.service.js';

describe('RoomsService', () => {
  it('requires every selected facility and the requested capacity', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const service = new RoomsService({ room: { findMany } } as never);

    await service.list({
      minCapacity: 8,
      facilityIds: ['projector', 'whiteboard', 'projector'],
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          capacity: { gte: 8 },
          AND: [
            { roomFacilities: { some: { facilityId: 'projector' } } },
            { roomFacilities: { some: { facilityId: 'whiteboard' } } },
          ],
        },
      }),
    );
  });

  it('returns a seven day schedule from two bounded queries, including a class across midnight', async () => {
    const classSchedule = { id: 'class-1', startsAt: new Date('2030-01-01T16:30:00Z'), endsAt: new Date('2030-01-01T17:30:00Z') };
    const classes = vi.fn().mockResolvedValue([classSchedule]);
    const reservations = vi.fn().mockResolvedValue([]);
    const service = new RoomsService({ room: { findUnique: vi.fn().mockResolvedValue({ id: 'room-1' }) }, classSchedule: { findMany: classes }, reservation: { findMany: reservations } } as never);
    const week = await service.scheduleWeek('room-1', '2030-01-01');
    expect(week).toHaveLength(7);
    expect(week[0].items).toHaveLength(1);
    expect(week[1].items).toHaveLength(1);
    expect(classes).toHaveBeenCalledOnce();
    expect(reservations).toHaveBeenCalledOnce();
  });
});
