import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  reservationsRepository,
  type CreateReservationInput,
} from "@/features/reservations/repository";
import {
  cancelReservation,
  createReservation,
  loadReservations,
  loadReservation,
  loadReservationHistory,
  type ReservationListResult,
} from "@/features/reservations/use-cases";
import { useAuth } from "@/providers/auth-provider";
import { cancelReminder } from "@/features/reminders/reminders";

export function useReservations() {
  const { accessToken, isAuthenticated, user } = useAuth();
  const enabled = Boolean((isAuthenticated ?? Boolean(accessToken)) && user);
  const active = useQuery<ReservationListResult>({
    queryKey: ["reservations", user?.id, "active"], enabled,
    queryFn: () => loadReservations(user!.id, accessToken),
    refetchInterval: 60_000,
  });
  const history = useInfiniteQuery({
    queryKey: ["reservations", user?.id, "history"], enabled,
    initialPageParam: 1,
    refetchInterval: 60_000,
    queryFn: ({ pageParam }) => loadReservationHistory(user!.id, pageParam, accessToken),
    getNextPageParam: (last) => last.hasMore ? last.page + 1 : undefined,
  });
  const pages = history.data?.pages ?? [];
  const staleResult = active.data?.stale ? active.data : pages.find((page) => page.stale);
  const reservations = new Map(pages.flatMap((page) => page.items).map((item) => [item.id, item]));
  for (const item of active.data?.reservations ?? []) reservations.set(item.id, item);
  return {
    ...active,
    data: active.data || history.data ? {
      reservations: [...reservations.values()],
      stale: Boolean(active.data?.stale || pages.some((page) => page.stale)),
      updatedAt: staleResult?.updatedAt ?? active.data?.updatedAt ?? pages[0]?.updatedAt ?? null,
    } : undefined,
    isLoading: !active.data && !history.data && (active.isLoading || history.isLoading),
    historyLoading: history.isLoading,
    isFetching: active.isFetching || history.isFetching,
    historyError: history.error,
    refetch: () => Promise.all([active.refetch(), history.refetch()]),
    hasMore: history.hasNextPage,
    loadingMore: history.isFetchingNextPage,
    loadMore: () => history.fetchNextPage(),
  };
}

export function useReservation(id: string) {
  const { accessToken, isAuthenticated, user } = useAuth();
  return useQuery({
    queryKey: ["reservations", user?.id, "detail", id],
    enabled: Boolean((isAuthenticated ?? Boolean(accessToken)) && user && id),
    queryFn: () => loadReservation(user!.id, id, accessToken),
    refetchInterval: 30_000,
  });
}

export function useCreateReservation() {
  const { accessToken } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReservationInput) =>
      createReservation(input, accessToken),
    onSuccess: async (_result, input) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["reservations"] }),
        queryClient.invalidateQueries({ queryKey: ["waitlist"] }),
        queryClient.invalidateQueries({ queryKey: ["availability"] }),
        queryClient.invalidateQueries({
          queryKey: ["room-schedule", input.roomId],
        }),
      ]);
    },
  });
}

export function useCancelReservation() {
  const { accessToken } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reservationId: string) =>
      cancelReservation(reservationId, accessToken),
    onSuccess: async (_result, reservationId) => {
      try { await cancelReminder(reservationId); } catch { /* Server cancellation still succeeded. */ }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["reservations"] }),
        queryClient.invalidateQueries({ queryKey: ["waitlist"] }),
        queryClient.invalidateQueries({ queryKey: ["availability"] }),
        queryClient.invalidateQueries({ queryKey: ["room-schedule"] }),
      ]);
    },
  });
}

export function useCheckInReservation() {
  const { accessToken } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      reservationId,
      roomCode,
      checkInToken,
    }: {
      reservationId: string;
      roomCode: string;
      checkInToken?: string;
    }) => reservationsRepository.checkIn(reservationId, roomCode, accessToken, checkInToken),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

export function useCheckInByRoom() {
  const { accessToken } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ roomCode, checkInToken }: { roomCode: string; checkInToken?: string }) =>
      reservationsRepository.checkInByRoom(roomCode, accessToken, checkInToken),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}
