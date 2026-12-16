import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useAuth } from "@/providers/auth-provider";

export function DecisionNotificationNavigation() {
  const response = Notifications.useLastNotificationResponse();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { accessToken, isAuthenticated, user, isRestoring } = useAuth();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response || isRestoring || !(isAuthenticated ?? Boolean(accessToken)) || !user) return;
    const notification = response.notification;
    const id = notification.request.content.data?.reservationId;
    const status = notification.request.content.data?.status;
    const kind = notification.request.content.data?.kind;
    if (handled.current === notification.request.identifier) return;
    handled.current = notification.request.identifier;
    void Notifications.clearLastNotificationResponseAsync();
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
    router.push({ pathname: "/(app)/reservation/[id]", params: { id } });
  }, [response, isRestoring, isAuthenticated, accessToken, user, queryClient, router]);

  return null;
}
