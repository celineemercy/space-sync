import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/providers/auth-provider";
import { apiRequest } from "@/lib/api";

export type InboxContext = {
  roomCode: string;
  roomName: string;
  startsAt: string;
  endsAt: string;
  offerExpiresAt?: string | null;
};

export type InboxItem = {
  id: string;
  kind: string;
  targetId: string;
  createdAt: string;
  readAt: string | null;
  context?: InboxContext;
};

export type InboxPage = {
  items: InboxItem[];
  unread: number;
  nextCursor: string | null;
};

export function useInboxUnreadCount() {
  const { user, accessToken } = useAuth();
  return useQuery({
    queryKey: ["inbox-unread", user?.id],
    queryFn: () =>
      apiRequest<{ unread: number }>("/inbox/unread-count", {}, accessToken),
    enabled: Boolean(user),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
}

export function useInbox() {
  const { user, accessToken } = useAuth();
  return useQuery({
    queryKey: ["inbox", user?.id],
    queryFn: () => apiRequest<InboxPage>("/inbox", {}, accessToken),
    enabled: Boolean(user),
    refetchInterval: 120_000,
    refetchIntervalInBackground: false,
  });
}

export function useWaitlist() {
  const { user, accessToken } = useAuth();
  return useQuery({
    queryKey: ["waitlist", user?.id],
    queryFn: () => apiRequest<{
      enabled: boolean;
      items: {
        id: string; startsAt: string; endsAt: string; offerExpiresAt: string | null;
        reservationId: string | null; state: "QUEUED" | "OFFERED" | "WITHDRAWN" | "CLAIMED" | "EXPIRED";
        room: { id: string; name: string };
      }[];
    }>("/waitlist", {}, accessToken),
    enabled: user?.role === "STUDENT",
    refetchInterval: (query) =>
      query.state.data?.items.some((item) => item.state === "OFFERED")
        ? 30_000
        : 120_000,
    refetchIntervalInBackground: false,
  });
}
