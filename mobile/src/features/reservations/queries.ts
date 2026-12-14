import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  reservationsRepository,
  type CreateReservationInput,
} from "@/features/reservations/repository";
import {
  cancelReservation,
  createReservation,
  loadReservations,
  type ReservationListResult,
} from "@/features/reservations/use-cases";
import { useAuth } from "@/providers/auth-provider";
import { cancelReminder } from "@/features/reminders/reminders";

export function useReservations() {
  const { accessToken, isAuthenticated, user } = useAuth();
  return useQuery<ReservationListResult>({
    queryKey: ["reservations", user?.id],
    enabled: Boolean((isAuthenticated ?? Boolean(accessToken)) && user),
    queryFn: () => {
      if (!user) throw new Error("A signed-in user is required.");
      return loadReservations(user.id, accessToken);
    },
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
    }: {
      reservationId: string;
      roomCode: string;
    }) => reservationsRepository.checkIn(reservationId, roomCode, accessToken),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}

export function useCheckInByRoom() {
  const { accessToken } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roomCode: string) =>
      reservationsRepository.checkInByRoom(roomCode, accessToken),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["reservations"] });
    },
  });
}
