import { apiRequest } from "@/lib/api";
import { parseRoom, parseRooms } from "@/features/rooms/model";
import type {
  AdminClassSchedule,
  AdminReservation,
  AdminUser,
  Facility,
  Reservation,
  Room,
  RoomStatus,
} from "@/types/domain";

export function listAdminRequests(
  token: string | null | undefined,
  status?: string,
  page = 1,
  date?: string,
  search?: string,
  roomId?: string,
) {
  const query = new URLSearchParams({
    page: String(page),
    ...(status ? { status } : {}),
    ...(date ? { date } : {}),
    ...(search?.trim() ? { search: search.trim() } : {}),
    ...(roomId ? { roomId } : {}),
  });
  return apiRequest<{
    items: AdminReservation[];
    total: number;
    page: number;
  }>(`/reservations/admin?${query}`, {}, token);
}

export function cancelAffectedReservations(
  token: string | null | undefined,
  roomId: string,
  reason?: string,
) {
  return apiRequest<{ roomId: string; cancelledCount: number }>(
    `/reservations/admin/rooms/${encodeURIComponent(roomId)}/cancel-affected`,
    {
      method: "POST",
      body: JSON.stringify(reason ? { reason } : {}),
    },
    token,
  );
}

export type AdminStats = {
  timeZone: string;
  date: string;
  weekStart: string;
  pendingToday: number;
  confirmedThisWeek: number;
  busiestRoom: { id: string; code: string; name: string; bookings: number } | null;
};

export function getAdminStats(token: string | null | undefined) {
  return apiRequest<AdminStats>("/admin/stats", {}, token);
}

export function getAdminRequest(
  token: string | null | undefined,
  id: string,
) {
  return apiRequest<AdminReservation>(
    `/reservations/admin/${encodeURIComponent(id)}`,
    {},
    token,
  );
}

export function decideRequest(
  token: string | null | undefined,
  id: string,
  decision: "approve" | "reject",
  reason?: string,
) {
  return apiRequest<Reservation>(
    `/reservations/admin/${encodeURIComponent(id)}/${decision}`,
    {
      method: "PATCH",
      body: JSON.stringify(reason ? { reason } : {}),
    },
    token,
  );
}

export type AdminRoomInput = {
  code: string;
  name: string;
  location: string;
  capacity: number;
  description?: string | null;
  status?: RoomStatus;
  statusNote?: string | null;
  requiresApproval?: boolean;
  autoApproveMaxMinutes?: number | null;
  facilityNames?: string[];
};

export type AdminRoomUpdateResult = Room & {
  affectedUpcomingReservations?: number;
};

export async function listAdminRooms(token: string | null | undefined): Promise<Room[]> {
  return parseRooms(await apiRequest<unknown>("/rooms", {}, token));
}

export function listFacilities(token: string | null | undefined): Promise<Facility[]> {
  return apiRequest<Facility[]>("/rooms/facilities", {}, token);
}

export async function createAdminRoom(
  token: string | null | undefined,
  input: AdminRoomInput,
): Promise<Room> {
  return parseRoom(
    await apiRequest<unknown>(
      "/rooms",
      { method: "POST", body: JSON.stringify(input) },
      token,
    ),
  );
}

export async function updateAdminRoom(
  token: string | null | undefined,
  roomId: string,
  input: Partial<AdminRoomInput>,
): Promise<AdminRoomUpdateResult> {
  const response = await apiRequest<
    Room & { affectedUpcomingReservations?: number }
  >(
    `/rooms/${encodeURIComponent(roomId)}`,
    { method: "PATCH", body: JSON.stringify(input) },
    token,
  );
  return {
    ...parseRoom(response),
    affectedUpcomingReservations: response.affectedUpcomingReservations,
  };
}

export async function uploadAdminRoomPreview(
  token: string | null | undefined,
  roomId: string,
  image: { uri: string; name: string; mimeType: string; file?: File },
): Promise<Room> {
  const body = new FormData();
  body.append(
    "image",
    image.file ??
      ({
        uri: image.uri,
        name: image.name,
        type: image.mimeType,
      } as unknown as Blob),
  );
  return parseRoom(
    await apiRequest<unknown>(
      `/rooms/${encodeURIComponent(roomId)}/preview`,
      { method: "POST", body },
      token,
    ),
  );
}

export async function deleteAdminRoomPreview(
  token: string | null | undefined,
  roomId: string,
): Promise<Room> {
  return parseRoom(
    await apiRequest<unknown>(
      `/rooms/${encodeURIComponent(roomId)}/preview`,
      { method: "DELETE" },
      token,
    ),
  );
}

export async function uploadAdminRoomImage(
  token: string | null | undefined,
  roomId: string,
  image: { uri: string; name: string; mimeType: string; file?: File },
  options?: { caption?: string; isCover?: boolean },
): Promise<Room> {
  const body = new FormData();
  body.append(
    "image",
    image.file ??
      ({
        uri: image.uri,
        name: image.name,
        type: image.mimeType,
      } as unknown as Blob),
  );
  if (options?.caption?.trim()) {
    body.append("caption", options.caption.trim());
  }
  if (typeof options?.isCover === "boolean") {
    body.append("isCover", String(options.isCover));
  }
  return parseRoom(
    await apiRequest<unknown>(
      `/rooms/${encodeURIComponent(roomId)}/images`,
      { method: "POST", body },
      token,
    ),
  );
}

export async function updateAdminRoomImage(
  token: string | null | undefined,
  roomId: string,
  imageId: string,
  input: { caption?: string | null; isCover?: boolean },
): Promise<Room> {
  return parseRoom(
    await apiRequest<unknown>(
      `/rooms/${encodeURIComponent(roomId)}/images/${encodeURIComponent(imageId)}`,
      { method: "PATCH", body: JSON.stringify(input) },
      token,
    ),
  );
}

export async function reorderAdminRoomImages(
  token: string | null | undefined,
  roomId: string,
  imageIds: string[],
): Promise<Room> {
  return parseRoom(
    await apiRequest<unknown>(
      `/rooms/${encodeURIComponent(roomId)}/images/reorder`,
      { method: "PUT", body: JSON.stringify({ imageIds }) },
      token,
    ),
  );
}

export async function deleteAdminRoomImage(
  token: string | null | undefined,
  roomId: string,
  imageId: string,
): Promise<Room> {
  return parseRoom(
    await apiRequest<unknown>(
      `/rooms/${encodeURIComponent(roomId)}/images/${encodeURIComponent(imageId)}`,
      { method: "DELETE" },
      token,
    ),
  );
}

export type AdminUserListResponse = {
  items: AdminUser[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
};

export function listAdminUsers(
  token: string | null | undefined,
  params?: { role?: "ADMIN" | "STUDENT"; search?: string; page?: number; limit?: number },
): Promise<AdminUserListResponse> {
  const query = new URLSearchParams({
    page: String(params?.page ?? 1),
    limit: String(params?.limit ?? 20),
    ...(params?.role ? { role: params.role } : {}),
    ...(params?.search?.trim() ? { search: params.search.trim() } : {}),
  });
  return apiRequest<AdminUserListResponse>(
    `/admin/users?${query.toString()}`,
    {},
    token,
  );
}

export function createAdminUser(
  token: string | null | undefined,
  input: { email: string; password: string },
): Promise<AdminUser> {
  return apiRequest<AdminUser>(
    "/admin/users",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export function updateAdminUserRole(
  token: string | null | undefined,
  userId: string,
  role: "ADMIN" | "STUDENT",
): Promise<AdminUser> {
  return apiRequest<AdminUser>(
    `/admin/users/${encodeURIComponent(userId)}/role`,
    { method: "PATCH", body: JSON.stringify({ role }) },
    token,
  );
}

export function resetAdminUserPassword(
  token: string | null | undefined,
  userId: string,
  password: string,
): Promise<{ updated: boolean; id: string }> {
  return apiRequest<{ updated: boolean; id: string }>(
    `/admin/users/${encodeURIComponent(userId)}/password`,
    { method: "PATCH", body: JSON.stringify({ password }) },
    token,
  );
}

export type ClassScheduleListResponse = {
  items: AdminClassSchedule[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
};

export function listClassSchedules(
  token: string | null | undefined,
  roomId?: string,
  page = 1,
): Promise<ClassScheduleListResponse> {
  const params = new URLSearchParams({ page: String(page), limit: "50" });
  if (roomId) params.set("roomId", roomId);
  return apiRequest<ClassScheduleListResponse>(
    `/class-schedules?${params.toString()}`,
    {},
    token,
  );
}

export function createClassSchedule(
  token: string | null | undefined,
  input: {
    roomId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    repeatWeeks?: number;
  },
): Promise<{ createdCount: number; affectedReservations: number }> {
  return apiRequest<{ createdCount: number; affectedReservations: number }>(
    "/class-schedules",
    { method: "POST", body: JSON.stringify(input) },
    token,
  );
}

export function deleteClassSchedule(
  token: string | null | undefined,
  scheduleId: string,
): Promise<{ deleted: boolean; id: string }> {
  return apiRequest<{ deleted: boolean; id: string }>(
    `/class-schedules/${encodeURIComponent(scheduleId)}`,
    { method: "DELETE" },
    token,
  );
}

export type ImportClassScheduleRow = {
  roomCode: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  repeatWeeks?: number;
};

export function importClassSchedules(
  token: string | null | undefined,
  items: ImportClassScheduleRow[],
): Promise<{ createdCount: number; affectedReservations: number }> {
  return apiRequest<{ createdCount: number; affectedReservations: number }>(
    "/class-schedules/import",
    { method: "POST", body: JSON.stringify({ items }) },
    token,
  );
}
