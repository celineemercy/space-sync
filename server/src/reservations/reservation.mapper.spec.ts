import { toReservationDto } from './reservation.mapper.js';
import { isWithinCheckInWindow } from '../common/booking-policy.js';

it.each(['Missing signature', null])(
  'preserves rejectionReason in the API payload (%s)',
  (rejectionReason) => {
    const result = toReservationDto({
      id: 'r',
      startsAt: new Date('2030-01-01T09:00:00Z'),
      endsAt: new Date('2030-01-01T10:00:00Z'),
      createdAt: new Date(),
      status: 'REJECTED',
      rejectionReason,
      cancelledAt: null,
      decidedAt: new Date(),
      decidedById: 'admin',
      documentKey: null,
      documentName: null,
      documentMime: null,
      documentSize: null,
      room: {
        id: 'room',
        code: 'A1',
        name: 'Room A1',
        location: 'A',
        capacity: 8,
      },
    });
    expect(result.rejectionReason).toBe(rejectionReason);
    expect(result.checkInWindow).toBeUndefined();
  },
);

it('publishes the same inclusive check-in boundaries enforced by the server', () => {
  const startsAt = new Date('2030-01-01T09:00:00Z');
  const endsAt = new Date('2030-01-01T09:10:00Z');
  const reservation = {
    id: 'r',
    startsAt,
    endsAt,
    createdAt: new Date(),
    status: 'CONFIRMED',
    rejectionReason: null,
    cancelledAt: null,
    decidedAt: new Date(),
    decidedById: 'admin',
    documentKey: null,
    documentName: null,
    documentMime: null,
    documentSize: null,
    room: {
      id: 'room',
      code: 'A1',
      name: 'Room A1',
      location: 'A',
      capacity: 8,
    },
  };
  const window = toReservationDto(reservation).checkInWindow!;
  expect(window).toEqual({
    opensAt: '2030-01-01T08:45:00.000Z',
    closesAt: endsAt.toISOString(),
  });
  for (const [time, allowed] of [
    [Date.parse(window.opensAt) - 1, false],
    [Date.parse(window.opensAt), true],
    [+endsAt, true],
    [+endsAt + 1, false],
  ] as const) {
    expect(isWithinCheckInWindow(startsAt, time, endsAt)).toBe(allowed);
  }
  expect(
    toReservationDto({ ...reservation, checkedInAt: startsAt }).checkInWindow,
  ).toBeUndefined();
});
