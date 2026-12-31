import { apiRequest } from "@/lib/api";
import type { AvailabilityInput, Reservation, Room } from "@/types/domain";
import { reservationDocumentMime } from "@/features/reservations/document";
import type { CreateReservationInput } from "@/features/reservations/repository";
export type Upload = NonNullable<CreateReservationInput["document"]>;
export type Suggestion = {
  kind: "ROOM" | "TIME";
  room: Room;
  startsAt: string;
  endsAt: string;
};
export type ChangeRequest = {
  id: string;
  reservationId: string;
  roomId: string;
  room: Room;
  startsAt: string;
  endsAt: string;
  originalRoomCode: string;
  originalRoomId: string;
  originalStartsAt: string;
  originalEndsAt: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "WITHDRAWN" | "EXPIRED";
  rejectionReason: string | null;
  document: { mime: string; name: string };
  reservation: Reservation;
};
export type IssueStatus = "NEW" | "IN_PROGRESS" | "RESOLVED" | "REJECTED";
export type FacilityIssue = {
  id: string;
  description: string;
  status: IssueStatus;
  createdAt: string;
  updatedAt: string;
  room: Pick<Room, "id" | "code" | "name" | "location">;
  photo: { mime: string; name: string } | null;
  updates: {
    id: string;
    status: IssueStatus;
    note: string | null;
    createdAt: string;
  }[];
};
export const issueLabels: Record<IssueStatus, string> = {
  NEW: "Baru",
  IN_PROGRESS: "Diproses",
  RESOLVED: "Selesai",
  REJECTED: "Ditolak",
};
export function appendUpload(body: FormData, field: string, file: Upload) {
  body.append(
    field,
    file.file ??
      ({
        uri: file.uri,
        name: file.name,
        type: reservationDocumentMime(file),
      } as unknown as Blob),
  );
}
export const bookingTools = {
  changePage: (id?: string, cursor?: string, pendingOnly?: boolean, token?: string | null) => {
    const query = new URLSearchParams(); if (id) query.set("reservationId", id); if (cursor) query.set("cursor", cursor); if (pendingOnly) query.set("status", "PENDING");
    return apiRequest<{ items: ChangeRequest[]; nextCursor: string | null }>(`/reservation-changes/page?${query}`, {}, token);
  },
  alternatives: (
    input: AvailabilityInput & { roomId?: string; reservationId?: string },
    token?: string | null,
  ) => {
    const query = new URLSearchParams({
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    });
    if (input.roomId) query.set("roomId", input.roomId);
    if (input.reservationId) query.set("reservationId", input.reservationId);
    if (input.minCapacity) query.set("minCapacity", String(input.minCapacity));
    if (input.facilityIds?.length)
      query.set("facilityIds", input.facilityIds.join(","));
    return apiRequest<{ suggestions: Suggestion[]; timeZone?: string }>(
      `/rooms/alternatives?${query}`,
      {},
      token,
    );
  },
  submitChange: (
    id: string,
    input: {
      roomId: string;
      startsAt: string;
      endsAt: string;
      facilityIds: string[];
      document: Upload;
    },
    token?: string | null,
  ) => {
    const body = new FormData();
    body.append("roomId", input.roomId);
    body.append("startsAt", input.startsAt);
    body.append("endsAt", input.endsAt);
    body.append("facilityIds", JSON.stringify(input.facilityIds));
    appendUpload(body, "document", input.document);
    return apiRequest<Reservation>(
      `/reservation-changes/reservation/${encodeURIComponent(id)}`,
      { method: "POST", body },
      token,
    );
  },
  changes: (id?: string, token?: string | null) =>
    apiRequest<ChangeRequest[]>(
      `/reservation-changes${id ? `?reservationId=${encodeURIComponent(id)}` : ""}`,
      {},
      token,
    ),
  decide: (
    id: string,
    action: "approve" | "reject" | "withdraw",
    reason?: string,
    token?: string | null,
  ) =>
    apiRequest<Reservation>(
      `/reservation-changes/${encodeURIComponent(id)}/${action}`,
      {
        method: "POST",
        body: JSON.stringify(action === "reject" ? { reason } : {}),
      },
      token,
    ),
  issues: (status?: IssueStatus, cursor?: string, token?: string | null) => {
    const query = new URLSearchParams();
    if (status) query.set("status", status);
    if (cursor) query.set("cursor", cursor);
    return apiRequest<{ items: FacilityIssue[]; nextCursor: string | null }>(
      `/facility-issues/page?${query}`,
      {},
      token,
    );
  },
  createIssue: (
    roomId: string,
    description: string,
    photo?: Upload,
    token?: string | null,
  ) => {
    const body = new FormData();
    body.append("roomId", roomId);
    body.append("description", description.trim());
    if (photo) appendUpload(body, "photo", photo);
    return apiRequest<FacilityIssue>(
      "/facility-issues",
      { method: "POST", body },
      token,
    );
  },
  updateIssue: (
    id: string,
    status: IssueStatus,
    note: string,
    token?: string | null,
  ) =>
    apiRequest<FacilityIssue>(
      `/facility-issues/${encodeURIComponent(id)}`,
      { method: "PATCH", body: JSON.stringify({ status, note }) },
      token,
    ),
};
