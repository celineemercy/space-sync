import * as SQLite from "expo-sqlite";
import type {
  AvailabilityResponse,
  CachedRoomSchedule,
  Facility,
  Reservation,
  Room,
  RoomImage,
  RoomSchedule,
} from "@/types/domain";
import {
  decryptCachePayload,
  deleteCacheEncryptionKey,
  encryptCachePayload,
} from "@/storage/cache-crypto";

let databasePromise: Promise<SQLite.SQLiteDatabase> | null = null;
let transactionQueue: Promise<unknown> = Promise.resolve();

export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync("space-sync.db");
  }
  return databasePromise;
}

function runSerializedTransaction(
  database: SQLite.SQLiteDatabase,
  work: (tx: Pick<SQLite.SQLiteDatabase, "runAsync">) => Promise<void>,
): Promise<void> {
  const execute = () =>
    typeof database.withExclusiveTransactionAsync === "function"
      ? database.withExclusiveTransactionAsync(async (tx) => work(tx))
      : database.withTransactionAsync(async () => work(database));
  const next = transactionQueue.then(execute, execute);
  transactionQueue = next.catch(() => undefined);
  return next;
}
const RESERVATION_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const AVAILABILITY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_AVAILABILITY_ENTRIES_PER_USER = 20;

const reservationCutoffIso = () =>
  new Date(Date.now() - RESERVATION_RETENTION_MS).toISOString();
const retainReservation = (reservation: Reservation) =>
  new Date(reservation.endsAt).getTime() >= Date.now() - RESERVATION_RETENTION_MS;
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

function isAvailabilityFresh(entry: CachedAvailabilityEntry, now = Date.now()): boolean {
  const endsAtMs = Date.parse(entry.value?.endsAt ?? "");
  const updatedAtMs = Date.parse(entry.updatedAt ?? "");
  if (!Number.isFinite(endsAtMs) || !Number.isFinite(updatedAtMs)) return false;
  return endsAtMs > now && now - updatedAtMs <= AVAILABILITY_CACHE_TTL_MS;
}

async function pruneExpiredRoomSchedules(database: SQLite.SQLiteDatabase) {
  await database.runAsync(
    "DELETE FROM cache_metadata WHERE key LIKE 'room-schedule:%' AND substr(key, -10) < ?",
    campusToday(),
  );
}

async function pruneExpiredAvailability(
  database: SQLite.SQLiteDatabase,
  userId?: string,
) {
  const pattern = userId ? `availability:${userId}:%` : "availability:%";
  const rows = await database.getAllAsync<{ key: string; value: string }>(
    "SELECT key, value FROM cache_metadata WHERE key LIKE ?",
    pattern,
  );
  const now = Date.now();
  const freshByUser = new Map<string, { key: string; updatedAtMs: number }[]>();
  const toDelete: string[] = [];

  for (const row of rows) {
    const decrypted = await decryptCachePayload(row.value);
    if (!decrypted) {
      toDelete.push(row.key);
      continue;
    }
    try {
      const parsed = JSON.parse(decrypted) as CachedAvailabilityEntry;
      if (!isAvailabilityFresh(parsed, now)) {
        toDelete.push(row.key);
        continue;
      }
      const keyUser = row.key.split(":")[1] ?? "";
      const list = freshByUser.get(keyUser) ?? [];
      list.push({ key: row.key, updatedAtMs: Date.parse(parsed.updatedAt) });
      freshByUser.set(keyUser, list);
    } catch {
      toDelete.push(row.key);
    }
  }

  for (const list of freshByUser.values()) {
    if (list.length <= MAX_AVAILABILITY_ENTRIES_PER_USER) continue;
    list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    for (const overflow of list.slice(MAX_AVAILABILITY_ENTRIES_PER_USER)) {
      toDelete.push(overflow.key);
    }
  }

  for (const key of toDelete) {
    await database.runAsync("DELETE FROM cache_metadata WHERE key = ?", key);
  }
}

export async function cacheRoomSchedule(
  roomId: string,
  date: string,
  schedule: RoomSchedule,
  updatedAt = new Date().toISOString(),
) {
  const database = await getDatabase();
  await pruneExpiredRoomSchedules(database);
  if (date < campusToday()) return;
  await database.runAsync(
    "INSERT OR REPLACE INTO cache_metadata (key, value) VALUES (?, ?)",
    `room-schedule:${roomId}:${date}`,
    JSON.stringify({ schedule, updatedAt }),
  );
}

export async function cacheRoomWeek(roomId: string, week: CachedRoomSchedule[]) {
  const db = await getDatabase();
  await db.runAsync(
    "INSERT OR REPLACE INTO cache_metadata (key, value) VALUES (?, ?)",
    `room-week:${roomId}`, JSON.stringify(week),
  );
}

export async function getCachedRoomWeek(roomId: string): Promise<CachedRoomSchedule[]> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM cache_metadata WHERE key = ?", `room-week:${roomId}`,
  );
  if (!row) return [];
  try {
    const parsed: unknown = JSON.parse(row.value);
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
  const database = await getDatabase();
  const today = campusToday();
  await runSerializedTransaction(database, async (tx) => {
    await tx.runAsync(
      "DELETE FROM cache_metadata WHERE key LIKE 'room-schedule:%' AND substr(key, -10) < ?",
      today,
    );
    for (const schedule of schedules) {
      if (schedule.date < today) continue;
      await tx.runAsync(
        "INSERT OR REPLACE INTO cache_metadata (key, value) VALUES (?, ?)",
        `room-schedule:${roomId}:${schedule.date}`,
        JSON.stringify({ schedule, updatedAt }),
      );
    }
  });
}

export async function getCachedRoomSchedule(
  roomId: string,
  date: string,
): Promise<CachedRoomSchedule | null> {
  const database = await getDatabase();
  const key = `room-schedule:${roomId}:${date}`;
  if (date < campusToday()) {
    await database.runAsync("DELETE FROM cache_metadata WHERE key = ?", key);
    return null;
  }
  const row = await database.getFirstAsync<{ value: string }>(
    "SELECT value FROM cache_metadata WHERE key = ?",
    key,
  );
  try {
    const cached = row ? (JSON.parse(row.value) as CachedRoomSchedule) : null;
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

export async function initializeDatabase() {
  const database = await getDatabase();
  await database.execAsync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS cached_rooms (
      id TEXT PRIMARY KEY NOT NULL,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'ACTIVE',
      status_note TEXT,
      preview_image_url TEXT,
      image_count INTEGER DEFAULT 0,
      images_json TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cached_facilities (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS cached_room_facilities (
      room_id TEXT NOT NULL,
      facility_id TEXT NOT NULL,
      PRIMARY KEY (room_id, facility_id),
      FOREIGN KEY (room_id) REFERENCES cached_rooms(id) ON DELETE CASCADE,
      FOREIGN KEY (facility_id) REFERENCES cached_facilities(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS cached_reservations (
      id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      ends_at TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (id, user_id)
    );
    CREATE TABLE IF NOT EXISTS cache_metadata (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);

  const versionRow = await database.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version",
  );
  const userVersion = versionRow?.user_version ?? 0;
  if (userVersion < 2) {
    const columns = await database.getAllAsync<{ name: string }>(
      "PRAGMA table_info(cached_reservations)",
    );
    if (!columns.some((col) => col.name === "ends_at")) {
      await database.execAsync(
        "ALTER TABLE cached_reservations ADD COLUMN ends_at TEXT;",
      );
    }
    // Remove any legacy plaintext personal cache rows from v1.1.1 before enabling encryption.
    await database.runAsync("DELETE FROM cached_reservations WHERE payload NOT LIKE 'enc:v1:%'");
    await database.runAsync(
      "DELETE FROM cache_metadata WHERE key LIKE 'availability:%' AND value NOT LIKE 'enc:v1:%'",
    );
    await database.execAsync("PRAGMA user_version = 2;");
  }

  if (userVersion < 3) {
    const roomCols = await database.getAllAsync<{ name: string }>(
      "PRAGMA table_info(cached_rooms)",
    );
    if (!roomCols.some((col) => col.name === "status")) {
      await database.execAsync(
        "ALTER TABLE cached_rooms ADD COLUMN status TEXT DEFAULT 'ACTIVE';",
      );
    }
    if (!roomCols.some((col) => col.name === "status_note")) {
      await database.execAsync(
        "ALTER TABLE cached_rooms ADD COLUMN status_note TEXT;",
      );
    }
    if (!roomCols.some((col) => col.name === "preview_image_url")) {
      await database.execAsync(
        "ALTER TABLE cached_rooms ADD COLUMN preview_image_url TEXT;",
      );
    }
    await database.execAsync("PRAGMA user_version = 3;");
  }

  if (userVersion < 4) {
    const roomCols = await database.getAllAsync<{ name: string }>(
      "PRAGMA table_info(cached_rooms)",
    );
    if (!roomCols.some((col) => col.name === "images_json")) {
      await database.execAsync(
        "ALTER TABLE cached_rooms ADD COLUMN images_json TEXT;",
      );
    }
    await database.execAsync("PRAGMA user_version = 4;");
  }

  if (userVersion < 5) {
    const roomCols = await database.getAllAsync<{ name: string }>(
      "PRAGMA table_info(cached_rooms)",
    );
    if (!roomCols.some((col) => col.name === "image_count")) {
      await database.execAsync(
        "ALTER TABLE cached_rooms ADD COLUMN image_count INTEGER DEFAULT 0;",
      );
    }
    await database.execAsync("PRAGMA user_version = 5;");
  }

  await pruneExpiredRoomSchedules(database);
  await database.runAsync(
    "DELETE FROM cached_reservations WHERE ends_at IS NULL OR ends_at < ?",
    reservationCutoffIso(),
  );
  await pruneExpiredAvailability(database);
}

export async function cacheRooms(rooms: Room[]) {
  const database = await getDatabase();
  const updatedAt = new Date().toISOString();
  const existingRows = await database
    .getAllAsync<{ id: string; images_json: string | null }>(
      "SELECT id, images_json FROM cached_rooms",
    )
    .catch(() => []);
  const preservedImages = new Map<string, string>();
  for (const row of existingRows) {
    if (row.images_json) preservedImages.set(row.id, row.images_json);
  }

  await runSerializedTransaction(database, async (tx) => {
    await tx.runAsync("DELETE FROM cached_room_facilities");
    await tx.runAsync("DELETE FROM cached_facilities");
    await tx.runAsync("DELETE FROM cached_rooms");

    const facilities = new Map<string, Facility>();
    for (const room of rooms) {
      const serializedImages =
        room.images !== undefined
          ? JSON.stringify(room.images)
          : (preservedImages.get(room.id) ?? null);
      const imageCount =
        room.imageCount ??
        room.images?.length ??
        (room.previewImageUrl ? 1 : 0);
      await tx.runAsync(
        `INSERT INTO cached_rooms (id, code, name, location, capacity, description, status, status_note, preview_image_url, image_count, images_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        room.id,
        room.code,
        room.name,
        room.location,
        room.capacity,
        room.description,
        room.status ?? "ACTIVE",
        room.statusNote ?? null,
        room.previewImageUrl ?? null,
        imageCount,
        serializedImages,
        updatedAt,
      );
      for (const facility of room.facilities)
        facilities.set(facility.id, facility);
    }

    for (const facility of facilities.values()) {
      await tx.runAsync(
        "INSERT INTO cached_facilities (id, name) VALUES (?, ?)",
        facility.id,
        facility.name,
      );
    }
    for (const room of rooms) {
      for (const facility of room.facilities) {
        await tx.runAsync(
          "INSERT INTO cached_room_facilities (room_id, facility_id) VALUES (?, ?)",
          room.id,
          facility.id,
        );
      }
    }
    await tx.runAsync(
      `INSERT OR REPLACE INTO cache_metadata (key, value) VALUES ('rooms_updated_at', ?)`,
      updatedAt,
    );
  });
}

type CachedRoomRow = Omit<
  Room,
  "facilities" | "statusNote" | "previewImageUrl" | "images" | "imageCount"
> & {
  status?: Room["status"] | null;
  status_note?: string | null;
  preview_image_url?: string | null;
  image_count?: number | null;
  images_json?: string | null;
  updated_at: string;
};
type CachedFacilityRow = Facility & { room_id: string };

function parseCachedRoomImages(raw?: string | null): RoomImage[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is RoomImage =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as RoomImage).id === "string" &&
        typeof (item as RoomImage).url === "string" &&
        typeof (item as RoomImage).sortOrder === "number" &&
        typeof (item as RoomImage).isCover === "boolean",
    );
  } catch {
    return [];
  }
}

export async function getCachedRooms(): Promise<{
  rooms: Room[];
  updatedAt: string | null;
}> {
  const database = await getDatabase();
  const [roomRows, facilityRows, metadata] = await Promise.all([
    database.getAllAsync<CachedRoomRow>(
      "SELECT * FROM cached_rooms ORDER BY code",
    ),
    database.getAllAsync<CachedFacilityRow>(
      `SELECT rf.room_id, f.id, f.name
       FROM cached_room_facilities rf
       JOIN cached_facilities f ON f.id = rf.facility_id
       ORDER BY f.name`,
    ),
    database.getFirstAsync<{ value: string }>(
      `SELECT value FROM cache_metadata WHERE key = 'rooms_updated_at'`,
    ),
  ]);

  const facilitiesByRoom = new Map<string, Facility[]>();
  for (const row of facilityRows) {
    const current = facilitiesByRoom.get(row.room_id) ?? [];
    current.push({ id: row.id, name: row.name });
    facilitiesByRoom.set(row.room_id, current);
  }

  return {
    rooms: roomRows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      location: row.location,
      capacity: row.capacity,
      description: row.description,
      status: row.status ?? "ACTIVE",
      statusNote: row.status_note ?? null,
      previewImageUrl: row.preview_image_url ?? null,
      imageCount: row.image_count ?? (row.preview_image_url ? 1 : 0),
      images: parseCachedRoomImages(row.images_json),
      facilities: facilitiesByRoom.get(row.id) ?? [],
    })),
    updatedAt: metadata?.value ?? null,
  };
}

// Active, history, and detail requests can finish together. Serialize their writes
// and keep each transaction on its own connection.
let reservationWrites: Promise<void> = Promise.resolve();
export function cacheReservations(userId: string, reservations: Reservation[], replace = true) {
  const write = reservationWrites.then(() => writeReservations(userId, reservations, replace));
  reservationWrites = write.catch(() => undefined);
  return write;
}

async function writeReservations(
  userId: string,
  reservations: Reservation[],
  replace = true,
) {
  const database = await getDatabase();
  const updatedAt = new Date().toISOString();
  const retained = reservations.filter(retainReservation);
  const encryptedRows = await Promise.all(
    retained.map(async (reservation) => ({
      id: reservation.id,
      endsAt: reservation.endsAt,
      payload: await encryptCachePayload(JSON.stringify(reservation)),
    })),
  );
  await runSerializedTransaction(database, async (transaction) => {
    if (replace) {
      await transaction.runAsync("DELETE FROM cached_reservations WHERE user_id = ?", userId);
    }
    for (const row of encryptedRows) {
      await transaction.runAsync(
        `INSERT OR REPLACE INTO cached_reservations (id, user_id, payload, ends_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
        row.id,
        userId,
        row.payload,
        row.endsAt,
        updatedAt,
      );
    }
    await transaction.runAsync(
      "INSERT OR REPLACE INTO cache_metadata (key, value) VALUES (?, ?)",
      `reservations_updated_at:${userId}`,
      updatedAt,
    );
  });
}

export function reconcileActiveReservations(
  userId: string,
  activeReservations: Reservation[],
) {
  const write = reservationWrites.then(() =>
    reconcileActiveReservationsInner(userId, activeReservations),
  );
  reservationWrites = write.catch(() => undefined);
  return write;
}

async function reconcileActiveReservationsInner(
  userId: string,
  activeReservations: Reservation[],
) {
  const database = await getDatabase();
  const updatedAt = new Date().toISOString();
  const retained = activeReservations.filter(retainReservation);
  const activeIds = new Set(retained.map((item) => item.id));
  const existingRows = await database.getAllAsync<{ id: string; payload: string }>(
    "SELECT id, payload FROM cached_reservations WHERE user_id = ?",
    userId,
  );
  const now = Date.now();
  const staleActiveIds: string[] = [];
  for (const row of existingRows) {
    if (activeIds.has(row.id)) continue;
    const decrypted = await decryptCachePayload(row.payload);
    if (!decrypted) {
      staleActiveIds.push(row.id);
      continue;
    }
    try {
      const parsed = JSON.parse(decrypted) as Reservation;
      const wasActive =
        Date.parse(parsed.endsAt) > now &&
        (parsed.status === "CONFIRMED" || parsed.status === "PENDING");
      if (wasActive) staleActiveIds.push(row.id);
    } catch {
      staleActiveIds.push(row.id);
    }
  }
  const encryptedRows = await Promise.all(
    retained.map(async (reservation) => ({
      id: reservation.id,
      endsAt: reservation.endsAt,
      payload: await encryptCachePayload(JSON.stringify(reservation)),
    })),
  );
  await runSerializedTransaction(database, async (transaction) => {
    for (const staleId of staleActiveIds) {
      await transaction.runAsync(
        "DELETE FROM cached_reservations WHERE user_id = ? AND id = ?",
        userId,
        staleId,
      );
    }
    for (const row of encryptedRows) {
      await transaction.runAsync(
        `INSERT OR REPLACE INTO cached_reservations (id, user_id, payload, ends_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
        row.id,
        userId,
        row.payload,
        row.endsAt,
        updatedAt,
      );
    }
    await transaction.runAsync(
      "INSERT OR REPLACE INTO cache_metadata (key, value) VALUES (?, ?)",
      `reservations_updated_at:${userId}`,
      updatedAt,
    );
  });
}

export async function getCachedReservations(
  userId: string,
): Promise<{ reservations: Reservation[]; updatedAt: string | null }> {
  const database = await getDatabase();
  await database.runAsync(
    "DELETE FROM cached_reservations WHERE user_id = ? AND (ends_at IS NULL OR ends_at < ?)",
    userId,
    reservationCutoffIso(),
  );
  const [rows, metadata] = await Promise.all([
    database.getAllAsync<{ id: string; payload: string }>(
      "SELECT id, payload FROM cached_reservations WHERE user_id = ? ORDER BY ends_at DESC, updated_at DESC",
      userId,
    ),
    database.getFirstAsync<{ value: string }>(
      "SELECT value FROM cache_metadata WHERE key = ?",
      `reservations_updated_at:${userId}`,
    ),
  ]);
  const reservations: Reservation[] = [];
  for (const row of rows) {
    const decrypted = await decryptCachePayload(row.payload);
    if (!decrypted) continue;
    try {
      const reservation = JSON.parse(decrypted) as Reservation;
      if (retainReservation(reservation)) {
        reservations.push(reservation);
      }
    } catch {
      /* Ignore corrupted cache rows. */
    }
  }
  return {
    reservations,
    updatedAt: metadata?.value ?? null,
  };
}

export async function clearCachedReservations(userId: string) {
  const database = await getDatabase();
  await runSerializedTransaction(database, async (tx) => {
    await tx.runAsync(
      "DELETE FROM cached_reservations WHERE user_id = ?",
      userId,
    );
    await tx.runAsync(
      "DELETE FROM cache_metadata WHERE key = ?",
      `reservations_updated_at:${userId}`,
    );
  });
}

export async function cacheAvailability(
  userId: string,
  key: string,
  value: AvailabilityResponse,
) {
  const database = await getDatabase();
  const entry: CachedAvailabilityEntry = {
    value,
    updatedAt: new Date().toISOString(),
  };
  if (!isAvailabilityFresh(entry)) return;
  const encrypted = await encryptCachePayload(JSON.stringify(entry));
  await database.runAsync(
    "INSERT OR REPLACE INTO cache_metadata (key, value) VALUES (?, ?)",
    `availability:${userId}:${key}`,
    encrypted,
  );
  await pruneExpiredAvailability(database, userId);
}

export async function getCachedAvailability(
  userId: string,
  key: string,
): Promise<{ value: AvailabilityResponse; updatedAt: string } | null> {
  const database = await getDatabase();
  const storageKey = `availability:${userId}:${key}`;
  const row = await database.getFirstAsync<{ value: string }>(
    "SELECT value FROM cache_metadata WHERE key = ?",
    storageKey,
  );
  if (!row) return null;
  const decrypted = await decryptCachePayload(row.value);
  if (!decrypted) {
    await database.runAsync("DELETE FROM cache_metadata WHERE key = ?", storageKey);
    return null;
  }
  try {
    const parsed = JSON.parse(decrypted) as CachedAvailabilityEntry;
    if (!isAvailabilityFresh(parsed)) {
      await database.runAsync("DELETE FROM cache_metadata WHERE key = ?", storageKey);
      return null;
    }
    return parsed;
  } catch {
    await database.runAsync("DELETE FROM cache_metadata WHERE key = ?", storageKey);
    return null;
  }
}

export async function clearCachedAvailability(userId: string) {
  const database = await getDatabase();
  await database.runAsync(
    "DELETE FROM cache_metadata WHERE key LIKE ?",
    `availability:${userId}:%`,
  );
}

export async function clearAllCachedUserData() {
  const database = await getDatabase();
  await runSerializedTransaction(database, async (tx) => {
    await tx.runAsync("DELETE FROM cached_reservations");
    await tx.runAsync(
      "DELETE FROM cache_metadata WHERE key LIKE 'reservations_updated_at:%'",
    );
    await tx.runAsync(
      "DELETE FROM cache_metadata WHERE key LIKE 'availability:%'",
    );
  });
  await database.runAsync("DELETE FROM cache_metadata WHERE key LIKE 'private-tools:%'");
  await deleteCacheEncryptionKey();
}

export async function cachePrivateTools<T>(
  userId: string,
  key: string,
  value: T,
) {
  const database = await getDatabase();
  const payload = await encryptCachePayload(
    JSON.stringify({ value, updatedAt: new Date().toISOString() }),
  );
  await database.runAsync(
    "INSERT OR REPLACE INTO cache_metadata (key, value) VALUES (?, ?)",
    `private-tools:${userId}:${key}`,
    payload,
  );
}
export async function readPrivateTools<T>(
  userId: string,
  key: string,
): Promise<{ value: T; updatedAt: string } | null> {
  const database = await getDatabase();
  const row = await database.getFirstAsync<{ value: string }>(
    "SELECT value FROM cache_metadata WHERE key = ?",
    `private-tools:${userId}:${key}`,
  );
  if (!row) return null;
  const payload = await decryptCachePayload(row.value);
  if (!payload) return null;
  try {
    const parsed = JSON.parse(payload);
    return Date.now() - Date.parse(parsed.updatedAt) < 30 * 86400000
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export async function getPreference(key: string): Promise<string | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<{ value: string }>(
      "SELECT value FROM cache_metadata WHERE key = ?",
      `pref:${key}`,
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

export async function setPreference(key: string, value: string): Promise<void> {
  try {
    const database = await getDatabase();
    await database.runAsync(
      "INSERT OR REPLACE INTO cache_metadata (key, value) VALUES (?, ?)",
      `pref:${key}`,
      value,
    );
  } catch {
    // Ignore preference persistence errors in restricted environments.
  }
}
