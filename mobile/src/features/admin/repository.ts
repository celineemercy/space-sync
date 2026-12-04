import { apiRequest } from "@/lib/api";
import type { AdminReservation, Reservation } from "@/types/domain";

export function listAdminRequests(
  token: string | null | undefined,
  status?: string,
  page = 1,
  date?: string,
) {
  const query = new URLSearchParams({
    page: String(page),
    ...(status ? { status } : {}),
    ...(date ? { date } : {}),
  });
  return apiRequest<{
    items: AdminReservation[];
    total: number;
    page: number;
  }>(`/reservations/admin?${query}`, {}, token);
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
