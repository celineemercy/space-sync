import type { ThemeColors } from "@/constants/theme";

export function formatReservationStatus(value: string) {
  if (value === "ALL") return "All statuses";
  if (value === "HISTORY") return "History";
  if (value === "NO_SHOW") return "No-show";
  return value.charAt(0) + value.slice(1).toLowerCase();
}

export function campusDateOffset(
  daysOffset: number,
  timeZone = "Asia/Jakarta",
): string {
  const target = new Date(Date.now() + daysOffset * 86_400_000);
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(target);
  } catch {
    const campusMs = target.getTime() + 7 * 3_600_000;
    return new Date(campusMs).toISOString().slice(0, 10);
  }
}

export const ADMIN_RESERVATION_STATUSES = [
  "PENDING",
  "CONFIRMED",
  "REJECTED",
  "EXPIRED",
  "CANCELLED",
  "NO_SHOW",
  "HISTORY",
  "ALL",
] as const;

export const ADMIN_ROOM_STATUS_FILTERS = [
  { id: "ALL", label: "All" },
  { id: "ACTIVE", label: "Active" },
  { id: "MAINTENANCE", label: "Renovation" },
  { id: "DISABLED", label: "Disabled" },
] as const;

export type RoomStatusFilter = (typeof ADMIN_ROOM_STATUS_FILTERS)[number]["id"];

export function statusBadgeStyle(status: string, colors: ThemeColors) {
  if (status === "CONFIRMED") {
    return {
      bg: colors.successSurface,
      border: colors.successBorder,
      text: colors.success,
    };
  }
  if (status === "PENDING") {
    return {
      bg: colors.warningSurface,
      border: colors.warningBorder,
      text: colors.warning,
    };
  }
  if (status === "REJECTED") {
    return {
      bg: colors.dangerSurface,
      border: colors.dangerBorder,
      text: colors.danger,
    };
  }
  return {
    bg: colors.neutralSurface,
    border: colors.border,
    text: colors.neutral,
  };
}
