import { apiRequest, ApiClientError } from "@/lib/api";
import { logRuntime } from "@/lib/runtime-log";
import { cacheRoomSchedule, getCachedRoomSchedule } from "@/storage/database";
import type { CachedRoomSchedule, RoomSchedule } from "@/types/domain";

export const SCHEDULE_TTL = 5 * 60_000;
export function upcomingScheduleDates(now = Date.now()) {
  const date = new Date(now + 7 * 3_600_000);
  date.setUTCHours(0, 0, 0, 0);
  return Array.from({ length: 7 }, (_, index) => new Date(date.getTime() + index * 86_400_000).toISOString().slice(0, 10));
}
type ScheduleRepository = {
  fetch: (roomId: string, date: string, token?: string | null) => Promise<RoomSchedule>;
  read: (roomId: string, date: string) => Promise<CachedRoomSchedule | null>;
  write: typeof cacheRoomSchedule;
};
const repository: ScheduleRepository = {
  fetch: (roomId, date, token) => apiRequest<RoomSchedule>(`/rooms/${encodeURIComponent(roomId)}/schedule?date=${encodeURIComponent(date)}`, {}, token),
  read: getCachedRoomSchedule, write: cacheRoomSchedule,
};
export async function loadDailySchedule(roomId: string, date: string, token?: string | null, source: ScheduleRepository = repository) {
  let cached: CachedRoomSchedule | null = null;
  try { cached = await source.read(roomId, date); }
  catch { logRuntime("warn", "schedule_cache_read_failed"); }
  const age = cached ? Date.now() - Date.parse(cached.updatedAt) : Infinity;
  if (cached && age >= 0 && age < SCHEDULE_TTL) return { ...cached, stale: false };
  try {
    const schedule = await source.fetch(roomId, date, token);
    const updatedAt = new Date().toISOString();
    try { await source.write(roomId, date, schedule, updatedAt); }
    catch { logRuntime("warn", "schedule_cache_write_failed"); }
    return { schedule, updatedAt, stale: false };
  } catch (error) {
    if (cached && error instanceof ApiClientError && ["NETWORK_ERROR", "NETWORK_TIMEOUT"].includes(error.code)) return { ...cached, stale: true };
    throw error;
  }
}

export async function loadWeekSchedule(roomId: string, dates: string[], token?: string | null) {
  if (dates.length !== 7) throw new Error("A schedule week must contain seven dates.");
  try {
    const schedules = await apiRequest<RoomSchedule[]>(`/rooms/${encodeURIComponent(roomId)}/schedule/week?start=${encodeURIComponent(dates[0])}`, {}, token);
    if (!Array.isArray(schedules) || schedules.length !== 7 || schedules.some((item, index) => item.date !== dates[index])) {
      throw new Error("The room schedule response is incomplete.");
    }
    const updatedAt = new Date().toISOString();
    await Promise.all(schedules.map((schedule) => cacheRoomSchedule(roomId, schedule.date, schedule, updatedAt).catch(() => logRuntime("warn", "schedule_cache_write_failed"))));
    return schedules.map((schedule) => ({ schedule, updatedAt, stale: false }));
  } catch (error) {
    if (error instanceof ApiClientError && error.statusCode === 404) {
      return Promise.all(dates.map((date) => loadDailySchedule(roomId, date, token)));
    }
    if (error instanceof ApiClientError && ["NETWORK_ERROR", "NETWORK_TIMEOUT"].includes(error.code)) {
      const cached = await Promise.all(dates.map((date) => getCachedRoomSchedule(roomId, date).catch(() => null)));
      if (cached.every((item) => item !== null)) return cached.map((item) => ({ ...item!, stale: true }));
    }
    throw error;
  }
}
