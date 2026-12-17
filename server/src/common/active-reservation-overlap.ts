import { ReservationStatus, type Prisma } from '../generated/prisma/client.js';

export function activeReservationOverlap(startsAt: Date, endsAt: Date): Prisma.ReservationWhereInput {
  return {
    OR: [
      { status: ReservationStatus.CONFIRMED, OR: [{ checkedOutAt: null }, { checkedOutAt: { gt: startsAt } }] },
      { status: ReservationStatus.PENDING, pendingExpiresAt: { gt: new Date() } },
    ],
    startsAt: { lt: endsAt },
    endsAt: { gt: startsAt },
  };
}
