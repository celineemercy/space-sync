import { syncReservationReminders } from "@/features/reminders/reminders";
import type { Reservation } from "@/types/domain";
import { ApiClientError } from "@/lib/api";
import {
  reservationsRepository,
  type CreateReservationInput,
  type ReservationsRepository,
} from "@/features/reservations/repository";

export type ReservationListResult = {
  reservations: Awaited<ReturnType<ReservationsRepository["fetchMine"]>>;
  stale: boolean;
  updatedAt: string | null;
};

export async function loadReservations(
  userId: string,
  accessToken?: string | null,
  repository: ReservationsRepository = reservationsRepository,
): Promise<ReservationListResult> {
  try {
    const reservations = await repository.fetchMine(accessToken);
    await syncReservationReminders?.(reservations)?.catch(() => undefined);
    const cacheUpdate = repository.reconcileActiveCache
      ? repository.reconcileActiveCache(userId, reservations)
      : repository.mergeCache(userId, reservations);
    await cacheUpdate.catch(() => undefined);
    return {
      reservations,
      stale: false,
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    if (!isOfflineError(error)) throw error;
    const cached = await repository.readCache(userId);
    if (cached.reservations.length) {
      return { ...cached, reservations: cached.reservations.filter(isActiveReservation), stale: true };
    }
    throw error;
  }
}

export function createReservation(
  input: CreateReservationInput,
  accessToken?: string | null,
  repository: ReservationsRepository = reservationsRepository,
) {
  return repository.create(input, accessToken);
}

export function cancelReservation(
  reservationId: string,
  accessToken?: string | null,
  repository: ReservationsRepository = reservationsRepository,
) {
  return repository.cancel(reservationId, accessToken);
}

export function isOfflineError(error: unknown) {
  return error instanceof ApiClientError && ["NETWORK_ERROR", "NETWORK_TIMEOUT"].includes(error.code);
}

export async function loadReservation(
  userId: string, id: string, accessToken?: string | null,
  repository: ReservationsRepository = reservationsRepository,
) {
  try {
    const reservation = await repository.fetchById(id, accessToken);
    await syncReservationReminders?.([reservation])?.catch(() => undefined);
    await repository.mergeCache(userId, [reservation]).catch(() => undefined);
    return { reservation, stale: false, updatedAt: new Date().toISOString() };
  } catch (error) {
    if (!isOfflineError(error)) throw error;
    const cached = await repository.readCache(userId);
    const reservation = cached.reservations.find((item) => item.id === id);
    if (!reservation) throw error;
    return { reservation, stale: true, updatedAt: cached.updatedAt };
  }
}

export async function loadReservationHistory(
  userId: string, page: number, accessToken?: string | null,
  repository: ReservationsRepository = reservationsRepository,
) {
  try {
    const result = await repository.fetchPage(page, "HISTORY", accessToken);
    await repository.mergeCache(userId, result.items).catch(() => undefined);
    return { ...result, stale: false, updatedAt: new Date().toISOString() };
  } catch (error) {
    if (!isOfflineError(error) || page !== 1) throw error;
    const cached = await repository.readCache(userId);
    if (!cached.reservations.length) throw error;
    const items = cached.reservations.filter((item) => !isActiveReservation(item)).map((item) =>
      item.status === "PENDING" ? { ...item, status: "EXPIRED" as const } : item);
    return { items, page, limit: items.length, total: items.length, hasMore: false,
      stale: true, updatedAt: cached.updatedAt };
  }
}

function isActiveReservation(item: Reservation) {
  return !item.checkedOutAt && Date.parse(item.endsAt) > Date.now() && (item.status === "CONFIRMED" ||
    (item.status === "PENDING" && (!item.pendingExpiresAt || Date.parse(item.pendingExpiresAt) > Date.now())));
}
