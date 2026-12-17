import * as SecureStore from "expo-secure-store";
import type { User } from "@/types/domain";

const TOKEN_KEY = "space-sync.access-token";
const REFRESH_TOKEN_KEY = "space-sync.refresh-token";
const USER_KEY = "space-sync.user";

export type WebAuthSyncEvent = {
  type: "logout" | "login" | "pending_logout";
  at: number;
};

function secureStoreOptions(): SecureStore.SecureStoreOptions | undefined {
  const accessibility = SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY;
  return accessibility !== undefined
    ? { keychainAccessible: accessibility }
    : undefined;
}

export async function saveSession(
  accessToken: string,
  user: User,
  refreshToken?: string | null,
) {
  const options = secureStoreOptions();
  const tasks: Promise<void>[] = [
    options
      ? SecureStore.setItemAsync(TOKEN_KEY, accessToken, options)
      : SecureStore.setItemAsync(TOKEN_KEY, accessToken),
    options
      ? SecureStore.setItemAsync(USER_KEY, JSON.stringify(user), options)
      : SecureStore.setItemAsync(USER_KEY, JSON.stringify(user)),
  ];
  if (refreshToken !== undefined) {
    tasks.push(
      refreshToken
        ? options
          ? SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken, options)
          : SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refreshToken)
        : SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
    );
  }
  await Promise.all(tasks);
}

export async function loadSession(): Promise<{
  accessToken: string;
  refreshToken?: string | null;
  user: User;
} | null> {
  const [accessToken, refreshToken, serializedUser] = await Promise.all([
    SecureStore.getItemAsync(TOKEN_KEY),
    SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
    SecureStore.getItemAsync(USER_KEY),
  ]);
  if (!accessToken || !serializedUser) return null;

  try {
    return {
      accessToken,
      refreshToken: refreshToken ?? undefined,
      user: JSON.parse(serializedUser) as User,
    };
  } catch {
    await clearSession();
    return null;
  }
}

export async function clearSession() {
  await Promise.all([
    SecureStore.deleteItemAsync(TOKEN_KEY),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
    SecureStore.deleteItemAsync(USER_KEY),
  ]);
}

export function clearLegacyWebSession(): boolean {
  return false;
}

export function isPendingLogout(): boolean {
  return false;
}

export function setPendingLogout(_pending: boolean): void {
  // Native sessions use local SecureStore cleanup rather than web pending-logout flags.
}

export function notifyWebAuthEvent(_type: WebAuthSyncEvent["type"]): void {
  // No cross-tab browser sync on native.
}

export function subscribeWebAuthEvents(
  _listener: (event: WebAuthSyncEvent) => void,
): () => void {
  return () => {};
}
