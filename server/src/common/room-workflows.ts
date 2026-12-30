import type { Prisma } from '../generated/prisma/client.js';
import { activeReservationOverlap } from './active-reservation-overlap.js';

export const overlapWindow = (startsAt: Date, endsAt: Date) => ({
  startsAt: { lt: endsAt },
  endsAt: { gt: startsAt },
});

export const blockOverlap = (startsAt: Date, endsAt: Date) => ({
  ...overlapWindow(startsAt, endsAt),
  cancelledAt: null,
});

export const offerOverlap = (
  startsAt: Date,
  endsAt: Date,
  now = new Date(),
) => ({
  ...overlapWindow(startsAt, endsAt),
  offerExpiresAt: { gt: now },
  withdrawnAt: null,
  reservationId: null,
});

export async function reservedByWorkflow(
  tx: Prisma.TransactionClient,
  roomId: string,
  startsAt: Date,
  endsAt: Date,
  ignoreOffer?: string,
) {
  const [blocks, offers] = await Promise.all([
    tx.roomBlock?.count({
      where: { roomId, ...blockOverlap(startsAt, endsAt) },
    }),
    tx.waitlistEntry?.count({
      where: {
        roomId,
        ...offerOverlap(startsAt, endsAt),
        ...(ignoreOffer && { id: { not: ignoreOffer } }),
      },
    }),
  ]);
  return Boolean(blocks || offers);
}

export async function notify(
  tx: Prisma.TransactionClient,
  userId: string,
  kind: string,
  targetId: string,
  eventKey: string,
) {
  await tx.inboxNotification?.upsert({
    where: { eventKey },
    update: {},
    create: { userId, kind, targetId, eventKey },
  });
}

export function waitlistEnabled() {
  return process.env.WAITLIST_ENABLED === 'true';
}

// The caller holds the room row lock.
export async function issueWaitlistOffers(
  tx: Prisma.TransactionClient,
  roomId: string,
): Promise<string[]> {
  if (!waitlistEnabled()) return [];
  const now = new Date();
  const room = await tx.room.findUnique({
    where: { id: roomId },
    select: { status: true },
  });
  if (room?.status !== 'ACTIVE') return [];
  const queued = await tx.waitlistEntry.findMany({
    where: {
      roomId,
      startsAt: { gt: now },
      offerExpiresAt: null,
      withdrawnAt: null,
      reservationId: null,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const offeredIds: string[] = [];
  for (const entry of queued) {
    const { startsAt, endsAt } = entry;
    const [classes, bookings, workflow] = await Promise.all([
      tx.classSchedule.count({
        where: { roomId, ...overlapWindow(startsAt, endsAt) },
      }),
      tx.reservation.count({
        where: { roomId, ...activeReservationOverlap(startsAt, endsAt) },
      }),
      reservedByWorkflow(tx, roomId, startsAt, endsAt),
    ]);
    const offeredAt = Date.now();
    if (classes || bookings || workflow || +startsAt <= offeredAt) continue;
    await tx.waitlistEntry.update({
      where: { id: entry.id },
      data: {
        offerExpiresAt: new Date(Math.min(+startsAt, offeredAt + 600_000)),
      },
    });
    await notify(
      tx,
      entry.userId,
      'WAITLIST_OFFER',
      entry.id,
      `waitlist:${entry.id}`,
    );
    offeredIds.push(entry.id);
  }
  return offeredIds;
}

export function occupiedEnd<
  T extends { endsAt: Date; startsAt: Date; checkedOutAt?: Date | null },
>(item: T): T {
  return item.checkedOutAt
    ? {
        ...item,
        endsAt: new Date(
          Math.max(+item.startsAt, Math.min(+item.endsAt, +item.checkedOutAt)),
        ),
      }
    : item;
}
