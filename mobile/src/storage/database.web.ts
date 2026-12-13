import type {
  AvailabilityResponse,
  CachedRoomSchedule,
  Reservation,
  Room,
  RoomSchedule,
} from "@/types/domain";

const ROOMS_KEY = "space-sync.cached-rooms";
const ROOMS_UPDATED_AT_KEY = "space-sync.cached-rooms-updated-at";
const AVAILABILITY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_AVAILABILITY_ENTRIES_PER_USER = 20;

const campusToday = () =>
  new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

type CachedAvailabilityEntry = {
  value: AvailabilityResponse;
  updatedAt: string;
};

function localStore(): Storage | null {
  return typeof window === "undefined" ? null : window.localStorage;
}

function sessionStore(): Storage | null {
  return typeof window === "undefined" ? null : window.sessionStorage;
}

function isAvailabilityFresh(entry: CachedAvailabilityEntry, now = Date.now()): boolean {
  const endsAtMs = Date.parse(entry.value?.endsAt ?? "");
  const updatedAtMs = Date.parse(entry.updatedAt ?? "");
  if (!Number.isFinite(endsAtMs) || !Number.isFinite(updatedAtMs)) return false;
  return endsAtMs > now && now - updatedAtMs <= AVAILABILITY_CACHE_TTL_MS;
}

function scrubLegacyReservationStorage(store: Storage | null, userId?: string) {
  if (!store) return;
  const prefixes = userId
    ? [
        `space-sync.cached-reservations:${userId}`,
        `space-sync.cached-reservations-updated-at:${userId}`,
      ]
    : [
        "space-sync.cached-reservations:",
        "space-sync.cached-reservations-updated-at:",
      ];
  for (let index = store.length - 1; index >= 0; index--) {
    const key = store.key(index);
    if (key && prefixes.some((prefix) => key === prefix || key.startsWith(prefix))) {
      store.removeItem(key);
    }
  }
}

function pruneExpiredRoomSchedules(store: Storage | null) {
  if (!store) return;
  const today = campusToday();
  for (let index = store.length - 1; index >= 0; index--) {
    const key = store.key(index);
    if (key?.startsWith("space-sync.room-schedule:") && key.slice(-10) < today) {
      store.removeItem(key);
    }
  }
}

function pruneExpiredAvailability(store: Storage | null, userId?: string) {
  if (!store) return;
  const prefix = userId
    ? `space-sync.availability:${userId}:`
    : "space-sync.availability:";
  const now = Date.now();
  const freshByUser = new Map<string, { key: string; updatedAtMs: number }[]>();

  for (let index = store.length - 1; index >= 0; index--) {
    const key = store.key(index);
    if (!key?.startsWith(prefix)) continue;
    const raw = store.getItem(key);
    if (!raw) {
      store.removeItem(key);
      continue;
    }
    try {
      const parsed = JSON.parse(raw) as CachedAvailabilityEntry;
      if (!isAvailabilityFresh(parsed, now)) {
        store.removeItem(key);
        continue;
      }
      const keyUser = key.split(":")[1] ?? "";
      const list = freshByUser.get(keyUser) ?? [];
      list.push({ key, updatedAtMs: Date.parse(parsed.updatedAt) });
      freshByUser.set(keyUser, list);
    } catch {
      store.removeItem(key);
    }
  }

  for (const list of freshByUser.values()) {
    if (list.length <= MAX_AVAILABILITY_ENTRIES_PER_USER) continue;
    list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    for (const overflow of list.slice(MAX_AVAILABILITY_ENTRIES_PER_USER)) {
      store.removeItem(overflow.key);
    }
  }
}

export async function cacheRoomSchedule(
  roomId: string,
  date: string,
  schedule: RoomSchedule,
  updatedAt = new Date().toISOString(),
) {
  const store = localStore();
  pruneExpiredRoomSchedules(store);
  if (date < campusToday()) return;
  store?.setItem(
    `space-sync.room-schedule:${roomId}:${date}`,
    JSON.stringify({ schedule, updatedAt }),
  );
}

export async function getCachedRoomSchedule(
  roomId: string,
  date: string,
): Promise<CachedRoomSchedule | null> {
  const store = localStore();
  const key = `space-sync.room-schedule:${roomId}:${date}`;
  if (date < campusToday()) {
    store?.removeItem(key);
    return null;
  }
  try {
    const raw = store?.getItem(key);
    const cached = raw ? (JSON.parse(raw) as CachedRoomSchedule) : null;
    return cached &&
      cached.schedule?.date === date &&
      Array.isArray(cached.schedule.items) &&
      typeof cached.updatedAt === "string"
      ? cached
      : null;
  } catch {
    return null;
  }
}

function parseArray<T>(value: string | null | undefined): T[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export async function initializeDatabase() {
  const local = localStore();
  const session = sessionStore();
  scrubLegacyReservationStorage(local);
  scrubLegacyReservationStorage(session);
  pruneExpiredRoomSchedules(local);
  pruneExpiredAvailability(local);
}

export async function cacheRooms(rooms: Room[]) {
  const local = localStore();
  local?.setItem(ROOMS_KEY, JSON.stringify(rooms));
  local?.setItem(ROOMS_UPDATED_AT_KEY, new Date().toISOString());
}

export async function getCachedRooms(): Promise<{
  rooms: Room[];
  updatedAt: string | null;
}> {
  const local = localStore();
  return {
    rooms: parseArray<Room>(local?.getItem(ROOMS_KEY)),
    updatedAt: local?.getItem(ROOMS_UPDATED_AT_KEY) ?? null,
  };
}

// Personal reservations are intentionally not persisted in browser storage on web.
export async function cacheReservations(
  userId: string,
  _reservations: Reservation[],
) {
  scrubLegacyReservationStorage(localStore(), userId);
  scrubLegacyReservationStorage(sessionStore(), userId);
}

export async function getCachedReservations(
  _userId: string,
): Promise<{ reservations: Reservation[]; updatedAt: string | null }> {
  return { reservations: [], updatedAt: null };
}

export async function clearCachedReservations(userId: string) {
  scrubLegacyReservationStorage(localStore(), userId);
  scrubLegacyReservationStorage(sessionStore(), userId);
}

const availabilityKey = (userId: string, key: string) =>
  `space-sync.availability:${userId}:${key}`;

export async function cacheAvailability(
  userId: string,
  key: string,
  value: AvailabilityResponse,
) {
  const store = localStore();
  const entry: CachedAvailabilityEntry = {
    value,
    updatedAt: new Date().toISOString(),
  };
  if (!isAvailabilityFresh(entry)) return;
  store?.setItem(availabilityKey(userId, key), JSON.stringify(entry));
  pruneExpiredAvailability(store, userId);
}

export async function getCachedAvailability(
  userId: string,
  key: string,
): Promise<{ value: AvailabilityResponse; updatedAt: string } | null> {
  const store = localStore();
  const storageKey = availabilityKey(userId, key);
  const raw = store?.getItem(storageKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedAvailabilityEntry;
    if (!isAvailabilityFresh(parsed)) {
      store?.removeItem(storageKey);
      return null;
    }
    return parsed;
  } catch {
    store?.removeItem(storageKey);
    return null;
  }
}

export async function clearCachedAvailability(userId: string) {
  const local = localStore();
  if (!local) return;
  const prefix = `space-sync.availability:${userId}:`;
  const keys = Array.from({ length: local.length }, (_, index) =>
    local.key(index),
  );
  for (const key of keys) if (key?.startsWith(prefix)) local.removeItem(key);
}

export async function clearAllCachedUserData() {
  const local = localStore();
  const session = sessionStore();
  scrubLegacyReservationStorage(local);
  scrubLegacyReservationStorage(session);
  if (!local) return;
  const keys = Array.from({ length: local.length }, (_, index) =>
    local.key(index),
  );
  for (const key of keys) {
    if (key?.startsWith("space-sync.availability:")) {
      local.removeItem(key);
    }
  }
}
