import type { ImportClassScheduleRow } from "./repository";

/**
 * Parse CSV lines formatted as:
 *   roomCode,title,date,startTime,endTime[,repeatWeeks]
 * Ignores blank lines and an optional header row starting with "roomCode".
 */
export function parseClassScheduleCsv(raw: string): {
  rows: ImportClassScheduleRow[];
  error: string | null;
} {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { rows: [], error: "Paste at least one CSV row." };
  }

  const rows: ImportClassScheduleRow[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && /^roomcode\s*,/i.test(line)) continue;
    const cols = line.split(",").map((col) => col.trim());
    if (cols.length < 5) {
      return {
        rows: [],
        error: `Line ${i + 1}: expected roomCode,title,date,startTime,endTime[,repeatWeeks].`,
      };
    }
    const [roomCode, title, date, startTime, endTime, repeatRaw] = cols;
    if (!roomCode || title.length < 2) {
      return {
        rows: [],
        error: `Line ${i + 1}: roomCode and title (min 2 chars) are required.`,
      };
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return { rows: [], error: `Line ${i + 1}: date must be YYYY-MM-DD.` };
    }
    if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
      return {
        rows: [],
        error: `Line ${i + 1}: startTime and endTime must be HH:mm.`,
      };
    }
    let repeatWeeks: number | undefined;
    if (repeatRaw) {
      const parsed = Number(repeatRaw);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) {
        return {
          rows: [],
          error: `Line ${i + 1}: repeatWeeks must be an integer between 1 and 20.`,
        };
      }
      repeatWeeks = parsed;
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
