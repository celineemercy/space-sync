import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/providers/auth-provider";
import { loadWeekSchedule, SCHEDULE_TTL, upcomingScheduleDates } from "./schedule";

export function useRoomSchedule(roomId: string, focusDate?: string, timeZone?: string, now?: number) {
  const { accessToken, isAuthenticated } = useAuth();
  const defaultWindow = upcomingScheduleDates(now, timeZone);
  const start =
    focusDate && !defaultWindow.includes(focusDate) ? focusDate : undefined;
  return useQuery({
    queryKey: ["room-schedule", roomId, start ?? "default"],
    enabled: Boolean(roomId && (isAuthenticated ?? Boolean(accessToken))),
    queryFn: () => loadWeekSchedule(roomId, accessToken, start),
    staleTime: SCHEDULE_TTL,
    refetchInterval: SCHEDULE_TTL,
  });
}
