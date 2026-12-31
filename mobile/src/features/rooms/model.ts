import { z } from "zod";
import { ApiClientError } from "@/lib/api";
import type { AvailabilityResponse, Room } from "@/types/domain";

export const roomStatusSchema = z.enum(["ACTIVE", "MAINTENANCE", "DISABLED"]);

export const roomImageSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  caption: z.string().nullable(),
  sortOrder: z.number().int().min(0),
  isCover: z.boolean(),
});

export const roomSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1),
  name: z.string().min(1),
  location: z.string().min(1),
  capacity: z.number().int().positive(),
  description: z.string().nullable(),
  status: roomStatusSchema.optional(),
  statusNote: z.string().nullable().optional(),
  requiresApproval: z.boolean().optional(),
  autoApproveMaxMinutes: z.number().int().positive().nullable().optional(),
  previewImageUrl: z.string().nullable().optional(),
  imageCount: z.number().int().min(0).optional(),
  images: z.array(roomImageSchema).optional(),
  facilities: z.array(
    z.object({ id: z.string().min(1), name: z.string().min(1) }),
  ),
});

export const availabilitySchema = z.object({
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  rooms: z.array(roomSchema),
});

export function resolvePreviewImageUrl(path?: string | null): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  if (!base) return null;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

function parseResponse<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiClientError(
      "The server returned invalid room data. Please try again.",
      0,
      "INVALID_RESPONSE",
    );
  }
  return result.data;
}

export function parseRoom(value: unknown): Room {
  return parseResponse(roomSchema, value);
}

export function parseRooms(value: unknown): Room[] {
  return parseResponse(z.array(roomSchema), value);
}

export function parseAvailability(value: unknown): AvailabilityResponse {
  return parseResponse(availabilitySchema, value);
}
