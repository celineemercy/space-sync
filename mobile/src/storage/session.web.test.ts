import {
  clearLegacyWebSession,
  clearSession,
  isPendingLogout,
  loadSession,
  notifyWebAuthEvent,
  saveSession,
  setPendingLogout,
  subscribeWebAuthEvents,
} from "./session.web";

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => Array.from(map.keys())[index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

describe("web session storage", () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    const localStorage = createMemoryStorage();
    const listeners = new Set<(event: StorageEvent) => void>();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage,
        addEventListener: (_type: string, fn: (event: StorageEvent) => void) =>
          listeners.add(fn),
        removeEventListener: (
          _type: string,
          fn: (event: StorageEvent) => void,
        ) => listeners.delete(fn),
        dispatchStorageEvent: (event: Partial<StorageEvent>) => {
          for (const fn of listeners) fn(event as StorageEvent);
        },
      },
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: originalWindow,
    });
  });

  it("never writes tokens or user profiles to localStorage and never loads them back", async () => {
    await saveSession("secret-jwt", {
      id: "u1",
      email: "student@example.test",
      role: "STUDENT",
    });

    expect(window.localStorage.getItem("space-sync.access-token")).toBeNull();
    expect(window.localStorage.getItem("space-sync.user")).toBeNull();
    expect(await loadSession()).toBeNull();
  });

  it("clears only legacy session keys during migration without touching unrelated keys", async () => {
    window.localStorage.setItem("space-sync.access-token", "legacy-jwt");
    window.localStorage.setItem(
      "space-sync.user",
      JSON.stringify({ id: "u1", email: "student@example.test" }),
    );
    window.localStorage.setItem("space-sync.saved-rooms:u1", "[]");

    expect(clearLegacyWebSession()).toBe(true);
    expect(window.localStorage.getItem("space-sync.access-token")).toBeNull();
    expect(window.localStorage.getItem("space-sync.user")).toBeNull();
    expect(window.localStorage.getItem("space-sync.saved-rooms:u1")).toBe("[]");

    expect(clearLegacyWebSession()).toBe(false);
    await clearSession();
  });

  it("persists only a non-secret pending-logout marker", () => {
    expect(isPendingLogout()).toBe(false);
    setPendingLogout(true);
    expect(isPendingLogout()).toBe(true);
    expect(window.localStorage.getItem("space-sync.logout-pending")).toBe("1");

    setPendingLogout(false);
    expect(isPendingLogout()).toBe(false);
    expect(window.localStorage.getItem("space-sync.logout-pending")).toBeNull();
  });

  it("synchronizes auth events across tabs without storing tokens", () => {
    const received: { type: string; at: number }[] = [];
    const unsubscribe = subscribeWebAuthEvents((event) => received.push(event));

    notifyWebAuthEvent("logout");
    expect(window.localStorage.getItem("space-sync.auth-event")).toBeNull();

    const win = window as unknown as {
      dispatchStorageEvent: (event: Partial<StorageEvent>) => void;
    };
    win.dispatchStorageEvent({
      key: "space-sync.auth-event",
      newValue: JSON.stringify({ type: "logout", at: 12345 }),
    });
    win.dispatchStorageEvent({
      key: "space-sync.logout-pending",
      newValue: "1",
    });

    expect(received.map((item) => item.type)).toEqual([
      "logout",
      "pending_logout",
    ]);
    unsubscribe();
  });
});
