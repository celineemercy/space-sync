import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/providers/auth-provider";
import { loadWeekSchedule, SCHEDULE_TTL } from "./schedule";

export function useRoomSchedule(roomId: string) {
  const { accessToken, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["room-schedule", roomId],
    enabled: Boolean(roomId && (isAuthenticated ?? Boolean(accessToken))),
    queryFn: () => loadWeekSchedule(roomId, accessToken),
    staleTime: SCHEDULE_TTL, refetchInterval: SCHEDULE_TTL,
  });
}
