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

export function useInbox() {
  const { user, accessToken } = useAuth();
  return useQuery({
    queryKey: ["inbox", user?.id],
    queryFn: () => apiRequest<InboxPage>("/inbox", {}, accessToken),
    enabled: Boolean(user),
    refetchInterval: 30_000,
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
    refetchInterval: 15_000,
  });
}
