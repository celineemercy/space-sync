import { Temporal } from "@js-temporal/polyfill";

const CAMPUS_TIME_ZONE = "Asia/Jakarta";
export function toCampusLabel(
  value: string | Date,
  timeZone = CAMPUS_TIME_ZONE,
  locale = "en-ID",
): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (!Number.isFinite(date.getTime())) return "Invalid date";
  return new Intl.DateTimeFormat(locale === "en" ? "en-ID" : locale, {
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

/** Interpret a picker's device-local fields in the campus time zone. */
export function toCampusInstant(
  localDate: Date,
  timeZone = CAMPUS_TIME_ZONE,
  localTime = localDate,
): Date {
  try {
    const value = Temporal.ZonedDateTime.from(
      {
        timeZone,
        year: localDate.getFullYear(),
        month: localDate.getMonth() + 1,
        day: localDate.getDate(),
        hour: localTime.getHours(),
        minute: localTime.getMinutes(),
      },
      { disambiguation: "reject" },
    );
    return new Date(value.epochMilliseconds);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return new Date(Number.NaN);
  }
}

/** Convert a UTC instant into device-local fields for the date and time pickers. */
export function fromCampusInstant(
  instant: Date,
  timeZone = CAMPUS_TIME_ZONE,
): Date {
  const wall = Temporal.Instant.fromEpochMilliseconds(
    instant.getTime(),
  ).toZonedDateTimeISO(timeZone);
  return new Date(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
}

export function campusPickerTime(instant: Date, timeZone: string): Date {
  const wall = Temporal.Instant.fromEpochMilliseconds(
    instant.getTime(),
  ).toZonedDateTimeISO(timeZone);
  return new Date(2000, 0, 15, wall.hour, wall.minute);
}

export function campusDateKey(instant: Date, timeZone: string): string {
  return Temporal.Instant.fromEpochMilliseconds(instant.getTime())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate()
    .toString();
}

export function campusTimeRange(
  start: Date,
  end: Date,
  timeZone: string,
): string {
  const format = new Intl.DateTimeFormat("en-ID", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  });
  return `${format.format(start)} – ${format.format(end)}`;
}

export function campusTodayStart(
  now = new Date(),
  timeZone = CAMPUS_TIME_ZONE,
): Date {
  const wall = Temporal.Instant.fromEpochMilliseconds(
    now.getTime(),
  ).toZonedDateTimeISO(timeZone);
  return new Date(wall.year, wall.month - 1, wall.day);
}

export function defaultSearchRange(
  now = new Date(),
  timeZone = CAMPUS_TIME_ZONE,
) {
  const startsAt = campusTodayStart(now, timeZone);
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
