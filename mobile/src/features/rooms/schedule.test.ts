import { loadDailySchedule, loadWeekSchedule, SCHEDULE_TTL, upcomingScheduleDates } from "./schedule";
import { ApiClientError, apiRequest } from "@/lib/api";
import { cacheRoomWeek, getCachedRoomWeek } from "@/storage/database";
jest.mock("@/storage/database", () => ({
  cacheRoomSchedule: jest.fn(), getCachedRoomSchedule: jest.fn(),
  cacheRoomWeek: jest.fn().mockResolvedValue(undefined), getCachedRoomWeek: jest.fn(),
}));
jest.mock("@/lib/api", () => ({ ...jest.requireActual("@/lib/api"), apiRequest: jest.fn() }));
const schedule = { date: "2030-01-01", timeZone: "Asia/Jakarta", items: [] };
const cached = { schedule, updatedAt: "2030-01-01T00:00:00.000Z" };
beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(new Date(cached.updatedAt)); });
afterEach(() => jest.useRealTimers());
it("uses fresh persistent cache and refreshes exactly at the five-minute boundary", async () => {
  const source = { read: jest.fn().mockResolvedValue(cached), write: jest.fn(), fetch: jest.fn().mockResolvedValue(schedule) };
  expect((await loadDailySchedule("r", schedule.date, "token", source)).stale).toBe(false);
  expect(source.fetch).not.toHaveBeenCalled();
  jest.setSystemTime(Date.now() + SCHEDULE_TTL);
  await loadDailySchedule("r", schedule.date, "token", source);
  expect(source.fetch).toHaveBeenCalledWith("r", schedule.date, "token");
  expect(source.write).toHaveBeenCalled();
});
it("shows expired empty schedules as stale only on network failure", async () => {
  jest.setSystemTime(Date.now() + SCHEDULE_TTL + 1);
  const source = { read: jest.fn().mockResolvedValue(cached), write: jest.fn(), fetch: jest.fn().mockRejectedValue(new ApiClientError("offline", 0, "NETWORK_ERROR")) };
  await expect(loadDailySchedule("r", schedule.date, "token", source)).resolves.toMatchObject({ stale: true, schedule: { items: [] } });
  source.fetch.mockRejectedValue(new ApiClientError("unauthorized", 401, "UNAUTHORIZED"));
  await expect(loadDailySchedule("r", schedule.date, "token", source)).rejects.toMatchObject({ statusCode: 401 });
});
it("does not lose fresh network results when local cache writing fails", async () => {
  const source = { read: jest.fn().mockResolvedValue(null), write: jest.fn().mockRejectedValue(new Error("storage")), fetch: jest.fn().mockResolvedValue(schedule) };
  await expect(loadDailySchedule("r", schedule.date, "token", source)).resolves.toMatchObject({ schedule, stale: false });
});
it("generates seven campus dates across a UTC date boundary", () => {
  const dates = upcomingScheduleDates(Date.parse("2026-11-19T18:00:00Z"));
  expect(dates).toHaveLength(7);
  expect(dates[0]).toBe("2026-11-20");
  expect(dates[6]).toBe("2026-11-26");
});

it("uses the server schedule week and validates the offline week against campus midnight", async () => {
  const midnightMakassar = Date.parse("2030-01-01T16:10:00Z");
  jest.setSystemTime(midnightMakassar);
  const schedules = upcomingScheduleDates(midnightMakassar, "Asia/Makassar")
    .map((date) => ({ date, timeZone: "Asia/Makassar", items: [] }));
  expect(schedules[0].date).toBe("2030-01-02");
  expect(upcomingScheduleDates(midnightMakassar, "Asia/Jakarta")[0]).toBe("2030-01-01");

  jest.mocked(apiRequest).mockResolvedValueOnce(schedules);
  const week = await loadWeekSchedule("r", "token");
  expect(apiRequest).toHaveBeenCalledWith("/rooms/r/schedule/week", {}, "token");
  expect(cacheRoomWeek).toHaveBeenCalledWith("r", week);

  const offline = new ApiClientError("offline", 0, "NETWORK_ERROR");
  jest.mocked(apiRequest).mockRejectedValueOnce(offline);
  jest.mocked(getCachedRoomWeek).mockResolvedValueOnce(week);
  expect((await loadWeekSchedule("r", "token")).every((day) => day.stale)).toBe(true);

  jest.setSystemTime(midnightMakassar + 86_400_000);
  jest.mocked(apiRequest).mockRejectedValueOnce(offline);
  jest.mocked(getCachedRoomWeek).mockResolvedValueOnce(week);
  await expect(loadWeekSchedule("r", "token")).rejects.toBe(offline);
});
