import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useInbox, type InboxPage } from "@/features/room-workflows/queries";
import { useBookingContext } from "@/features/rooms/booking-context";
import { apiRequest } from "@/lib/api";
import { toCampusLabel } from "@/lib/date-time";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import type { TranslationKey } from "@/i18n/translations";

const kindLabelKey: Record<string, TranslationKey> = {
  CONFIRMED: "inboxApproved",
  REJECTED: "inboxRejected",
  CHANGE_APPROVED: "inboxChangeApproved",
  CHANGE_REJECTED: "inboxChangeRejected",
  WAITLIST_OFFER: "inboxWaitlistOffer",
};

export default function InboxScreen() {
  const { accessToken, user } = useAuth();
  const { colors } = useTheme();
  const { t, language } = useI18n();
  const router = useRouter();
  const client = useQueryClient();
  const bookingContext = useBookingContext();
  const timeZone = bookingContext.data;
  const query = useInbox();
  const [pages, setPages] = useState<InboxPage[]>([]);
  const read = useMutation({
    mutationFn: (id?: string) => apiRequest(
      id ? `/inbox/${encodeURIComponent(id)}/read` : "/inbox/read-all",
      { method: "PATCH" }, accessToken,
    ),
    onSuccess: (_, id) => {
      setPages((prev) => prev.map((page) => ({
        ...page, items: page.items.map((item) =>
          !id || item.id === id ? { ...item, readAt: item.readAt ?? new Date().toISOString() } : item),
      })));
      void client.invalidateQueries({ queryKey: ["inbox-unread", user?.id] });
      return client.invalidateQueries({ queryKey: ["inbox", user?.id] });
    },
  });
  const more = useMutation({
    mutationFn: (cursor: string) => apiRequest<InboxPage>(
      `/inbox?cursor=${encodeURIComponent(cursor)}`, {}, accessToken,
    ),
    onSuccess: (page) => setPages((prev) => [...prev, page]),
  });
  const allPages = query.data ? [query.data, ...pages] : pages;
  const items = allPages.flatMap((page) => page.items)
    .filter((item, index, all) => all.findIndex((other) => other.id === item.id) === index);
  const cursor = allPages.at(-1)?.nextCursor;

  return (
    <Screen contentContainerStyle={styles.content}>
      {query.isLoading ? <LoadingState label={t("inboxLoading")} /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /> : null}
      {query.data?.unread ? (
        <AppButton label={t("inboxMarkAllRead")} onPress={() => read.mutate(undefined)} loading={read.isPending} />
      ) : null}
      {query.data && !items.length ? (
        <View style={[styles.emptyCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Ionicons name="notifications-off-outline" size={28} color={colors.textMuted} />
          <Text style={[styles.emptyText, { color: colors.textMuted }]}>{t("inboxEmpty")}</Text>
        </View>
      ) : null}
      {items.map((item) => {
        const unread = !item.readAt;
        const label = t(kindLabelKey[item.kind] ?? "inboxUpdate");
        const slotSummary = item.context
          ? `${item.context.roomCode} · ${item.context.roomName} · ${toCampusLabel(item.context.startsAt, timeZone, language)}`
          : null;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={`${unread ? `${t("inboxUnread")} · ` : ""}${label}${slotSummary ? ` · ${slotSummary}` : ""}`}
            onPress={() => {
              if (unread) read.mutate(item.id);
              if (item.kind === "WAITLIST_OFFER") {
                router.push({ pathname: "/(app)/waitlist", params: { entryId: item.targetId } });
              } else {
                router.push({ pathname: "/(app)/reservation/[id]", params: { id: item.targetId } });
              }
            }}
            style={[
              styles.card,
              Shadows.subtle,
              {
                backgroundColor: unread ? colors.primarySurface : colors.surface,
                borderColor: unread ? colors.primary : colors.border,
              },
            ]}
          >
            <View style={styles.cardRow}>
              {unread ? <View style={[styles.dot, { backgroundColor: colors.primary }]} /> : null}
              <Text style={[styles.title, { color: colors.text }]}>{label}</Text>
            </View>
            {slotSummary ? (
              <Text style={[styles.context, { color: colors.textSecondary }]}>{slotSummary}</Text>
            ) : null}
            <Text style={[styles.timestamp, { color: colors.textMuted }]}>
              {toCampusLabel(item.createdAt, timeZone, language)}
            </Text>
          </Pressable>
        );
      })}
      {cursor ? (
        <AppButton label={t("inboxLoadOlder")} variant="secondary" onPress={() => more.mutate(cursor)} loading={more.isPending} />
      ) : null}
      {read.error || more.error ? <StatusMessage error={read.error ?? more.error} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.md, paddingTop: Spacing.md },
  emptyCard: {
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
    alignItems: "center",
    gap: Spacing.sm,
  },
  emptyText: { ...Typography.body },
  card: {
    padding: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: 4,
  },
  cardRow: { flexDirection: "row", alignItems: "center", gap: Spacing.xs },
  dot: { width: 8, height: 8, borderRadius: 4 },
  title: { ...Typography.bodyStrong, flex: 1 },
  context: { ...Typography.body },
  timestamp: { ...Typography.caption },
});
