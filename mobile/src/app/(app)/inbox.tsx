import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { useInbox, type InboxPage } from "@/features/room-workflows/queries";
import { apiRequest } from "@/lib/api";
import { toCampusLabel } from "@/lib/date-time";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";

const labels: Record<string, string> = {
  CONFIRMED: "Reservation approved",
  REJECTED: "Reservation rejected",
  CHANGE_APPROVED: "Reservation change approved",
  CHANGE_REJECTED: "Reservation change rejected",
  WAITLIST_OFFER: "A waitlisted room is available",
};

export default function InboxScreen() {
  const { accessToken, user } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const client = useQueryClient();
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
    <Screen>
      {query.isLoading ? <LoadingState label="Loading notifications..." /> : null}
      {query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /> : null}
      {query.data?.unread ? <AppButton label="Mark all as read" onPress={() => read.mutate(undefined)} loading={read.isPending} /> : null}
      {query.data && !items.length ? <Text style={{ color: colors.text }}>No notifications yet.</Text> : null}
      {items.map((item) => (
        <AppButton key={item.id} variant="secondary"
          label={`${item.readAt ? "" : "Unread · "}${labels[item.kind] ?? "Reservation update"} · ${toCampusLabel(item.createdAt)}`}
          onPress={() => {
            if (!item.readAt) read.mutate(item.id);
            if (item.kind === "WAITLIST_OFFER") {
              router.push({ pathname: "/(app)/waitlist", params: { entryId: item.targetId } });
            } else {
              router.push({ pathname: "/(app)/reservation/[id]", params: { id: item.targetId } });
            }
          }}
        />
      ))}
      {cursor ? <AppButton label="Load older notifications" onPress={() => more.mutate(cursor)} loading={more.isPending} /> : null}
      {read.error || more.error ? <StatusMessage error={read.error ?? more.error} /> : null}
    </Screen>
  );
}
