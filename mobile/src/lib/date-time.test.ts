import { campusDateKey, campusTimeRange, combineDateAndTime, fromCampusInstant, isFutureStart, isValidRange, toCampusInstant } from "./date-time";

describe("date and time helpers", () => {
  it("interprets picker wall time as Jakarta time", () => {
    const picked = new Date(2026, 8, 21, 9, 0);
    expect(toCampusInstant(picked).toISOString()).toBe("2026-09-21T02:00:00.000Z");
  });

  it("keeps 09:00 Jakarta when the device timezone differs", () => {
    const previous = process.env.TZ;
    try {
      for (const zone of ["Asia/Makassar", "America/Los_Angeles"]) {
        process.env.TZ = zone;
        const picked = new Date(2030, 0, 15, 9, 0);
        expect(toCampusInstant(picked).toISOString()).toBe("2030-01-15T02:00:00.000Z");
      }
    } finally {
      process.env.TZ = previous;
    }
  });
  it("combines the selected date with the selected local time", () => {
    const date = new Date(2026, 8, 21, 0, 0);
    const time = new Date(2026, 0, 1, 13, 45);
    const result = combineDateAndTime(date, time);
    expect(result.getFullYear()).toBe(2026);
    expect(result.getMonth()).toBe(8);
    expect(result.getDate()).toBe(21);
    expect(result.getHours()).toBe(13);
    expect(result.getMinutes()).toBe(45);
  });

  it("uses the Makassar calendar date and round-trips a preset UTC instant", () => {
    const start = new Date("2030-01-01T16:15:00Z");
    const end = new Date("2030-01-01T17:00:00Z");
    expect(campusDateKey(start, "Asia/Jakarta")).toBe("2030-01-01");
    expect(campusDateKey(start, "Asia/Makassar")).toBe("2030-01-02");
    expect(campusTimeRange(start, end, "Asia/Makassar")).toMatch(/00[.:]15.*01[.:]00/);
    expect(toCampusInstant(fromCampusInstant(start, "Asia/Makassar"), "Asia/Makassar")).toEqual(start);
  });

  it("rejects skipped and repeated times in the configured campus zone", () => {
    expect(+toCampusInstant(new Date(2030, 2, 10, 2, 30), "America/New_York")).toBeNaN();
    expect(+toCampusInstant(new Date(2030, 10, 3, 1, 30), "America/New_York")).toBeNaN();
  });

  it("accepts increasing ranges and rejects equal or reversed ranges", () => {
    const first = new Date("2026-09-21T08:00:00.000Z");
    const second = new Date("2026-09-21T10:00:00.000Z");
    expect(isValidRange(first, second)).toBe(true);
    expect(isValidRange(second, first)).toBe(false);
    expect(isValidRange(first, first)).toBe(false);
  });

  it("requires a future start time", () => {
    const now = Date.parse("2030-01-01T09:00:00Z");
    expect(isFutureStart(new Date("2030-01-01T10:00:00Z"), now)).toBe(true);
    expect(isFutureStart(new Date("2030-01-01T08:00:00Z"), now)).toBe(false);
  });
});
