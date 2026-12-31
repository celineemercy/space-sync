import type { TranslationKey } from "@/i18n/translations";
import { ApiClientError } from "@/lib/api";
import type { useI18n } from "@/providers/language-provider";

const bookingErrors: Readonly<Partial<Record<string, TranslationKey>>> = {
  NETWORK_ERROR: "bookingNetworkError",
  NETWORK_TIMEOUT: "bookingNetworkError",
  RESERVATION_CONFLICT: "bookingConflict",
  TIME_SLOT_CONFLICT: "bookingConflict",
  CLASS_SCHEDULE_CONFLICT: "bookingConflict",
  WAITLIST_OFFER_UNAVAILABLE: "bookingConflict",
  TOO_MANY_REQUESTS: "bookingRateLimited",
  PENDING_LIMIT: "bookingRateLimited",
  SERVER_BUSY: "bookingRateLimited",
  SESSION_INVALID: "bookingSessionExpired",
  UNAUTHORIZED: "bookingSessionExpired",
  RESERVATION_IN_PAST: "futureStart",
  BOOKING_HORIZON: "bookingHorizon",
  FILE_TOO_LARGE: "invalidBookingDocument",
  PAYLOAD_TOO_LARGE: "invalidBookingDocument",
  INVALID_DOCUMENT: "invalidBookingDocument",
  MISSING_DOCUMENT: "invalidBookingDocument",
  ROOM_NOT_FOUND: "unavailableRoom",
  ROOM_UNAVAILABLE: "unavailableRoom",
};

export function bookingError(
  error: unknown,
  t: ReturnType<typeof useI18n>["t"],
): Error | undefined {
  if (!error) return undefined;
  const key =
    error instanceof ApiClientError
      ? (bookingErrors[error.code] ??
        (error.statusCode === 429
          ? "bookingRateLimited"
          : "bookingRequestFailed"))
      : "bookingRequestFailed";
  return new Error(t(key));
}
