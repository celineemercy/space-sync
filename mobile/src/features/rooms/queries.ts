import { useMutation, useQuery } from "@tanstack/react-query";
import {
  loadRoom,
  loadRooms,
  searchAvailableRooms,
  type RoomListResult,
} from "@/features/rooms/use-cases";
import type { AvailabilityInput } from "@/types/domain";
import { useAuth } from "@/providers/auth-provider";

const ROOM_CATALOG_STALE_TIME = 5 * 60_000;

export function useRooms() {
  const { accessToken, isAuthenticated } = useAuth();
  return useQuery<RoomListResult>({
    queryKey: ["rooms"],
    staleTime: ROOM_CATALOG_STALE_TIME,
    enabled: isAuthenticated ?? Boolean(accessToken),
    queryFn: () => loadRooms(accessToken),
  });
}

export function useRoom(roomId: string) {
  const { accessToken, isAuthenticated } = useAuth();
  return useQuery<Awaited<ReturnType<typeof loadRoom>>>({
    queryKey: ["room", roomId],
    staleTime: ROOM_CATALOG_STALE_TIME,
    enabled: Boolean((isAuthenticated ?? Boolean(accessToken)) && roomId),
    queryFn: () => loadRoom(roomId, accessToken),
  });
}

export function useAvailabilitySearch() {
  const { accessToken, user } = useAuth();
  return useMutation({
    mutationFn: (input: AvailabilityInput) => {
      if (!user) throw new Error("A signed-in user is required.");
      return searchAvailableRooms(input, user.id, accessToken);
    },
  });
}
