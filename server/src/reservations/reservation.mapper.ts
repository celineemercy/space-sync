import { checkInWindow } from '../common/booking-policy.js';

type ReservationRecord = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  status: string;
  cancelledAt: Date | null;
  checkedOutAt?: Date | null;
  checkedInAt?: Date | null;
  noShowAt?: Date | null;
  createdAt: Date;
  decidedAt: Date | null;
  decidedById: string | null;
  rejectionReason: string | null;
  documentKey: string | null;
  documentName: string | null;
  documentMime: string | null;
  documentSize: number | null;
  pendingExpiresAt?: Date | null;
  policyReviewRequired?: boolean;
  purpose?: string | null;
  organization?: string | null;
  expectedAttendees?: number | null;
  room: {
    id: string;
    code: string;
    name: string;
    location: string;
    capacity: number;
  };
};

export function toReservationDto(reservation: ReservationRecord) {
  const window =
    reservation.status === 'CONFIRMED' &&
    !reservation.checkedInAt &&
    !reservation.checkedOutAt
      ? checkInWindow(reservation.startsAt, reservation.endsAt)
      : null;
  return {
    id: reservation.id,
    startsAt: reservation.startsAt.toISOString(),
    endsAt: reservation.endsAt.toISOString(),
    status: reservation.status,
    cancelledAt: reservation.cancelledAt?.toISOString() ?? null,
    checkedInAt: reservation.checkedInAt?.toISOString() ?? null,
    checkedOutAt: reservation.checkedOutAt?.toISOString() ?? null,
    ...(window
      ? {
          checkInWindow: {
            opensAt: window.opensAt.toISOString(),
            closesAt: window.closesAt.toISOString(),
          },
        }
      : {}),
    noShowAt: reservation.noShowAt?.toISOString() ?? null,
    createdAt: reservation.createdAt.toISOString(),
    decidedAt: reservation.decidedAt?.toISOString() ?? null,
    decidedById: reservation.decidedById,
    rejectionReason: reservation.rejectionReason,
    pendingExpiresAt: reservation.pendingExpiresAt?.toISOString() ?? null,
    policyReviewRequired: reservation.policyReviewRequired ?? false,
    purpose: reservation.purpose ?? null,
    organization: reservation.organization ?? null,
    expectedAttendees: reservation.expectedAttendees ?? null,
    document: reservation.documentKey
      ? {
          name: reservation.documentName,
          mime: reservation.documentMime,
          size: reservation.documentSize,
        }
      : null,
    room: reservation.room,
  };
}

export const reservationWithRoom = {
  room: {
    select: {
      id: true,
      code: true,
      name: true,
      location: true,
      capacity: true,
    },
  },
} as const;
