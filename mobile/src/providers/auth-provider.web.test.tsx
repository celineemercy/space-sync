import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Platform, Pressable, Text } from "react-native";
import { AuthProvider, useAuth } from "./auth-provider";
import { apiRequest } from "@/lib/api";
import { openPermissionDocument } from "@/features/admin/open-document";
import {
  clearLegacyWebSession,
  clearSession,
  isPendingLogout,
  notifyWebAuthEvent,
  setPendingLogout,
  subscribeWebAuthEvents,
  type WebAuthSyncEvent,
} from "@/storage/session";
import {
  clearAllCachedUserData,
  clearCachedAvailability,
  clearCachedReservations,
} from "@/storage/database";

const mockClear = jest.fn();
const mockCancelQueries = jest.fn().mockResolvedValue(undefined);
let mockSyncListener: ((event: WebAuthSyncEvent) => void) | null = null;
let mockPendingLogoutFlag = false;
let mockLegacyKeysPresent = false;

jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({
    clear: mockClear,
    cancelQueries: mockCancelQueries,
  }),
}));

jest.mock("@/storage/session", () => ({
  loadSession: jest.fn().mockResolvedValue(null),
  saveSession: jest.fn().mockResolvedValue(undefined),
  clearSession: jest.fn().mockResolvedValue(undefined),
  clearLegacyWebSession: jest.fn(() => {
    const had = mockLegacyKeysPresent;
    mockLegacyKeysPresent = false;
    return had;
  }),
  isPendingLogout: jest.fn(() => mockPendingLogoutFlag),
  setPendingLogout: jest.fn((value: boolean) => {
    mockPendingLogoutFlag = value;
  }),
  notifyWebAuthEvent: jest.fn(),
  subscribeWebAuthEvents: jest.fn(
    (listener: (event: WebAuthSyncEvent) => void) => {
      mockSyncListener = listener;
      return () => {
        mockSyncListener = null;
      };
    },
  ),
}));

jest.mock("@/storage/database", () => ({
  initializeDatabase: jest.fn().mockResolvedValue(undefined),
  clearCachedAvailability: jest.fn().mockResolvedValue(undefined),
  clearCachedReservations: jest.fn().mockResolvedValue(undefined),
  clearAllCachedUserData: jest.fn().mockResolvedValue(undefined),
}));

function WebHarness() {
  const auth = useAuth();
  return (
    <>
      <Text testID="auth-state">
        {auth.isRestoring
          ? "restoring"
          : auth.isLogoutPending
            ? `pending:${auth.logoutError}`
            : auth.sessionRestoreError
              ? `restore-error:${auth.sessionRestoreError}`
              : auth.isAuthenticated
                ? `authed:${auth.user?.email}:${auth.accessToken ?? "no-token"}`
                : `signed-out:${auth.sessionNotice ?? ""}`}
      </Text>
      <Pressable
        accessibilityLabel="web-login"
        onPress={() => void auth.signIn("student@example.test", "password123")}
      />
      <Pressable
        accessibilityLabel="web-logout"
        onPress={() => void auth.signOut()}
      />
      <Pressable
        accessibilityLabel="retry-logout"
        onPress={() => void auth.retrySignOut()}
      />
      <Pressable
        accessibilityLabel="retry-restore"
        onPress={() => void auth.retrySessionRestore()}
      />
    </>
  );
}

const originalOS = Platform.OS;
const originalFetch = globalThis.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  mockSyncListener = null;
  mockPendingLogoutFlag = false;
  mockLegacyKeysPresent = false;
  Object.defineProperty(Platform, "OS", { configurable: true, value: "web" });
  process.env.EXPO_PUBLIC_API_URL = "https://api.space-sync.example.com/api/v1";
});

afterEach(() => {
  jest.useRealTimers();
  Object.defineProperty(Platform, "OS", {
    configurable: true,
    value: originalOS,
  });
  globalThis.fetch = originalFetch;
});

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    blob: async () => new Blob(["%PDF"]),
  };
}

describe("Web cookie AuthProvider lifecycle", () => {
  it("clears legacy localStorage keys once and prompts re-login when no valid cookie session exists", async () => {
    mockLegacyKeysPresent = true;
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { code: "SESSION_INVALID" }));

    const screen = await render(
      <AuthProvider>
        <WebHarness />
      </AuthProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toContain(
        "signed-out:Keamanan sesi web telah diperbarui",
      ),
    );
    expect(clearLegacyWebSession).toHaveBeenCalledTimes(1);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      "https://api.space-sync.example.com/api/v1/auth/web/session",
      expect.objectContaining({ credentials: "include", method: "GET" }),
    );
  });

  it("distinguishes network/5xx errors from 401 on startup without treating them as confirmed logout", async () => {
    globalThis.fetch = jest
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          user: { id: "u1", email: "student@example.test", role: "STUDENT" },
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          csrfToken: "csrf-1",
        }),
      );

    const screen = await render(
      <AuthProvider>
        <WebHarness />
      </AuthProvider>,
    );

    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toContain(
        "restore-error:",
      ),
    );

    await fireEvent.press(screen.getByLabelText("retry-restore"));
    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toBe(
        "authed:student@example.test:no-token",
      ),
    );
  });

  it("uses credentials:include + X-CSRF-Token on web mutations and cookie credentials on admin document download", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(jsonResponse(401, { code: "SESSION_INVALID" }))
      .mockResolvedValueOnce(
        jsonResponse(200, {
          user: { id: "u1", email: "student@example.test", role: "STUDENT" },
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          csrfToken: "csrf-web-123",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }))
      .mockResolvedValueOnce(jsonResponse(200, {}));
    globalThis.fetch = fetchMock;

    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    const originalOpen = globalThis.window?.open;
    URL.createObjectURL = jest.fn(() => "blob:doc-1");
    URL.revokeObjectURL = jest.fn();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: { ...(globalThis.window ?? {}), open: jest.fn() },
    });

    try {
      const screen = await render(
        <AuthProvider>
          <WebHarness />
        </AuthProvider>,
      );
      await waitFor(() =>
        expect(screen.getByTestId("auth-state").props.children).toBe(
          "signed-out:",
        ),
      );

      await fireEvent.press(screen.getByLabelText("web-login"));
      await waitFor(() =>
        expect(screen.getByTestId("auth-state").props.children).toBe(
          "authed:student@example.test:no-token",
        ),
      );

      await apiRequest("/reservations/r1/cancel", { method: "PATCH" }, "ignored-token");
      const mutateCall = fetchMock.mock.calls[2];
      expect(mutateCall[1]).toMatchObject({
        credentials: "include",
        method: "PATCH",
        headers: expect.objectContaining({
          "X-CSRF-Token": "csrf-web-123",
        }),
      });
      expect(mutateCall[1].headers.Authorization).toBeUndefined();

      await openPermissionDocument(null, "res-1", "application/pdf");
      const docCall = fetchMock.mock.calls[3];
      expect(docCall[0]).toBe(
        "https://api.space-sync.example.com/api/v1/reservations/res-1/document",
      );
      expect(docCall[1]).toMatchObject({ credentials: "include" });
    } finally {
      URL.createObjectURL = originalCreateObjectURL;
      URL.revokeObjectURL = originalRevokeObjectURL;
      if (globalThis.window) {
        (globalThis.window as { open?: unknown }).open = originalOpen;
      }
    }
  });

  it("blocks protected content & requests when logout fails, persists pending marker across reload, and completes on retry", async () => {
    const fetchMock = jest
      .fn()
      // Initial session restore
      .mockResolvedValueOnce(
        jsonResponse(200, {
          user: { id: "u1", email: "student@example.test", role: "STUDENT" },
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          csrfToken: "csrf-initial",
        }),
      )
      // Logout fails due to network outage
      .mockRejectedValueOnce(new TypeError("Network down"));
    globalThis.fetch = fetchMock;

    const firstMount = await render(
      <AuthProvider>
        <WebHarness />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(firstMount.getByTestId("auth-state").props.children).toBe(
        "authed:student@example.test:no-token",
      ),
    );

    await fireEvent.press(firstMount.getByLabelText("web-logout"));
    await waitFor(() =>
      expect(firstMount.getByTestId("auth-state").props.children).toBe(
        "pending:Logout belum selesai — coba lagi",
      ),
    );
    expect(setPendingLogout).toHaveBeenCalledWith(true);
    expect(mockPendingLogoutFlag).toBe(true);
    await expect(apiRequest("/rooms")).rejects.toMatchObject({
      code: "LOGOUT_PENDING",
    });

    await firstMount.unmount();

    // Simulate browser reload while logout is still pending (no in-memory CSRF token)
    const retryFetch = jest
      .fn()
      // On retry: fetches /auth/web/session to obtain CSRF (or confirms 401), then calls /auth/web/logout
      .mockResolvedValueOnce(jsonResponse(401, { code: "SESSION_INVALID" }))
      .mockResolvedValueOnce(jsonResponse(200, { ok: true }));
    globalThis.fetch = retryFetch;

    const reloaded = await render(
      <AuthProvider>
        <WebHarness />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(reloaded.getByTestId("auth-state").props.children).toBe(
        "pending:Logout belum selesai — coba lagi",
      ),
    );
    expect(isPendingLogout).toHaveBeenCalled();
    expect(retryFetch).not.toHaveBeenCalled();

    await fireEvent.press(reloaded.getByLabelText("retry-logout"));
    await waitFor(() =>
      expect(reloaded.getByTestId("auth-state").props.children).toBe(
        "signed-out:",
      ),
    );
    expect(setPendingLogout).toHaveBeenCalledWith(false);
    expect(clearSession).toHaveBeenCalled();
    expect(clearAllCachedUserData).toHaveBeenCalled();
    expect(notifyWebAuthEvent).toHaveBeenCalledWith("logout");
  });

  it("handles 401 expiration locally without triggering a logout loop and syncs logout across tabs", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          user: { id: "u1", email: "student@example.test", role: "STUDENT" },
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          csrfToken: "csrf-1",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(401, { code: "SESSION_INVALID" }));
    globalThis.fetch = fetchMock;

    const screen = await render(
      <AuthProvider>
        <WebHarness />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toBe(
        "authed:student@example.test:no-token",
      ),
    );

    await act(async () => {
      await expect(apiRequest("/rooms")).rejects.toMatchObject({
        statusCode: 401,
      });
    });

    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toContain(
        "signed-out:Sesi Anda telah berakhir",
      ),
    );
    // Must NOT call /auth/web/logout from 401 handler
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(clearCachedReservations).toHaveBeenCalledWith("u1");
    expect(clearCachedAvailability).toHaveBeenCalledWith("u1");

    // Cross-tab logout clears active session immediately
    expect(subscribeWebAuthEvents).toHaveBeenCalled();
    expect(mockSyncListener).not.toBeNull();
  });

  it("clears an active web session immediately when another tab broadcasts logout", async () => {
    globalThis.fetch = jest.fn().mockResolvedValueOnce(
      jsonResponse(200, {
        user: { id: "u1", email: "student@example.test", role: "STUDENT" },
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        csrfToken: "csrf-1",
      }),
    );

    const screen = await render(
      <AuthProvider>
        <WebHarness />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toBe(
        "authed:student@example.test:no-token",
      ),
    );

    await act(async () => {
      mockSyncListener?.({ type: "logout", at: Date.now() });
    });

    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toBe(
        "signed-out:",
      ),
    );
  });

  it("automatically ends the web session at the exact 1-hour absolute expiration without extending it", async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-04T10:00:00.000Z"));
    globalThis.fetch = jest.fn().mockResolvedValueOnce(
      jsonResponse(200, {
        user: { id: "u1", email: "student@example.test", role: "STUDENT" },
        expiresAt: "2026-12-04T11:00:00.000Z",
        csrfToken: "csrf-1",
      }),
    );

    const screen = await render(
      <AuthProvider>
        <WebHarness />
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toBe(
        "authed:student@example.test:no-token",
      ),
    );

    await act(async () => {
      jest.advanceTimersByTime(60 * 60 * 1000);
    });

    await waitFor(() =>
      expect(screen.getByTestId("auth-state").props.children).toContain(
        "signed-out:Sesi Anda telah berakhir",
      ),
    );
  });
});
