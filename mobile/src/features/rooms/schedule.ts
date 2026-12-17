import { apiRequest, ApiClientError } from "@/lib/api";
import { logRuntime } from "@/lib/runtime-log";
import {
  cacheRoomSchedule,
  cacheRoomWeek,
  getCachedRoomWeek,
  getCachedRoomSchedule,
} from "@/storage/database";
import type { CachedRoomSchedule, RoomSchedule } from "@/types/domain";

export const SCHEDULE_TTL = 5 * 60_000;
function datesFrom(start: string) {
  const midnight = Date.parse(`${start}T00:00:00Z`);
  return Array.from({ length: 7 }, (_, index) =>
    new Date(midnight + index * 86_400_000).toISOString().slice(0, 10),
  );
}

export function upcomingScheduleDates(now = Date.now(), timeZone = "Asia/Jakarta") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return datesFrom(`${part("year")}-${part("month")}-${part("day")}`);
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

async function fetchWeek(roomId: string, token?: string | null, start?: string) {
  const path = `/rooms/${encodeURIComponent(roomId)}/schedule`;
  const weekUrl = start ? `${path}/week?start=${encodeURIComponent(start)}` : `${path}/week`;
  try {
    return await apiRequest<RoomSchedule[]>(weekUrl, {}, token);
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.statusCode !== 404) throw error;
    const first = start
      ? await repository.fetch(roomId, start, token)
      : await apiRequest<RoomSchedule>(path, {}, token);
    const rest = await Promise.all(datesFrom(first.date).slice(1).map((date) =>
      repository.fetch(roomId, date, token),
    ));
    return [first, ...rest];
  }
}

export async function loadWeekSchedule(roomId: string, token?: string | null, start?: string) {
  try {
    const schedules = await fetchWeek(roomId, token, start);
    if (!Array.isArray(schedules) || schedules.length !== 7) {
      throw new Error("The room schedule response is incomplete.");
    }
    const dates = datesFrom(schedules[0].date);
    const zone = schedules[0].timeZone;
    upcomingScheduleDates(Date.now(), zone);
    if (!zone || schedules.some((item, index) =>
      item.date !== dates[index] || item.timeZone !== zone || !Array.isArray(item.items),
    )) {
      throw new Error("The room schedule response is incomplete.");
    }
    const updatedAt = new Date().toISOString();
    const week = schedules.map((schedule) => ({ schedule, updatedAt, stale: false }));
    if (!start) {
      await cacheRoomWeek(roomId, week).catch(() => logRuntime("warn", "schedule_cache_write_failed"));
    }
    return week;
  } catch (error) {
    if (error instanceof ApiClientError && ["NETWORK_ERROR", "NETWORK_TIMEOUT"].includes(error.code)) {
      const cached = await getCachedRoomWeek(roomId).catch(() => []);
      const zone = cached[0]?.schedule?.timeZone;
      if (zone) {
        const dates = upcomingScheduleDates(Date.now(), zone);
        if (cached.length === 7 && dates.every((date, index) =>
          cached[index]?.schedule?.date === date && cached[index].schedule.timeZone === zone,
        )) {
          return cached.map((item) => ({ ...item, stale: true }));
        }
      }
    }
    throw error;
  }
}
