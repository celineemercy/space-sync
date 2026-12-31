import { Platform } from "react-native";
import { apiRequest } from "@/lib/api";
import { reservationDocumentMime } from "./document";
import {
  cacheReservations,
  getCachedReservations,
  reconcileActiveReservations,
} from "@/storage/database";
import type { Reservation } from "@/types/domain";

export type CreateReservationInput = {
  offerId?: string;
  roomId: string;
  startsAt: string;
  endsAt: string;
  purpose?: string;
  organization?: string;
  expectedAttendees?: number;
  document?: { uri: string; name: string; mimeType: string; size?: number; file?: File };
};

export type ReservationPage = {
  items: Reservation[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
};

export type CachedReservations = {
  reservations: Reservation[];
  updatedAt: string | null;
};

export interface ReservationsRepository {
  fetchMine(
    accessToken?: string | null,
  ): Promise<Reservation[]>;
  fetchPage(page: number, status: "ACTIVE" | "HISTORY", accessToken?: string | null): Promise<ReservationPage>;
  fetchById(id: string, accessToken?: string | null): Promise<Reservation>;
  mergeCache(userId: string, reservations: Reservation[]): Promise<void>;
  reconcileActiveCache?(userId: string, reservations: Reservation[]): Promise<void>;
  create(
    input: CreateReservationInput,
    accessToken?: string | null,
  ): Promise<Reservation>;
  cancel(
    reservationId: string,
    accessToken?: string | null,
  ): Promise<Reservation>;
  checkIn(
    reservationId: string,
    roomCode: string,
    accessToken?: string | null,
    checkInToken?: string,
  ): Promise<Reservation>;
  checkInByRoom(
    roomCode: string,
    accessToken?: string | null,
    checkInToken?: string,
  ): Promise<Reservation>;
  readCache(userId: string): Promise<CachedReservations>;
  replaceCache(userId: string, reservations: Reservation[]): Promise<void>;
}

export const reservationsRepository: ReservationsRepository = {
  fetchMine: async (accessToken) => {
    const reservations: Reservation[] = [];
    let page = 1;
    while (true) {
      const result = await reservationsRepository.fetchPage(page, "ACTIVE", accessToken);
      reservations.push(...result.items);
      if (!result.hasMore) return reservations;
      page++;
    }
  },
  fetchPage: (page, status, accessToken) => apiRequest<ReservationPage>(
    `/reservations/mine/paged?page=${page}&limit=50&status=${status}`, {}, accessToken,
  ),
  fetchById: (id, accessToken) => apiRequest<Reservation>(
    `/reservations/${encodeURIComponent(id)}`, {}, accessToken,
  ),
  mergeCache: (userId, reservations) => cacheReservations(userId, reservations, false),
  reconcileActiveCache: (userId, reservations) =>
    reconcileActiveReservations(userId, reservations),
  create: (input, accessToken) => {
    const body = new FormData();
    body.append("roomId", input.roomId);
    if (input.offerId) body.append("offerId", input.offerId);
    body.append("startsAt", input.startsAt);
    body.append("endsAt", input.endsAt);
    if (input.purpose?.trim()) body.append("purpose", input.purpose.trim());
    if (input.organization?.trim()) body.append("organization", input.organization.trim());
    if (input.expectedAttendees !== undefined) {
      body.append("expectedAttendees", String(input.expectedAttendees));
    }
    if (input.document) {
      const mimeType = reservationDocumentMime(input.document);
      const nativeUri = input.document.uri.startsWith("/")
        ? `file://${input.document.uri}`
        : input.document.uri;
      const uploadPart =
        Platform.OS === "web" && input.document.file
          ? input.document.file
          : ({
              uri: nativeUri,
              name: input.document.name || "document",
              type: mimeType,
            } as unknown as Blob);
      body.append("document", uploadPart);
    }
    return apiRequest<Reservation>("/reservations", { method: "POST", body }, accessToken);
  },
  cancel: (reservationId, accessToken) =>
    apiRequest<Reservation>(
      `/reservations/${encodeURIComponent(reservationId)}/cancel`,
      { method: "PATCH" },
      accessToken,
    ),
  checkIn: (reservationId, roomCode, accessToken, checkInToken) =>
    apiRequest<Reservation>(
      `/reservations/${encodeURIComponent(reservationId)}/check-in`,
      { method: "POST", body: JSON.stringify({ roomCode, checkInToken }) },
      accessToken,
    ),
  checkInByRoom: (roomCode, accessToken, checkInToken) =>
    apiRequest<Reservation>(
      "/reservations/check-in-by-room",
      { method: "POST", body: JSON.stringify({ roomCode, checkInToken }) },
      accessToken,
    ),
  readCache: getCachedReservations,
  replaceCache: cacheReservations,
};
