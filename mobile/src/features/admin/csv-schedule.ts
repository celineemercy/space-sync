import type { ImportClassScheduleRow } from "./repository";

const MAX_EXPANDED_SESSIONS = 500;

function splitCsvLine(line: string): string[] | null {
  const cols: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      if (current.trim().length > 0) return null;
      inQuotes = true;
    } else if (ch === ",") {
      cols.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (inQuotes) return null;
  cols.push(current.trim());
  return cols;
}

function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function parseWallMinutes(value: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(":").map(Number);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Parse CSV lines formatted as:
 *   roomCode,title,date,startTime,endTime[,repeatWeeks]
 * Supports RFC-4180 quoted fields, ignores blank lines and an optional header row starting with "roomCode".
 */
export function parseClassScheduleCsv(raw: string): {
  rows: ImportClassScheduleRow[];
  error: string | null;
} {
  const indexedLines = raw
    .split(/\r?\n/)
    .map((line, index) => ({ text: line.trim(), lineNo: index + 1 }))
    .filter((entry) => entry.text.length > 0);

  if (indexedLines.length === 0) {
    return { rows: [], error: "Paste at least one CSV row." };
  }

  const rows: ImportClassScheduleRow[] = [];
  let expandedCount = 0;

  for (let i = 0; i < indexedLines.length; i++) {
    const { text: line, lineNo } = indexedLines[i];
    if (i === 0 && /^"?roomcode"?\s*,/i.test(line)) continue;
    const cols = splitCsvLine(line);
    if (!cols || cols.length < 5 || cols.length > 6) {
      return {
        rows: [],
        error: `Line ${lineNo}: expected roomCode,title,date,startTime,endTime[,repeatWeeks].`,
      };
    }
    const [roomCode, title, date, startTime, endTime, repeatRaw] = cols;
    if (!roomCode || title.length < 2) {
      return {
        rows: [],
        error: `Line ${lineNo}: roomCode and title (min 2 chars) are required.`,
      };
    }
    if (!isValidCalendarDate(date)) {
      return {
        rows: [],
        error: `Line ${lineNo}: date must be a valid YYYY-MM-DD calendar date.`,
      };
    }
    const startMin = parseWallMinutes(startTime);
    const endMin = parseWallMinutes(endTime);
    if (startMin === null || endMin === null) {
      return {
        rows: [],
        error: `Line ${lineNo}: startTime and endTime must be valid 24-hour HH:mm times.`,
      };
    }
    if (endMin <= startMin) {
      return {
        rows: [],
        error: `Line ${lineNo}: endTime must be after startTime.`,
      };
    }
    let repeatWeeks: number | undefined;
    if (repeatRaw) {
      const parsed = Number(repeatRaw);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) {
        return {
          rows: [],
          error: `Line ${lineNo}: repeatWeeks must be an integer between 1 and 20.`,
        };
      }
      repeatWeeks = parsed;
    }
    expandedCount += repeatWeeks ?? 1;
    if (expandedCount > MAX_EXPANDED_SESSIONS) {
      return {
        rows: [],
        error: `Import expands to more than ${MAX_EXPANDED_SESSIONS} sessions.`,
      };
    }
    rows.push({
      roomCode: roomCode.toUpperCase(),
      title,
      date,
      startTime,
      endTime,
      ...(repeatWeeks !== undefined ? { repeatWeeks } : {}),
    });
  }

  if (rows.length === 0) {
    return { rows: [], error: "No schedule rows found after the header." };
  }
  return { rows, error: null };
}
