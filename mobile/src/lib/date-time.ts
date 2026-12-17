const CAMPUS_TIME_ZONE = "Asia/Jakarta";

export function toCampusLabel(value: string | Date, timeZone = CAMPUS_TIME_ZONE): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(date.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat("en-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(date);
}

export function combineDateAndTime(date: Date, time: Date): Date {
  const result = new Date(date);
  result.setHours(time.getHours(), time.getMinutes(), 0, 0);
  return result;
}

/** Interpret a picker's device-local date and time as Jakarta wall time. */
export function toCampusInstant(localWallTime: Date): Date {
  return new Date(Date.UTC(
    localWallTime.getFullYear(), localWallTime.getMonth(), localWallTime.getDate(),
    localWallTime.getHours() - 7, localWallTime.getMinutes(), 0, 0,
  ));
}

/** Convert a UTC instant into a device-local Date whose Y/M/D/H/m match Jakarta wall time. */
export function fromCampusInstant(instant: Date): Date {
  const shifted = new Date(instant.getTime() + 7 * 3_600_000);
  return new Date(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    shifted.getUTCHours(),
    shifted.getUTCMinutes(),
    0,
    0,
  );
}

export function campusTodayStart(now = new Date()): Date {
  const campusNow = fromCampusInstant(now);
  campusNow.setHours(0, 0, 0, 0);
  return campusNow;
}

export function defaultSearchRange(now = new Date()) {
  const startsAt = campusTodayStart(now);
  startsAt.setDate(startsAt.getDate() + 1);
  startsAt.setHours(9, 0, 0, 0);
  const endsAt = new Date(startsAt);
  endsAt.setHours(11, 0, 0, 0);
  return { date: startsAt, startsAt, endsAt };
}

export function isValidRange(startsAt: Date, endsAt: Date): boolean {
  return startsAt.getTime() < endsAt.getTime();
}

export function isFutureStart(startsAt: Date, now = Date.now()): boolean {
  return startsAt.getTime() > now;
}
