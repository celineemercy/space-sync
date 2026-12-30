import type { AvailabilityResponse, Reservation, Room, RoomSchedule } from "@/types/domain";
import {
  cacheAvailability,
  cacheReservations,
  cacheRooms,
  cacheRoomSchedule,
  clearAllCachedUserData,
  getCachedAvailability,
  getCachedReservations,
  getCachedRooms,
  getCachedRoomSchedule,
  getCachedRoomWeek,
  initializeDatabase,
} from "@/storage/database.web";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, value);
    },
  };
}

const sampleRoom: Room = {
  id: "room-1",
  code: "R101",
  name: "Seminar Room",
  location: "Building A",
  capacity: 20,
  description: null,
  facilities: [],
};

const sampleReservation: Reservation = {
  id: "res-1",
  startsAt: new Date(Date.now() + 3_600_000).toISOString(),
  endsAt: new Date(Date.now() + 7_200_000).toISOString(),
  status: "CONFIRMED",
  createdAt: new Date().toISOString(),
  cancelledAt: null,
  room: {
    id: "room-1",
    code: "R101",
    name: "Seminar Room",
    location: "Building A",
    capacity: 20,
  },
};

const originalWindow = (globalThis as { window?: unknown }).window;

beforeEach(() => {
  (globalThis as { window?: unknown }).window = {
    localStorage: createMemoryStorage(),
    sessionStorage: createMemoryStorage(),
  };
});

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

describe("Web offline cache hardening", () => {
  it("never persists personal reservations in localStorage or sessionStorage and scrubs legacy keys", async () => {
    window.localStorage.setItem("space-sync.cached-reservations:user-a", JSON.stringify([sampleReservation]));
    window.sessionStorage.setItem("space-sync.cached-reservations:user-a", JSON.stringify([sampleReservation]));

    await initializeDatabase();
    expect(window.localStorage.getItem("space-sync.cached-reservations:user-a")).toBeNull();
    expect(window.sessionStorage.getItem("space-sync.cached-reservations:user-a")).toBeNull();

    await cacheReservations("user-a", [sampleReservation]);
    expect(window.localStorage.length).toBe(0);
    expect(window.sessionStorage.length).toBe(0);
    await expect(getCachedReservations("user-a")).resolves.toEqual({
      reservations: [],
      updatedAt: null,
    });
  });

  it("keeps web offline room caching and prunes expired schedules and availability", async () => {
    await cacheRooms([sampleRoom]);
    await expect(getCachedRooms()).resolves.toMatchObject({ rooms: [sampleRoom] });

    const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
    const schedule: RoomSchedule = { date: today, timeZone: "Asia/Jakarta", items: [] };
    window.localStorage.setItem(
      "space-sync.room-schedule:room-1:2020-01-01",
      JSON.stringify({ schedule: { ...schedule, date: "2020-01-01" }, updatedAt: "2020-01-01T00:00:00.000Z" }),
    );
    await cacheRoomSchedule("room-1", today, schedule);
    expect(window.localStorage.getItem("space-sync.room-schedule:room-1:2020-01-01")).toBeNull();
    await expect(getCachedRoomSchedule("room-1", today)).resolves.toMatchObject({ schedule });

    const expiredAvail: AvailabilityResponse = {
      startsAt: "2020-01-01T01:00:00.000Z",
      endsAt: "2020-01-01T02:00:00.000Z",
      rooms: [sampleRoom],
    };
    const freshAvail: AvailabilityResponse = {
      startsAt: new Date(Date.now() + 3_600_000).toISOString(),
      endsAt: new Date(Date.now() + 7_200_000).toISOString(),
      rooms: [sampleRoom],
    };
    await cacheAvailability("user-a", "expired", expiredAvail);
    await cacheAvailability("user-a", "fresh", freshAvail);

    await expect(getCachedAvailability("user-a", "expired")).resolves.toBeNull();
    await expect(getCachedAvailability("user-a", "fresh")).resolves.toMatchObject({ value: freshAvail });
    await expect(getCachedAvailability("user-b", "fresh")).resolves.toBeNull();

    await clearAllCachedUserData();
    await expect(getCachedAvailability("user-a", "fresh")).resolves.toBeNull();
    // Room catalog remains available offline
    await expect(getCachedRooms()).resolves.toMatchObject({ rooms: [sampleRoom] });
  });

  it("does not throw when Web Storage raises SecurityError", async () => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        get localStorage() {
          throw new DOMException("Blocked", "SecurityError");
        },
        get sessionStorage() {
          throw new DOMException("Blocked", "SecurityError");
        },
      },
    });

    await expect(initializeDatabase()).resolves.toBeUndefined();
    await expect(getCachedRooms()).resolves.toEqual({ rooms: [], updatedAt: null });
    await expect(cacheRooms([sampleRoom])).resolves.toBeUndefined();
  });

  it("clears web saved-room notes on sign-out and tolerates corrupt room-week cache JSON", async () => {
    window.localStorage.setItem("space-sync.saved-rooms.v2:user-a", JSON.stringify([{ id: "room-1", note: "Private note" }]));
    window.localStorage.setItem("space-sync.room-week:room-1", "{corrupt-json");

    await expect(getCachedRoomWeek("room-1")).resolves.toEqual([]);
    await clearAllCachedUserData();
    expect(window.localStorage.getItem("space-sync.saved-rooms.v2:user-a")).toBeNull();
  });
});
