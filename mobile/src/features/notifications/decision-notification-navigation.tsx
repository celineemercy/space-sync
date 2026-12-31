import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { scheduledReservationIds, syncReservationReminders } from "@/features/reminders/reminders";
import { reservationsRepository } from "@/features/reservations/repository";
import { useAuth } from "@/providers/auth-provider";

export function DecisionNotificationNavigation() {
  const response = Notifications.useLastNotificationResponse();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { accessToken, isAuthenticated, user, isRestoring } = useAuth();
  const handled = useRef<string | null>(null);

  const studentId = user?.role === "STUDENT" ? user.id : undefined;
  const session = useRef({ active: false, pending: null as Promise<void> | null });
  const refreshReminders = useCallback(() => {
    const current = session.current;
    if (!current.active || current.pending) return;
    current.pending = (async () => {
      const ids = await scheduledReservationIds();
      for (const id of ids) {
        if (!current.active) return;
        try {
          const reservation = await reservationsRepository.fetchById(id, accessToken);
          await syncReservationReminders([reservation], () => current.active);
        } catch {
          // Keep the scheduled reminder when the server state cannot be verified.
        }
      }
    })().catch(() => undefined).finally(() => { current.pending = null; });
  }, [accessToken]);

  useEffect(() => {
    if (!studentId || isRestoring || !(isAuthenticated ?? Boolean(accessToken))) return;
    const current = { active: true, pending: null };
    session.current = current;
    refreshReminders();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshReminders();
    });
    return () => {
      current.active = false;
      subscription.remove();
    };
  }, [studentId, isRestoring, isAuthenticated, accessToken, refreshReminders]);

  useEffect(() => {
    if (
      !user ||
      isRestoring ||
      !(isAuthenticated ?? Boolean(accessToken)) ||
      typeof Notifications.addNotificationReceivedListener !== "function"
    ) {
      return;
    }
    const sub = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({ queryKey: ["inbox", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["inbox-unread", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["waitlist", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["reservations", user.id] });
    });
    return () => sub.remove();
  }, [user, isRestoring, isAuthenticated, accessToken, queryClient]);

  useEffect(() => {
    if (!response || isRestoring || !(isAuthenticated ?? Boolean(accessToken)) || !user) return;
    const notification = response.notification;
    const id = notification.request.content.data?.reservationId;
    const status = notification.request.content.data?.status;
    const kind = notification.request.content.data?.kind;
    if (handled.current === notification.request.identifier) return;
    handled.current = notification.request.identifier;
    void Notifications.clearLastNotificationResponseAsync();
    if (
      user.role === "STUDENT" &&
      response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER &&
      kind === "waitlist_offer"
    ) {
      void queryClient.invalidateQueries({ queryKey: ["waitlist", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["inbox", user.id] });
      void queryClient.invalidateQueries({ queryKey: ["inbox-unread", user.id] });
      router.push("/(app)/waitlist");
      return;
    }
    const isAllowedNotification =
      ["CONFIRMED", "REJECTED"].includes(String(status)) || kind === "reminder";
    if (
      user.role === "ADMIN" ||
      response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER ||
      typeof id !== "string" ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(id) ||
      !isAllowedNotification
    ) {
      return;
    }
    void queryClient.invalidateQueries({ queryKey: ["reservations", user.id] });
    void queryClient.invalidateQueries({ queryKey: ["inbox", user.id] });
    void queryClient.invalidateQueries({ queryKey: ["inbox-unread", user.id] });
    refreshReminders();
    router.push({ pathname: "/(app)/reservation/[id]", params: { id } });
  }, [response, isRestoring, isAuthenticated, accessToken, user, queryClient, router, refreshReminders]);

  return null;
}
