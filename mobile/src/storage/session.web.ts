import type { User } from "@/types/domain";

const LEGACY_TOKEN_KEY = "space-sync.access-token";
const LEGACY_USER_KEY = "space-sync.user";
const PENDING_LOGOUT_KEY = "space-sync.logout-pending";
const AUTH_SYNC_KEY = "space-sync.auth-event";
const AUTH_CHANNEL_NAME = "space-sync-auth";

export type WebAuthSyncEvent = {
  type: "logout" | "login" | "pending_logout";
  at: number;
};

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export async function saveSession(
  _accessToken: string,
  _user: User,
  _refreshToken?: string | null,
) {
  // Web sessions use HttpOnly cookies managed by the server; never store credentials in Web Storage.
}

export async function loadSession(): Promise<{
  accessToken: string;
  refreshToken?: string | null;
  user: User;
} | null> {
  return null;
}

export async function clearSession() {
  clearLegacyWebSession();
}

export function clearLegacyWebSession(): boolean {
  const localStorage = storage();
  if (!localStorage) return false;
  const hadLegacy =
    localStorage.getItem(LEGACY_TOKEN_KEY) !== null ||
    localStorage.getItem(LEGACY_USER_KEY) !== null;
  localStorage.removeItem(LEGACY_TOKEN_KEY);
  localStorage.removeItem(LEGACY_USER_KEY);
  return hadLegacy;
}

export function isPendingLogout(): boolean {
  const localStorage = storage();
  return localStorage?.getItem(PENDING_LOGOUT_KEY) === "1";
}

export function setPendingLogout(pending: boolean): void {
  const localStorage = storage();
  if (!localStorage) return;
  if (pending) localStorage.setItem(PENDING_LOGOUT_KEY, "1");
  else localStorage.removeItem(PENDING_LOGOUT_KEY);
}

export function notifyWebAuthEvent(type: WebAuthSyncEvent["type"]): void {
  const payload: WebAuthSyncEvent = { type, at: Date.now() };
  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.postMessage(payload);
      channel.close();
    }
  } catch {
    // Fallback to storage event below.
  }

  const localStorage = storage();
  if (!localStorage) return;
  try {
    localStorage.setItem(AUTH_SYNC_KEY, JSON.stringify(payload));
    localStorage.removeItem(AUTH_SYNC_KEY);
  } catch {
    // Ignore storage quota or restricted-mode errors.
  }
}

export function subscribeWebAuthEvents(
  listener: (event: WebAuthSyncEvent) => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const cleanups: (() => void)[] = [];
  let lastSeen = "";
  let lastPendingLogoutAt = 0;

  const emit = (event: WebAuthSyncEvent) => {
    const key = `${event.type}:${event.at}`;
    if (key === lastSeen) return;
    if (
      event.type === "pending_logout" &&
      Math.abs(event.at - lastPendingLogoutAt) < 1000
    ) {
      return;
    }
    lastSeen = key;
    if (event.type === "pending_logout") {
      lastPendingLogoutAt = event.at;
    }
    listener(event);
  };

  try {
    if (typeof BroadcastChannel !== "undefined") {
      const channel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      channel.onmessage = (message: MessageEvent) => {
        const data = message.data as Partial<WebAuthSyncEvent> | null;
        if (
          data &&
          (data.type === "logout" ||
            data.type === "login" ||
            data.type === "pending_logout") &&
          typeof data.at === "number"
        ) {
          emit({ type: data.type, at: data.at });
        }
      };
      cleanups.push(() => channel.close());
    }
  } catch {
    // Ignore BroadcastChannel unavailability.
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key === PENDING_LOGOUT_KEY && event.newValue === "1") {
      emit({ type: "pending_logout", at: Date.now() });
      return;
    }
    if (event.key !== AUTH_SYNC_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as Partial<WebAuthSyncEvent>;
      if (
        (parsed.type === "logout" ||
          parsed.type === "login" ||
          parsed.type === "pending_logout") &&
        typeof parsed.at === "number"
      ) {
        emit({ type: parsed.type, at: parsed.at });
      }
    } catch {
      // Ignore malformed cross-tab events.
    }
  };

  window.addEventListener("storage", onStorage);
  cleanups.push(() => window.removeEventListener("storage", onStorage));

  return () => {
    for (const cleanup of cleanups) cleanup();
  };
}
