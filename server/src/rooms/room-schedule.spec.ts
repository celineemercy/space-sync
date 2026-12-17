import { vi } from 'vitest';
import { RoomsService } from './rooms.service.js';

it('combines classes, confirmed reservations, and pending holds by campus day without exposing borrower data', async () => {
  const reservationQuery = vi.fn().mockResolvedValue([
    { id: 'r', status: 'CONFIRMED', startsAt: new Date('2026-11-20T02:00:00Z'), endsAt: new Date('2026-11-20T03:00:00Z'), userId: 'private', rejectionReason: 'private' },
    { id: 'p', status: 'PENDING', startsAt: new Date('2026-11-20T04:00:00Z'), endsAt: new Date('2026-11-20T05:00:00Z'), userId: 'private-2' },
  ]);
  const service = new RoomsService({ room: { findUnique: vi.fn().mockResolvedValue({ id: 'room' }) }, classSchedule: { findMany: vi.fn().mockResolvedValue([{ id: 'c', startsAt: new Date('2026-11-19T16:00:00Z'), endsAt: new Date('2026-11-19T18:00:00Z'), title: 'Private lecture' }]) }, reservation: { findMany: reservationQuery } } as never);
  const result = await service.schedule('room', '2026-11-20');
  expect(result.items.map((item) => item.kind)).toEqual(['class', 'reservation', 'pending']);
  expect(result.items[0]).toEqual({ id: 'c', kind: 'class', startsAt: '2026-11-19T16:00:00.000Z', endsAt: '2026-11-19T18:00:00.000Z' });
  expect(result.items[2]).toEqual({ id: 'p', kind: 'pending', startsAt: '2026-11-20T04:00:00.000Z', endsAt: '2026-11-20T05:00:00.000Z' });
  expect(JSON.stringify(result)).not.toContain('private');
  expect(JSON.stringify(result)).not.toContain('Private lecture');
  expect(reservationQuery).toHaveBeenCalledWith({
    where: {
      roomId: 'room',
      startsAt: { lt: new Date('2026-11-20T17:00:00Z') },
      endsAt: { gt: new Date('2026-11-19T17:00:00Z') },
      OR: [
        { status: 'CONFIRMED' },
        { status: 'PENDING', endsAt: { gt: expect.any(Date) }, pendingExpiresAt: { gt: expect.any(Date) } },
      ],
    },
    select: { id: true, startsAt: true, endsAt: true, status: true, checkedOutAt: true },
  });
});
it('returns every overlapping entry beyond the former query cap for day and week', async () => {
  const entries = Array.from({ length: 501 }, (_, index) => ({
    id: `class-${index}`,
    startsAt: new Date('2026-11-20T02:00:00Z'),
    endsAt: new Date('2026-11-20T03:00:00Z'),
  }));
  const classes = vi.fn().mockResolvedValue(entries);
  const reservations = vi.fn().mockResolvedValue([]);
  const service = new RoomsService({
    room: { findUnique: vi.fn().mockResolvedValue({ id: 'room' }) },
    classSchedule: { findMany: classes },
    reservation: { findMany: reservations },
  } as never);

  expect((await service.schedule('room', '2026-11-20')).items).toHaveLength(501);
  const week = await service.scheduleWeek('room', '2026-11-16');
  expect(week.find((day) => day.date === '2026-11-20')?.items).toHaveLength(501);
  expect(classes).toHaveBeenCalledTimes(2);
  for (const [query] of classes.mock.calls) expect(query).not.toHaveProperty('take');
  for (const [query] of reservations.mock.calls) expect(query).not.toHaveProperty('take');
});
it('returns empty schedules and handles invalid dates and missing rooms', async () => {
  const room = { findUnique: vi.fn().mockResolvedValue({ id: 'room' }) };
  const service = new RoomsService({ room, classSchedule: { findMany: vi.fn().mockResolvedValue([]) }, reservation: { findMany: vi.fn().mockResolvedValue([]) } } as never);
  await expect(service.schedule('room', '2026-11-20')).resolves.toMatchObject({ items: [] });
  await expect(service.schedule('room', '2026-02-30')).rejects.toMatchObject({ response: { code: 'INVALID_DATE' } });
  room.findUnique.mockResolvedValueOnce(null);
  await expect(service.schedule('missing', '2026-11-20')).rejects.toMatchObject({ response: { code: 'ROOM_NOT_FOUND' } });
});
