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
import { setUnauthorizedHandler } from "@/lib/api";
import { logRuntime } from "@/lib/runtime-log";
import { authRepository } from "@/features/auth/repository";
import { clearReminders } from "@/features/reminders/reminders";
import { registerDecisionPush, removeDecisionPush, watchDecisionPushTokens } from "@/features/notifications/decision-push";
import { decisionPushOptedIn, setDecisionPushOptIn } from "@/features/notifications/decision-push-preference";
import {
  clearCachedReservations,
  clearCachedAvailability,
  initializeDatabase,
} from "@/storage/database";
import { clearSession, loadSession, saveSession } from "@/storage/session";
import type { User } from "@/types/domain";

type AuthContextValue = {
  accessToken: string | null;
  user: User | null;
  isRestoring: boolean;
  signIn: (email: string, password: string) => Promise<User>;
  signUp: (email: string, password: string) => Promise<User>;
  signOut: () => Promise<void>;
  decisionPushEnabled: boolean;
  enableDecisionPush: () => Promise<void>;
  disableDecisionPush: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [decisionPushEnabled, setDecisionPushEnabled] = useState(false);
  const pushRegistration = useRef<{ token: string; session: string } | null>(null);
  const pushPreferenceRead = useRef(0);
  const sessionGeneration = useRef(0);

  const signOut = useCallback(async () => {
    sessionGeneration.current += 1;
    pushPreferenceRead.current += 1;
    const userId = user?.id;
    const registration = pushRegistration.current;
    pushRegistration.current = null;
    setAccessToken(null);
    setUser(null);
    setDecisionPushEnabled(false);
    queryClient.clear();
    const cleanup = [
      { name: "session", run: () => clearSession() },
      { name: "reminders", run: () => clearReminders() },
      ...(registration ? [{ name: "push", run: () => removeDecisionPush(registration.session, registration.token) }] : []),
      ...(userId ? [
        { name: "reservations", run: () => clearCachedReservations(userId) },
        { name: "availability", run: () => clearCachedAvailability(userId) },
      ] : []),
    ];
    await Promise.all(cleanup.map(async ({ name, run }) => {
      try { await run(); }
      catch { logRuntime("warn", "signout_cleanup_failed", { resource: name }); }
    }));
  }, [queryClient, user?.id]);

  useEffect(() => {
    if (!accessToken || !user || user.role === "ADMIN") return;
    let active = true;
    const generation = sessionGeneration.current;
    const read = ++pushPreferenceRead.current;
    void decisionPushOptedIn(user.id).then((enabled) => {
      if (active && generation === sessionGeneration.current && read === pushPreferenceRead.current) setDecisionPushEnabled(enabled);
    }).catch(() => logRuntime("warn", "push_preference_read_failed"));
    return () => { active = false; };
  }, [accessToken, user]);

  useEffect(() => {
    if (!accessToken || !user || user.role === "ADMIN" || !decisionPushEnabled) return;
    let active = true;
    const generation = sessionGeneration.current;
    const isCurrent = () => active && generation === sessionGeneration.current;
    let pending = false;
    const register = async (force = false) => {
      if (pending || (!force && pushRegistration.current?.session === accessToken)) return;
      pending = true;
      try {
        const token = await registerDecisionPush(accessToken, isCurrent);
        if (token && isCurrent()) pushRegistration.current = { token, session: accessToken };
        else if (token) await removeDecisionPush(accessToken, token);
      } catch { logRuntime("warn", "push_registration_failed"); }
      finally { pending = false; }
    };
    void register();
    const unsubscribe = watchDecisionPushTokens(() => void register(true));
    return () => { active = false; unsubscribe(); };
  }, [accessToken, user, decisionPushEnabled]);

  const enableDecisionPush = useCallback(async () => {
    if (!accessToken || !user || user.role === "ADMIN") throw new Error("Sign in as a student to enable updates.");
    const generation = sessionGeneration.current;
    let token: string | null;
    try { token = await registerDecisionPush(accessToken, () => generation === sessionGeneration.current, true); }
    catch {
      logRuntime("warn", "push_registration_failed");
      throw new Error("Unable to enable decision alerts. Check your connection and try again.");
    }
    if (!token) throw new Error("Notifications are unavailable or disabled. Enable them in device settings and try again.");
    if (generation !== sessionGeneration.current) {
      await removeDecisionPush(accessToken, token);
      return;
    }
    try { await setDecisionPushOptIn(user.id, true); }
    catch {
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
  }, [accessToken, user]);

  const disableDecisionPush = useCallback(async () => {
    if (!user) return;
    const registration = pushRegistration.current;
    if (registration) await removeDecisionPush(registration.session, registration.token);
    pushRegistration.current = null;
    await setDecisionPushOptIn(user.id, false);
    pushPreferenceRead.current += 1;
    setDecisionPushEnabled(false);
  }, [user]);

  useEffect(() => {
    let active = true;
    Promise.all([initializeDatabase(), loadSession()])
      .then(([, session]) => {
        if (!active || !session) return;
        setAccessToken(session.accessToken);
        setUser(session.user);
      })
      .finally(() => {
        if (active) setIsRestoring(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(accessToken ? signOut : undefined);
    return () => setUnauthorizedHandler(undefined);
  }, [accessToken, signOut]);

  const applySession = useCallback(async (session: { accessToken: string; user: User }) => {
    await saveSession(session.accessToken, session.user);
    setAccessToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const signIn = useCallback(async (email: string, password: string) =>
    applySession(await authRepository.signIn({ email, password })), [applySession]);

  const signUp = useCallback(async (email: string, password: string) =>
    applySession(await authRepository.signUp({ email, password })), [applySession]);

  const value = useMemo(
    () => ({ accessToken, user, isRestoring, signIn, signUp, signOut, decisionPushEnabled, enableDecisionPush, disableDecisionPush }),
    [accessToken, user, isRestoring, signIn, signUp, signOut, decisionPushEnabled, enableDecisionPush, disableDecisionPush],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider.");
  return value;
}
