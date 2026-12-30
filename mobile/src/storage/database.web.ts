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

const campusToday = (timeZone = "Asia/Jakarta") => {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  }
};

type CachedAvailabilityEntry = {
  value: AvailabilityResponse;
  updatedAt: string;
};

function localStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function sessionStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function safeSetItem(store: Storage | null, key: string, value: string) {
  try {
    store?.setItem(key, value);
  } catch {
    // Ignore SecurityError / QuotaExceededError in restricted browser contexts.
  }
}

function safeRemoveItem(store: Storage | null, key: string) {
  try {
    store?.removeItem(key);
  } catch {
    // Ignore SecurityError in restricted browser contexts.
  }
}

function safeGetItem(store: Storage | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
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
  safeSetItem(
    store,
    `space-sync.room-schedule:${roomId}:${date}`,
    JSON.stringify({ schedule, updatedAt }),
  );
}

export async function cacheRoomWeek(roomId: string, week: CachedRoomSchedule[]) {
  safeSetItem(localStore(), `space-sync.room-week:${roomId}`, JSON.stringify(week));
}

export async function getCachedRoomWeek(roomId: string): Promise<CachedRoomSchedule[]> {
  const value = safeGetItem(localStore(), `space-sync.room-week:${roomId}`);
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as CachedRoomSchedule[]) : [];
  } catch {
    return [];
  }
}

export async function cacheRoomSchedules(
  roomId: string,
  schedules: RoomSchedule[],
  updatedAt = new Date().toISOString(),
) {
  const store = localStore();
  pruneExpiredRoomSchedules(store);
  const today = campusToday();
  for (const schedule of schedules) {
    if (schedule.date < today) continue;
    safeSetItem(
      store,
      `space-sync.room-schedule:${roomId}:${schedule.date}`,
      JSON.stringify({ schedule, updatedAt }),
    );
  }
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
  const previous = parseArray<Room>(safeGetItem(local, ROOMS_KEY));
  const preservedImages = new Map(
    previous
      .filter((item) => Array.isArray(item.images) && item.images.length > 0)
      .map((item) => [item.id, item.images!]),
  );
  const merged = rooms.map((room) =>
    room.images !== undefined
      ? room
      : preservedImages.has(room.id)
        ? { ...room, images: preservedImages.get(room.id) }
        : room,
  );
  safeSetItem(local, ROOMS_KEY, JSON.stringify(merged));
  safeSetItem(local, ROOMS_UPDATED_AT_KEY, new Date().toISOString());
}

export async function getCachedRooms(): Promise<{
  rooms: Room[];
  updatedAt: string | null;
}> {
  const local = localStore();
  return {
    rooms: parseArray<Room>(safeGetItem(local, ROOMS_KEY)),
    updatedAt: safeGetItem(local, ROOMS_UPDATED_AT_KEY),
  };
}

// Personal reservations are intentionally not persisted in browser storage on web.
export async function cacheReservations(
  userId: string,
  _reservations: Reservation[],
  _replace = true,
) {
  scrubLegacyReservationStorage(localStore(), userId);
  scrubLegacyReservationStorage(sessionStore(), userId);
}

export async function reconcileActiveReservations(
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
  safeSetItem(store, availabilityKey(userId, key), JSON.stringify(entry));
  pruneExpiredAvailability(store, userId);
}

export async function getCachedAvailability(
  userId: string,
  key: string,
): Promise<{ value: AvailabilityResponse; updatedAt: string } | null> {
  const store = localStore();
  const storageKey = availabilityKey(userId, key);
  const raw = safeGetItem(store, storageKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as CachedAvailabilityEntry;
    if (!isAvailabilityFresh(parsed)) {
      safeRemoveItem(store, storageKey);
      return null;
    }
    return parsed;
  } catch {
    safeRemoveItem(store, storageKey);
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
  privateTools.clear();
  const local = localStore();
  const session = sessionStore();
  scrubLegacyReservationStorage(local);
  scrubLegacyReservationStorage(session);
  if (!local) return;
  const keys = Array.from({ length: local.length }, (_, index) =>
    local.key(index),
  );
  for (const key of keys) {
    if (
      key?.startsWith("space-sync.availability:") ||
      key?.startsWith("space-sync.saved-rooms.v2:") ||
      key === "space-sync.saved-rooms.v1"
    ) {
      local.removeItem(key);
    }
  }
}

export async function getPreference(key: string): Promise<string | null> {
  return safeGetItem(localStore(), `space-sync.pref:${key}`);
}

export async function setPreference(key: string, value: string): Promise<void> {
  safeSetItem(localStore(), `space-sync.pref:${key}`, value);
}

const privateTools = new Map<string, { value: unknown; updatedAt: string }>();
export async function cachePrivateTools<T>(
  userId: string,
  key: string,
  value: T,
) {
  privateTools.set(`${userId}:${key}`, {
    value,
    updatedAt: new Date().toISOString(),
  });
}
export async function readPrivateTools<T>(
  userId: string,
  key: string,
): Promise<{ value: T; updatedAt: string } | null> {
  return (
    (privateTools.get(`${userId}:${key}`) as
      { value: T; updatedAt: string } | undefined) ?? null
  );
}
