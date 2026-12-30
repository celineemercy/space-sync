import { ApiException } from './api-exception.js';

export const CAMPUS_TIME_ZONE = 'Asia/Jakarta';
const DAY = 86_400_000;

export function campusTimeZone(): string {
  return process.env.CAMPUS_TIMEZONE?.trim() || CAMPUS_TIME_ZONE;
}

function zonedParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: pick('hour') === 24 ? 0 : pick('hour'),
    minute: pick('minute'),
    second: pick('second'),
  };
}

export function campusDateTime(date: string, timeZone: string, hour = 0): Date {
  const [year, month, day] = date.split('-').map(Number);
  const targetUtc = Date.UTC(year, month - 1, day, hour, 0, 0);
  const offsetAt = (ms: number) => {
    const p = zonedParts(new Date(ms), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  };
  let candidate = targetUtc - offsetAt(targetUtc);
  const refined = targetUtc - offsetAt(candidate);
  if (refined !== candidate) candidate = refined;
  return new Date(candidate);
}

export function campusDate(now = new Date(), timeZone = campusTimeZone()) {
  const p = zonedParts(now, timeZone);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function campusDay(date = campusDate(), timeZone = campusTimeZone()) {
  const calendar = new Date(`${date}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(calendar.getTime()) ||
    calendar.toISOString().slice(0, 10) !== date
  ) {
    throw new ApiException(
      400,
      'INVALID_DATE',
      'Use a valid date in YYYY-MM-DD format.',
    );
  }
  const nextDate = new Date(calendar.getTime() + DAY).toISOString().slice(0, 10);
  const startsAt = campusDateTime(date, timeZone);
  const endsAt = campusDateTime(nextDate, timeZone);
  return { date, startsAt, endsAt };
}

export function campusWeek(now = new Date(), timeZone = campusTimeZone()) {
  const calendar = new Date(`${campusDate(now, timeZone)}T00:00:00Z`);
  calendar.setUTCDate(calendar.getUTCDate() - ((calendar.getUTCDay() + 6) % 7));
  const startDate = calendar.toISOString().slice(0, 10);
  const endCalendar = new Date(calendar.getTime() + 7 * DAY);
  const endDate = endCalendar.toISOString().slice(0, 10);
  const start = campusDay(startDate, timeZone);
  return { ...start, endsAt: campusDateTime(endDate, timeZone) };
}
