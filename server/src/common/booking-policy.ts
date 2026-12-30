import { ApiException } from './api-exception.js';

export const MAX_BOOKING_HORIZON_MS = 30 * 24 * 60 * 60 * 1000;
export const MIN_BOOKING_DURATION_MS = 15 * 60 * 1000;
export const MAX_BOOKING_DURATION_MS = 8 * 60 * 60 * 1000;
export const MAX_PENDING_PER_STUDENT = 3;
export const PENDING_EXPIRY_MS = 24 * 60 * 60 * 1000;
export const CHECK_IN_EARLY_MS = 15 * 60 * 1000;
export const CHECK_IN_GRACE_MS = 15 * 60 * 1000;

export function checkInWindow(startsAt: Date, endsAt?: Date) {
  const start = startsAt.getTime();
  const graceEnd = start + CHECK_IN_GRACE_MS;
  return {
    opensAt: new Date(start - CHECK_IN_EARLY_MS),
    closesAt: new Date(
      endsAt ? Math.min(graceEnd, endsAt.getTime()) : graceEnd,
    ),
  };
}

export function isWithinCheckInWindow(
  startsAt: Date,
  now = Date.now(),
  endsAt?: Date,
): boolean {
  const { opensAt, closesAt } = checkInWindow(startsAt, endsAt);
  return now >= opensAt.getTime() && now <= closesAt.getTime();
}

export function validateBookingWindow(
  startsAt: Date,
  endsAt: Date,
  now = Date.now(),
  mode: 'booking' | 'search' = 'booking',
) {
  if (mode === 'booking' && startsAt.getTime() <= now) {
    throw new ApiException(
      400,
      'RESERVATION_IN_PAST',
      'Choose a start time in the future.',
    );
  }
  if (startsAt.getTime() > now + MAX_BOOKING_HORIZON_MS) {
    throw new ApiException(
      400,
      'BOOKING_HORIZON',
      'Choose a date within the next 30 days.',
    );
  }
  if (
    mode === 'booking' &&
    endsAt.getTime() - startsAt.getTime() < MIN_BOOKING_DURATION_MS
  ) {
    throw new ApiException(
      400,
      'BOOKING_DURATION',
      'A reservation must last at least 15 minutes.',
    );
  }
  if (endsAt.getTime() - startsAt.getTime() > MAX_BOOKING_DURATION_MS) {
    throw new ApiException(
      400,
      'BOOKING_DURATION',
      mode === 'booking'
        ? 'A reservation can last up to eight hours.'
        : 'Search for a period up to eight hours.',
    );
  }
}

export function computePendingExpiresAt(
  startsAt: Date,
  now = Date.now(),
): Date {
  return new Date(Math.min(now + PENDING_EXPIRY_MS, startsAt.getTime()));
}
