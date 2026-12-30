import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/providers/auth-provider";

export function useBookingContext() {
  const { accessToken, isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ["booking-context"],
    enabled: isAuthenticated ?? Boolean(accessToken),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { timeZone } = await apiRequest<{ timeZone: string }>(
        "/rooms/booking-context",
        { method: "GET" },
        accessToken,
      );
      if (!timeZone) throw new Error("Campus time zone is unavailable.");
      new Intl.DateTimeFormat("en", { timeZone });
      return timeZone;
    },
  });
}
