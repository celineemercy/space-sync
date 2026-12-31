import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import type { Reservation } from "@/types/domain";

function formatIcsUtc(iso: string): string {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll("\r\n", "\\n")
    .replaceAll("\n", "\\n");
}

export function buildReservationIcs(reservation: Reservation): string {
  const summary = escapeIcsText(
    `${reservation.room.code} · ${reservation.room.name}`,
  );
  const location = escapeIcsText(reservation.room.location);
  const descriptionParts = [
    `Status: ${reservation.status}`,
    reservation.purpose ? `Purpose: ${reservation.purpose}` : null,
    reservation.organization
      ? `Organization: ${reservation.organization}`
      : null,
  ].filter(Boolean);
  const description = escapeIcsText(descriptionParts.join("\n"));

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//space-sync//Campus Room Booking//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${reservation.id}@space-sync.local`,
    `DTSTAMP:${formatIcsUtc(new Date().toISOString())}`,
    `DTSTART:${formatIcsUtc(reservation.startsAt)}`,
    `DTEND:${formatIcsUtc(reservation.endsAt)}`,
    `SUMMARY:${summary}`,
    `LOCATION:${location}`,
    `DESCRIPTION:${description}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
}

export async function shareReservationIcs(
  reservation: Reservation,
): Promise<void> {
  const ics = buildReservationIcs(reservation);
  const safeCode = reservation.room.code.replace(/[^a-zA-Z0-9_-]/g, "_");
  const filename = `space-sync-${safeCode}.ics`;

  if (Platform.OS === "web" && typeof document !== "undefined") {
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } finally {
      URL.revokeObjectURL(url);
    }
    return;
  }

  const baseDir = FileSystem.cacheDirectory ?? FileSystem.documentDirectory;
  if (!baseDir) {
    throw new Error("Calendar export storage is unavailable on this device.");
  }
  const path = `${baseDir}${filename}`;
  await FileSystem.writeAsStringAsync(path, ics, {
    encoding: FileSystem.EncodingType.UTF8,
  });
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error("Calendar sharing is not available on this device.");
  }
  await Sharing.shareAsync(path, {
    mimeType: "text/calendar",
    dialogTitle: "Add booking to calendar",
    UTI: "public.calendar-event",
  });
}
