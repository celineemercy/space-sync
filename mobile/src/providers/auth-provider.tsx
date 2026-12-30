import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Platform } from "react-native";
import {
  ApiClientError,
  getWebCsrfToken,
  setRefreshHandler,
  setUnauthorizedHandler,
  setWebCsrfToken,
  setWebProtectedBlocked,
} from "@/lib/api";
import { logRuntime } from "@/lib/runtime-log";
import { clearCachedPermissionDocuments } from "@/features/admin/open-document";
import { authRepository } from "@/features/auth/repository";
import { clearReminders } from "@/features/reminders/reminders";
import {
  getCurrentDecisionPushToken,
  registerDecisionPush,
  removeDecisionPush,
  watchDecisionPushTokens,
} from "@/features/notifications/decision-push";
import {
  decisionPushOptedIn,
  setDecisionPushOptIn,
} from "@/features/notifications/decision-push-preference";
import {
  clearAllCachedUserData,
  clearCachedAvailability,
  clearCachedReservations,
  initializeDatabase,
} from "@/storage/database";
import {
  clearLegacyWebSession,
  clearSession,
  isPendingLogout,
  loadSession,
  notifyWebAuthEvent,
  saveSession,
  setPendingLogout,
  subscribeWebAuthEvents,
} from "@/storage/session";
import type { User } from "@/types/domain";

const LOGOUT_PENDING_MESSAGE = "Logout belum selesai — coba lagi";

type AuthContextValue = {
  accessToken: string | null;
  user: User | null;
  isAuthenticated: boolean;
  isRestoring: boolean;
  isSigningOut: boolean;
  isLogoutPending: boolean;
  logoutError: string | null;
  sessionExpiresAt: string | null;
  sessionRestoreError: string | null;
  sessionNotice: string | null;
  signIn: (
    email: string,
    password: string,
    expectedRole?: "STUDENT" | "ADMIN",
  ) => Promise<User>;
  signUp: (email: string, password: string, code: string) => Promise<User>;
  setupAdmin: (
    email: string,
    password: string,
    setupToken?: string,
  ) => Promise<User>;
  signOut: () => Promise<void>;
  updateAccessToken: (token: string, refreshToken?: string | null) => Promise<void>;
  retrySignOut: () => Promise<void>;
  retrySessionRestore: () => Promise<void>;
  decisionPushEnabled: boolean;
  enableDecisionPush: () => Promise<void>;
  disableDecisionPush: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const isWeb = Platform.OS === "web";
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const refreshTokenRef = useRef<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [isLogoutPending, setIsLogoutPending] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [sessionRestoreError, setSessionRestoreError] = useState<string | null>(
    null,
  );
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [decisionPushEnabled, setDecisionPushEnabled] = useState(false);

  const pushRegistration = useRef<{ token: string; session: string } | null>(
    null,
  );
  const pushPreferenceRead = useRef(0);
  const sessionGeneration = useRef(0);
  const pendingLogoutUserId = useRef<string | null>(null);
  const userIdRef = useRef<string | null>(null);
  const webSignOutInFlight = useRef<Promise<void> | null>(null);
  const nativeSignOutInFlight = useRef<Promise<void> | null>(null);
  const webExpiredInFlight = useRef<Promise<void> | null>(null);

  useEffect(() => {
    userIdRef.current = user?.id ?? null;
  }, [user?.id]);

  const isAuthenticated = isWeb
    ? Boolean(user) && !isLogoutPending
    : Boolean(accessToken && user);

  const clearLocalWebCaches = useCallback(async (userId?: string | null) => {
    const cleanup = [
      { name: "legacy-session", run: () => clearSession() },
      ...(userId
        ? [
            { name: "reservations", run: () => clearCachedReservations(userId) },
            { name: "availability", run: () => clearCachedAvailability(userId) },
          ]
        : []),
      { name: "web-user-cache", run: () => clearAllCachedUserData() },
    ];
    await Promise.all(
      cleanup.map(async ({ name, run }) => {
        try {
          await run();
        } catch {
          logRuntime("warn", "signout_cleanup_failed", { resource: name });
        }
      }),
    );
  }, []);

  const handleWebSessionExpired = useCallback(async () => {
    if (webExpiredInFlight.current) {
      return webExpiredInFlight.current;
    }
    const task = (async () => {
      setUnauthorizedHandler(undefined);
      sessionGeneration.current += 1;
      const currentUserId = userIdRef.current ?? pendingLogoutUserId.current;
      pendingLogoutUserId.current = null;
      setWebCsrfToken(null);
      setWebProtectedBlocked(false);
      setPendingLogout(false);
      setIsLogoutPending(false);
      setLogoutError(null);
      setUser(null);
      setSessionExpiresAt(null);
      setSessionRestoreError(null);
      setSessionNotice("Sesi Anda telah berakhir. Silakan login kembali.");
      await queryClient.cancelQueries?.();
      queryClient.clear();
      await clearLocalWebCaches(currentUserId);
    })().finally(() => {
      webExpiredInFlight.current = null;
    });
    webExpiredInFlight.current = task;
    return task;
  }, [clearLocalWebCaches, queryClient]);

  const executeWebSignOut = useCallback(async () => {
    if (webSignOutInFlight.current) {
      return webSignOutInFlight.current;
    }

    const task = (async () => {
      sessionGeneration.current += 1;
      const targetUserId = user?.id ?? pendingLogoutUserId.current;
      pendingLogoutUserId.current = targetUserId ?? null;
      setIsSigningOut(true);
      setLogoutError(null);
      setSessionRestoreError(null);
      setWebProtectedBlocked(true);
      setUser(null);
      setSessionExpiresAt(null);
      await queryClient.cancelQueries();
      queryClient.clear();

      try {
        if (!getWebCsrfToken()) {
          try {
            const restored = await authRepository.getWebSession(true);
            setWebCsrfToken(restored.csrfToken);
          } catch (error) {
            if (
              !(error instanceof ApiClientError && error.statusCode === 401)
            ) {
              throw error;
            }
          }
        }

        await authRepository.signOutWeb();
        setPendingLogout(false);
        setWebProtectedBlocked(false);
        setWebCsrfToken(null);
        setIsLogoutPending(false);
        setLogoutError(null);
        setSessionNotice(null);
        pendingLogoutUserId.current = null;
        await clearLocalWebCaches(targetUserId);
        notifyWebAuthEvent("logout");
      } catch {
        setPendingLogout(true);
        setWebProtectedBlocked(true);
        setIsLogoutPending(true);
        setLogoutError(LOGOUT_PENDING_MESSAGE);
        notifyWebAuthEvent("pending_logout");
        logRuntime("warn", "web_signout_pending");
      } finally {
        setIsSigningOut(false);
        webSignOutInFlight.current = null;
      }
    })();

    webSignOutInFlight.current = task;
    return task;
  }, [clearLocalWebCaches, queryClient, user?.id]);

  const signOutNative = useCallback(async () => {
    if (nativeSignOutInFlight.current) {
      return nativeSignOutInFlight.current;
    }
    const task = (async () => {
      setUnauthorizedHandler(undefined);
      setRefreshHandler(undefined);
      sessionGeneration.current += 1;
      pushPreferenceRead.current += 1;
      const token = accessToken;
      const registration = pushRegistration.current;
      pushRegistration.current = null;
      refreshTokenRef.current = null;
      setAccessToken(null);
      setUser(null);
      setDecisionPushEnabled(false);
      await queryClient.cancelQueries?.();
      queryClient.clear();

      // Deregister Expo push token BEFORE revoking the JWT so DELETE /auth/push-token is authorized.
      if (registration) {
        try {
          await removeDecisionPush(registration.session, registration.token);
        } catch {
          logRuntime("warn", "signout_cleanup_failed", { resource: "push" });
        }
      }

      const cleanup = [
        ...(token
          ? [
              {
                name: "jwt-logout",
                run: () => authRepository.signOut(token),
              },
            ]
          : []),
        { name: "session", run: () => clearSession() },
        { name: "reminders", run: () => clearReminders() },
        { name: "all-user-cache", run: () => clearAllCachedUserData() },
        { name: "permission-docs", run: () => clearCachedPermissionDocuments() },
      ];
      await Promise.all(
        cleanup.map(async ({ name, run }) => {
          try {
            await run();
          } catch {
            logRuntime("warn", "signout_cleanup_failed", { resource: name });
          }
        }),
      );
    })().finally(() => {
      nativeSignOutInFlight.current = null;
    });
    nativeSignOutInFlight.current = task;
    return task;
  }, [accessToken, queryClient]);

  const signOut = useCallback(async () => {
    if (isWeb) {
      await executeWebSignOut();
      return;
    }
    await signOutNative();
  }, [executeWebSignOut, isWeb, signOutNative]);

  const restoreWebSession = useCallback(async () => {
    const generation = ++sessionGeneration.current;
    setIsRestoring(true);
    setSessionRestoreError(null);

    const hadLegacy = clearLegacyWebSession();
    if (isPendingLogout()) {
      setWebCsrfToken(null);
      setWebProtectedBlocked(true);
      setUser(null);
      setSessionExpiresAt(null);
      setIsLogoutPending(true);
      setLogoutError(LOGOUT_PENDING_MESSAGE);
      setIsRestoring(false);
      return;
    }

    setWebProtectedBlocked(false);
    setIsLogoutPending(false);
    setLogoutError(null);

    try {
      const session = await authRepository.getWebSession();
      if (generation !== sessionGeneration.current) return;
      setWebCsrfToken(session.csrfToken);
      setUser(session.user);
      setSessionExpiresAt(session.expiresAt);
      setSessionNotice(null);
    } catch (error) {
      if (generation !== sessionGeneration.current) return;
      setWebCsrfToken(null);
      setUser(null);
      setSessionExpiresAt(null);
      if (error instanceof ApiClientError && error.statusCode === 401) {
        if (hadLegacy) {
          setSessionNotice(
            "Keamanan sesi web telah diperbarui. Silakan login kembali satu kali.",
          );
        }
      } else {
        setSessionRestoreError(
          "Tidak dapat memverifikasi sesi. Periksa koneksi Anda lalu coba lagi.",
        );
      }
    } finally {
      if (generation === sessionGeneration.current) {
        setIsRestoring(false);
      }
    }
  }, []);

  const restoreNativeSession = useCallback(async () => {
    const generation = ++sessionGeneration.current;
    setIsRestoring(true);
    setSessionRestoreError(null);
    const initDb = initializeDatabase().catch(() => {
      logRuntime("warn", "db_init_failed");
    });
    try {
      const [, session] = await Promise.all([initDb, loadSession()]);
      if (generation !== sessionGeneration.current) return;
      if (!session) return;
      refreshTokenRef.current = session.refreshToken ?? null;
      setAccessToken(session.accessToken);
      setUser(session.user);
    } catch {
      logRuntime("warn", "session_restore_failed");
      if (generation === sessionGeneration.current) {
        setSessionRestoreError(
          "Unable to restore your saved session. Please try again.",
        );
      }
    } finally {
      if (generation === sessionGeneration.current) {
        setIsRestoring(false);
      }
    }
  }, []);

  useEffect(() => {
    if (isWeb) {
      void initializeDatabase()
        .catch(() => {
          logRuntime("warn", "db_init_failed");
        })
        .finally(() => {
          void restoreWebSession();
        });
      return;
    }
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void restoreNativeSession();
    });
    return () => {
      active = false;
      sessionGeneration.current += 1;
    };
  }, [isWeb, restoreNativeSession, restoreWebSession]);

  useEffect(() => {
    if (!isWeb) return;
    return subscribeWebAuthEvents((event) => {
      if (event.type === "logout") {
        sessionGeneration.current += 1;
        pendingLogoutUserId.current = null;
        setWebCsrfToken(null);
        setWebProtectedBlocked(false);
        setIsLogoutPending(false);
        setLogoutError(null);
        setUser(null);
        setSessionExpiresAt(null);
        setSessionRestoreError(null);
        queryClient.clear();
        void clearLocalWebCaches(userIdRef.current);
        return;
      }
      if (event.type === "pending_logout") {
        sessionGeneration.current += 1;
        setWebProtectedBlocked(true);
        setIsLogoutPending(true);
        setLogoutError(LOGOUT_PENDING_MESSAGE);
        setUser(null);
        setSessionExpiresAt(null);
        queryClient.clear();
        return;
      }
      if (event.type === "login") {
        queryClient.clear();
        void restoreWebSession();
      }
    });
  }, [clearLocalWebCaches, isWeb, queryClient, restoreWebSession]);

  useEffect(() => {
    if (!isWeb || !sessionExpiresAt || !user || isLogoutPending) return;
    const expiresAtMs = Date.parse(sessionExpiresAt);
    if (!Number.isFinite(expiresAtMs)) return;
    const MAX_TIMEOUT_MS = 2_147_483_647;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      const remaining = expiresAtMs - Date.now();
      if (remaining <= 0) {
        void handleWebSessionExpired();
        return;
      }
      timer = setTimeout(schedule, Math.min(remaining, MAX_TIMEOUT_MS));
    };
    schedule();
    return () => {
      if (timer !== null) clearTimeout(timer);
    };
  }, [
    handleWebSessionExpired,
    isLogoutPending,
    isWeb,
    sessionExpiresAt,
    user,
  ]);

  useEffect(() => {
    if (isWeb) {
      setUnauthorizedHandler(
        isAuthenticated ? handleWebSessionExpired : undefined,
      );
      return () => setUnauthorizedHandler(undefined);
    }
    setUnauthorizedHandler(accessToken ? signOutNative : undefined);
    setRefreshHandler(
      accessToken && refreshTokenRef.current
        ? async () => {
            const currentRefresh = refreshTokenRef.current;
            if (!currentRefresh) return null;
            const generation = sessionGeneration.current;
            const refreshed = await authRepository.refresh(currentRefresh);
            if (generation !== sessionGeneration.current) return null;
            refreshTokenRef.current = refreshed.refreshToken ?? null;
            await saveSession(
              refreshed.accessToken,
              refreshed.user,
              refreshed.refreshToken,
            );
            setAccessToken(refreshed.accessToken);
            setUser(refreshed.user);
            return refreshed.accessToken;
          }
        : undefined,
    );
    return () => {
      setUnauthorizedHandler(undefined);
      setRefreshHandler(undefined);
    };
  }, [
    accessToken,
    handleWebSessionExpired,
    isAuthenticated,
    isWeb,
    signOutNative,
  ]);

  useEffect(() => {
    if (isWeb || !accessToken || !user || user.role === "ADMIN") return;
    let active = true;
    const generation = sessionGeneration.current;
    const read = ++pushPreferenceRead.current;
    void decisionPushOptedIn(user.id)
      .then((enabled) => {
        if (
          active &&
          generation === sessionGeneration.current &&
          read === pushPreferenceRead.current
        ) {
          setDecisionPushEnabled(enabled);
        }
      })
      .catch(() => logRuntime("warn", "push_preference_read_failed"));
    return () => {
      active = false;
    };
  }, [accessToken, isWeb, user]);

  useEffect(() => {
    if (
      isWeb ||
      !accessToken ||
      !user ||
      user.role === "ADMIN" ||
      !decisionPushEnabled
    ) {
      return;
    }
    let active = true;
    const generation = sessionGeneration.current;
    const isCurrent = () => active && generation === sessionGeneration.current;
    let pending = false;
    const register = async (force = false) => {
      if (
        pending ||
        (!force && pushRegistration.current?.session === accessToken)
      ) {
        return;
      }
      pending = true;
      try {
        const token = await registerDecisionPush(accessToken, isCurrent);
        if (token && isCurrent()) {
          pushRegistration.current = { token, session: accessToken };
        } else if (token) {
          await removeDecisionPush(accessToken, token);
        }
      } catch {
        logRuntime("warn", "push_registration_failed");
      } finally {
        pending = false;
      }
    };
    void register();
    const unsubscribe = watchDecisionPushTokens(() => void register(true));
    return () => {
      active = false;
      unsubscribe();
    };
  }, [accessToken, decisionPushEnabled, isWeb, user]);

  const enableDecisionPush = useCallback(async () => {
    if (isWeb || !accessToken || !user || user.role === "ADMIN") {
      throw new Error("Sign in as a student to enable updates.");
    }
    const generation = sessionGeneration.current;
    let token: string | null;
    try {
      token = await registerDecisionPush(
        accessToken,
        () => generation === sessionGeneration.current,
        true,
      );
    } catch {
      logRuntime("warn", "push_registration_failed");
      throw new Error(
        "Unable to enable decision alerts. Check your connection and try again.",
      );
    }
    if (!token) {
      throw new Error(
        "Notifications are unavailable or disabled. Enable them in device settings and try again.",
      );
    }
    if (generation !== sessionGeneration.current) {
      await removeDecisionPush(accessToken, token);
      return;
    }
    try {
      await setDecisionPushOptIn(user.id, true);
    } catch {
      await removeDecisionPush(accessToken, token);
      throw new Error("Unable to save your notification choice. Try again.");
    }
    if (generation !== sessionGeneration.current) {
      await removeDecisionPush(accessToken, token);
      return;
    }
    pushRegistration.current = { token, session: accessToken };
    pushPreferenceRead.current += 1;
    setDecisionPushEnabled(true);
  }, [accessToken, isWeb, user]);

  const disableDecisionPush = useCallback(async () => {
    if (isWeb || !user) return;
    const registration = pushRegistration.current;
    if (registration) {
      await removeDecisionPush(registration.session, registration.token);
    } else if (accessToken) {
      const currentToken = await getCurrentDecisionPushToken?.();
      if (currentToken) {
        await removeDecisionPush(accessToken, currentToken);
      }
    }
    pushRegistration.current = null;
    await setDecisionPushOptIn(user.id, false);
    pushPreferenceRead.current += 1;
    setDecisionPushEnabled(false);
  }, [accessToken, isWeb, user]);

  const applyNativeSession = useCallback(
    async (session: {
      accessToken: string;
      refreshToken?: string;
      user: User;
    }) => {
      sessionGeneration.current += 1;
      refreshTokenRef.current = session.refreshToken ?? null;
      await saveSession(
        session.accessToken,
        session.user,
        session.refreshToken,
      );
      queryClient.clear();
      setSessionRestoreError(null);
      setAccessToken(session.accessToken);
      setUser(session.user);
      return session.user;
    },
    [queryClient],
  );

  const applyWebSession = useCallback(
    (session: { user: User; expiresAt: string; csrfToken: string }) => {
      sessionGeneration.current += 1;
      clearLegacyWebSession();
      setPendingLogout(false);
      setWebProtectedBlocked(false);
      setIsLogoutPending(false);
      setLogoutError(null);
      setSessionRestoreError(null);
      setSessionNotice(null);
      setWebCsrfToken(session.csrfToken);
      setUser(session.user);
      setSessionExpiresAt(session.expiresAt);
      queryClient.clear();
      notifyWebAuthEvent("login");
      return session.user;
    },
    [queryClient],
  );

  const signIn = useCallback(
    async (
      email: string,
      password: string,
      expectedRole?: "STUDENT" | "ADMIN",
    ) => {
      const credentials = expectedRole
        ? { email, password, expectedRole }
        : { email, password };
      if (isWeb) {
        return applyWebSession(await authRepository.signInWeb(credentials));
      }
      return applyNativeSession(await authRepository.signIn(credentials));
    },
    [applyNativeSession, applyWebSession, isWeb],
  );

  const signUp = useCallback(
    async (email: string, password: string, code: string) => {
      if (isWeb) {
        return applyWebSession(
          await authRepository.signUpWeb({ email, password, code }),
        );
      }
      return applyNativeSession(
        await authRepository.signUp({ email, password, code }),
      );
    },
    [applyNativeSession, applyWebSession, isWeb],
  );

  const setupAdmin = useCallback(
    async (email: string, password: string, setupToken?: string) => {
      const payload = { email, password, setupToken };
      if (isWeb) {
        return applyWebSession(await authRepository.setupAdminWeb(payload));
      }
      return applyNativeSession(await authRepository.setupAdmin(payload));
    },
    [applyNativeSession, applyWebSession, isWeb],
  );

  const updateAccessToken = useCallback(
    async (nextToken: string, nextRefreshToken?: string | null) => {
      if (isWeb || !nextToken || !user) return;
      if (nextRefreshToken !== undefined) {
        refreshTokenRef.current = nextRefreshToken;
      }
      await saveSession(nextToken, user, nextRefreshToken);
      setAccessToken(nextToken);
    },
    [isWeb, user],
  );

  const value = useMemo(
    () => ({
      accessToken,
      user,
      isAuthenticated,
      isRestoring,
      isSigningOut,
      isLogoutPending,
      logoutError,
      sessionExpiresAt,
      sessionRestoreError,
      sessionNotice,
      signIn,
      signUp,
      setupAdmin,
      signOut,
      updateAccessToken,
      retrySignOut: executeWebSignOut,
      retrySessionRestore: isWeb ? restoreWebSession : restoreNativeSession,
      decisionPushEnabled,
      enableDecisionPush,
      disableDecisionPush,
    }),
    [
      accessToken,
      user,
      isAuthenticated,
      isRestoring,
      isSigningOut,
      isLogoutPending,
      logoutError,
      sessionExpiresAt,
      sessionRestoreError,
      sessionNotice,
      signIn,
      signUp,
      setupAdmin,
      signOut,
      updateAccessToken,
      executeWebSignOut,
      isWeb,
      restoreNativeSession,
      restoreWebSession,
      decisionPushEnabled,
      enableDecisionPush,
      disableDecisionPush,
    ],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}
