import * as SecureStore from "expo-secure-store";
import type { AvailabilityResponse, Reservation, RoomSchedule } from "@/types/domain";
import {
  isEncryptedPayload,
  resetInMemoryCacheKeyForTests,
} from "@/storage/cache-crypto";
import {
  cacheAvailability,
  cacheReservations,
  cacheRoomSchedule,
  clearAllCachedUserData,
  getCachedAvailability,
  getCachedReservations,
  getCachedRoomSchedule,
  initializeDatabase,
} from "@/storage/database";

type ReservationRow = {
  id: string;
  user_id: string;
  payload: string;
  ends_at: string | null;
  updated_at: string;
};

const reservationRows = new Map<string, ReservationRow>();
const metadataRows = new Map<string, string>();
let dbUserVersion = 2;

const mockSqliteDb = {
  execAsync: jest.fn(async (sql: string) => {
    if (sql.includes("PRAGMA user_version = 2")) dbUserVersion = 2;
  }),
  withTransactionAsync: jest.fn(async (fn: () => Promise<void>) => fn()),
  withExclusiveTransactionAsync: jest.fn(async (fn: (tx: unknown) => Promise<void>): Promise<void> => { await fn(mockSqliteDb); }),
  getFirstAsync: jest.fn(async (sql: string, ...params: unknown[]) => {
    if (sql.includes("PRAGMA user_version")) return { user_version: dbUserVersion };
    if (sql.includes("FROM cache_metadata WHERE key = ?")) {
      const value = metadataRows.get(String(params[0]));
      return value !== undefined ? { value } : null;
    }
    return null;
  }),
  getAllAsync: jest.fn(async (sql: string, ...params: unknown[]) => {
    if (sql.includes("PRAGMA table_info(cached_reservations)")) {
      return [
        { name: "id" },
        { name: "user_id" },
        { name: "payload" },
        { name: "ends_at" },
        { name: "updated_at" },
      ];
    }
    if (sql.includes("FROM cached_reservations WHERE user_id = ?")) {
      const userId = String(params[0]);
      return [...reservationRows.values()]
        .filter((row) => row.user_id === userId)
        .map((row) => ({ id: row.id, payload: row.payload }));
    }
    if (sql.includes("FROM cache_metadata WHERE key LIKE ?")) {
      const pattern = String(params[0]).replace(/%$/, "");
      return [...metadataRows.entries()]
        .filter(([key]) => key.startsWith(pattern))
        .map(([key, value]) => ({ key, value }));
    }
    return [];
  }),
  runAsync: jest.fn(async (sql: string, ...params: unknown[]) => {
    if (sql.startsWith("INSERT OR REPLACE INTO cache_metadata")) {
      metadataRows.set(String(params[0]), String(params[1]));
      return;
    }
    if (sql.startsWith("DELETE FROM cache_metadata WHERE key = ?")) {
      metadataRows.delete(String(params[0]));
      return;
    }
    if (sql.includes("DELETE FROM cache_metadata WHERE key LIKE 'room-schedule:%'")) {
      const today = String(params[0]);
      for (const key of [...metadataRows.keys()]) {
        if (key.startsWith("room-schedule:") && key.slice(-10) < today) {
          metadataRows.delete(key);
        }
      }
      return;
    }
    if (sql.includes("DELETE FROM cache_metadata WHERE key LIKE 'reservations_updated_at:%'")) {
      for (const key of [...metadataRows.keys()]) {
        if (key.startsWith("reservations_updated_at:")) metadataRows.delete(key);
      }
      return;
    }
    if (sql.includes("DELETE FROM cache_metadata WHERE key LIKE 'availability:%' AND value NOT LIKE")) {
      for (const [key, value] of [...metadataRows.entries()]) {
        if (key.startsWith("availability:") && !value.startsWith("enc:v1:")) {
          metadataRows.delete(key);
        }
      }
      return;
    }
    if (sql.includes("DELETE FROM cache_metadata WHERE key LIKE 'availability:%'")) {
      for (const key of [...metadataRows.keys()]) {
        if (key.startsWith("availability:")) metadataRows.delete(key);
      }
      return;
    }
    if (sql.includes("DELETE FROM cache_metadata WHERE key LIKE ?")) {
      const prefix = String(params[0]).replace(/%$/, "");
      for (const key of [...metadataRows.keys()]) {
        if (key.startsWith(prefix)) metadataRows.delete(key);
      }
      return;
    }
    if (sql === "DELETE FROM cached_reservations") {
      reservationRows.clear();
      return;
    }
    if (sql === "DELETE FROM cached_reservations WHERE user_id = ?") {
      const userId = String(params[0]);
      for (const [key, row] of [...reservationRows.entries()]) {
        if (row.user_id === userId) reservationRows.delete(key);
      }
      return;
    }
    if (sql.includes("DELETE FROM cached_reservations WHERE user_id = ? AND (ends_at IS NULL OR ends_at < ?)")) {
      const userId = String(params[0]);
      const cutoff = String(params[1]);
      for (const [key, row] of [...reservationRows.entries()]) {
        if (row.user_id === userId && (!row.ends_at || row.ends_at < cutoff)) {
          reservationRows.delete(key);
        }
      }
      return;
    }
    if (sql.includes("DELETE FROM cached_reservations WHERE ends_at IS NULL OR ends_at < ?")) {
      const cutoff = String(params[0]);
      for (const [key, row] of [...reservationRows.entries()]) {
        if (!row.ends_at || row.ends_at < cutoff) reservationRows.delete(key);
      }
      return;
    }
    if (sql.includes("DELETE FROM cached_reservations WHERE payload NOT LIKE")) {
      for (const [key, row] of [...reservationRows.entries()]) {
        if (!row.payload.startsWith("enc:v1:")) reservationRows.delete(key);
      }
      return;
    }
    if (sql.includes("INSERT OR REPLACE INTO cached_reservations")) {
      const [id, user_id, payload, ends_at, updated_at] = params as [
        string,
        string,
        string,
        string,
        string,
      ];
      reservationRows.set(`${user_id}:${id}`, {
        id,
        user_id,
        payload,
        ends_at,
        updated_at,
      });
    }
  }),
};

jest.mock("expo-sqlite", () => ({
  openDatabaseAsync: jest.fn(() => Promise.resolve().then(() => mockSqliteDb)),
}));

const secureStoreValues = new Map<string, string>();

function makeReservation(id: string, endsAt: string, roomName = "Confidential Room"): Reservation {
  return {
    id,
    startsAt: new Date(Date.parse(endsAt) - 3_600_000).toISOString(),
    endsAt,
    status: "CONFIRMED",
    createdAt: new Date().toISOString(),
    cancelledAt: null,
    room: {
      id: "room-1",
      code: "R101",
      name: roomName,
      location: "Building A",
      capacity: 12,
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  reservationRows.clear();
  metadataRows.clear();
  secureStoreValues.clear();
  dbUserVersion = 2;
  resetInMemoryCacheKeyForTests();

  jest.mocked(SecureStore.getItemAsync).mockImplementation(async (key) => secureStoreValues.get(key) ?? null);
  jest.mocked(SecureStore.setItemAsync).mockImplementation(async (key, value) => {
    secureStoreValues.set(key, value);
  });
  jest.mocked(SecureStore.deleteItemAsync).mockImplementation(async (key) => {
    secureStoreValues.delete(key);
  });
});

describe("Android encrypted offline cache, retention, pruning, and isolation", () => {
  it("encrypts personal reservations and availability at rest and isolates accounts", async () => {
    const activeEnd = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const resA = makeReservation("res-a", activeEnd, "Secret Study Room");
    await cacheReservations("user-a", [resA]);

    const rawRow = reservationRows.get("user-a:res-a");
    expect(rawRow).toBeDefined();
    expect(isEncryptedPayload(rawRow!.payload)).toBe(true);
    expect(rawRow!.payload).not.toContain("Secret Study Room");
    expect(rawRow!.payload).not.toContain("res-a");

    const availability: AvailabilityResponse = {
      startsAt: new Date(Date.now() + 3_600_000).toISOString(),
      endsAt: activeEnd,
      rooms: [],
    };
    await cacheAvailability("user-a", "slot-1", availability);
    const rawAvail = metadataRows.get("availability:user-a:slot-1");
    expect(rawAvail).toBeDefined();
    expect(isEncryptedPayload(rawAvail!)).toBe(true);
    expect(rawAvail).not.toContain(activeEnd);

    // Same account decrypts cleanly
    const loadedA = await getCachedReservations("user-a");
    expect(loadedA.reservations).toHaveLength(1);
    expect(loadedA.reservations[0].room.name).toBe("Secret Study Room");
    await expect(getCachedAvailability("user-a", "slot-1")).resolves.toMatchObject({
      value: availability,
    });

    // Cross-account isolation: user-b cannot read user-a's cached data
    const loadedB = await getCachedReservations("user-b");
    expect(loadedB.reservations).toEqual([]);
    await expect(getCachedAvailability("user-b", "slot-1")).resolves.toBeNull();
  });

  it("retains reservations for 30 days after endsAt and deletes older entries", async () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const recentEnd = new Date(Date.now() - 29 * dayMs).toISOString();
    const expiredEnd = new Date(Date.now() - 31 * dayMs).toISOString();

    await cacheReservations("user-a", [
      makeReservation("recent", recentEnd),
      makeReservation("expired", expiredEnd),
    ]);

    expect(reservationRows.has("user-a:recent")).toBe(true);
    expect(reservationRows.has("user-a:expired")).toBe(false);

    const loaded = await getCachedReservations("user-a");
    expect(loaded.reservations.map((item) => item.id)).toEqual(["recent"]);
  });

  it("deletes both cached data and the device-protected encryption key on sign-out", async () => {
    const activeEnd = new Date(Date.now() + 86_400_000).toISOString();
    await cacheReservations("user-a", [makeReservation("res-a", activeEnd)]);
    expect(secureStoreValues.size).toBe(1);

    // Snapshot ciphertext before clearing to verify deleted key also renders ciphertext unreadable
    const snapshot = reservationRows.get("user-a:res-a")!;

    await clearAllCachedUserData();
    expect(reservationRows.size).toBe(0);
    expect(secureStoreValues.size).toBe(0);
    expect(SecureStore.deleteItemAsync).toHaveBeenCalledWith("space-sync.cache-key.v1");

    // Re-inserting old ciphertext without key returns empty
    reservationRows.set("user-a:res-a", snapshot);
    const loadedAfterWipe = await getCachedReservations("user-a");
    expect(loadedAfterWipe.reservations).toEqual([]);
  });

  it("prunes expired room schedules, expired availability, and legacy unencrypted rows on init", async () => {
    dbUserVersion = 1;
    reservationRows.set("user-a:legacy", {
      id: "legacy",
      user_id: "user-a",
      payload: JSON.stringify(makeReservation("legacy", new Date(Date.now() + 86_400_000).toISOString())),
      ends_at: null,
      updated_at: new Date().toISOString(),
    });
    metadataRows.set("room-schedule:room-1:2020-01-01", JSON.stringify({
      schedule: { date: "2020-01-01", timeZone: "Asia/Jakarta", items: [] },
      updatedAt: "2020-01-01T00:00:00.000Z",
    }));
    metadataRows.set("availability:user-a:legacy", JSON.stringify({
      value: { startsAt: "2020-01-01T00:00:00.000Z", endsAt: "2020-01-01T01:00:00.000Z", rooms: [] },
      updatedAt: "2020-01-01T00:00:00.000Z",
    }));

    await initializeDatabase();
    expect(reservationRows.has("user-a:legacy")).toBe(false);
    expect(metadataRows.has("room-schedule:room-1:2020-01-01")).toBe(false);
    expect(metadataRows.has("availability:user-a:legacy")).toBe(false);

    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const freshSchedule: RoomSchedule = { date: today, timeZone: "Asia/Jakarta", items: [] };
    await cacheRoomSchedule("room-1", today, freshSchedule);
    await expect(getCachedRoomSchedule("room-1", today)).resolves.toMatchObject({
      schedule: freshSchedule,
    });
    await expect(getCachedRoomSchedule("room-1", "2020-01-01")).resolves.toBeNull();
  });
});

it("merges partial pages without dropping other cached bookings or accounts", async () => {
  const end = new Date(Date.now() + 86_400_000).toISOString();
  await cacheReservations("user-a", [makeReservation("history", end), makeReservation("active", end)]);
  await cacheReservations("user-b", [makeReservation("other", end)]);
  await Promise.all([
    cacheReservations("user-a", [{ ...makeReservation("active", end), checkedInAt: new Date().toISOString() }], false),
    cacheReservations("user-a", [makeReservation("next-page", end)], false),
  ]);
  const cached = await getCachedReservations("user-a");
  expect(cached.reservations.map((item) => item.id).sort()).toEqual(["active", "history", "next-page"]);
  expect(cached.reservations.find((item) => item.id === "active")?.checkedInAt).toBeTruthy();
  expect((await getCachedReservations("user-b")).reservations.map((item) => item.id)).toEqual(["other"]);
});
