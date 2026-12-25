import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { cancelReminder } from "@/features/reminders/reminders";
import { apiRequest } from "@/lib/api";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { Screen } from "@/components/ui/screen";
import { OfflineBanner } from "@/components/ui/status-message";
import { Radius, Spacing, Typography } from "@/constants/theme";
import { useReservation } from "@/features/reservations/queries";
import { ChangeList } from "@/features/booking-tools/change-list";
import { toCampusLabel } from "@/lib/date-time";

export default function ReservationDetailScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? "") : (params.id ?? "");
  const router = useRouter();
  const { accessToken } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const query = useReservation(id);
  const client = useQueryClient();
  const [confirmCheckout, setConfirmCheckout] = useState(false);
  const checkout = useMutation({
    mutationFn: () => apiRequest(`/reservations/${encodeURIComponent(id)}/check-out`, { method: "POST" }, accessToken),
    onSuccess: async () => {
      setConfirmCheckout(false);
      await cancelReminder(id).catch(() => undefined);
      await Promise.all(["reservations", "room-schedule", "availability", "waitlist"].map((key) =>
        client.invalidateQueries({ queryKey: [key] })));
    },
  });
  const reservation = query.data?.reservation;
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const startMs = reservation ? Date.parse(reservation.startsAt) : NaN;
  const endMs = reservation ? Date.parse(reservation.endsAt) : NaN;
  const graceEndMs = Number.isFinite(endMs)
    ? Math.min(startMs + 15 * 60_000, endMs)
    : startMs + 15 * 60_000;
  const showCheckInReminder = Boolean(
    reservation &&
      reservation.status === "CONFIRMED" &&
      !reservation.checkedInAt &&
      Number.isFinite(startMs) &&
      (!Number.isFinite(endMs) || endMs > nowMs) &&
      nowMs <= graceEndMs,
  );
  const canCheckIn = Boolean(
    showCheckInReminder &&
      !query.data?.stale &&
      nowMs >= startMs - 15 * 60_000 &&
      nowMs <= graceEndMs,
  );

  return (
    <Screen contentContainerStyle={styles.content}>
      {query.isLoading ? (
        <LoadingState label="Loading reservation..." />
      ) :
        query.error && !query.data ? (
        <ErrorState error={query.error} retrying={query.isFetching} onRetry={() => void query.refetch()} />
      ) :
        !reservation ? (
        <Text style={[styles.message, { color: colors.text }]}>This reservation is unavailable for this account.</Text>
      ) : (
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {query.data?.stale ? (
            <OfflineBanner updatedAt={query.data.updatedAt} />
          ) : null}
          {!query.data?.stale &&
          ["PENDING", "CONFIRMED"].includes(reservation.status) &&
          !reservation.checkedInAt &&
          startMs > nowMs ? (
            <AppButton
              label={t("changeReservationButton")}
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: "/(app)/change-reservation",
                  params: { id: reservation.id },
                })
              }
            />
          ) : null}
          <ChangeList reservationId={reservation.id} />
          <Text style={[styles.eyebrow, { color: colors.accent }]}>RESERVATION</Text>
            <Text style={[styles.title, { color: colors.text }]}>{reservation.room.name}</Text>
            <Text style={[styles.text, { color: colors.textSecondary }]}>Room {reservation.room.code} · {reservation.room.location}</Text>
            <Text style={[styles.text, { color: colors.textSecondary }]}>{toCampusLabel(reservation.startsAt)} to {" "}
            {toCampusLabel(reservation.endsAt)}</Text>
            {reservation.purpose ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>Purpose: {reservation.purpose}</Text>
          ) : null}
            {reservation.organization ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>Organization: {reservation.organization}</Text>
          ) : null}
            {reservation.expectedAttendees != null ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>Attendees: {reservation.expectedAttendees} / {" "}
              {reservation.room.capacity}</Text>
          ) : null}
            <Text style={[styles.status, { color: colors.primary }]}>Status: {reservation.checkedOutAt ? "checked out" : reservation.status.toLowerCase().replace("_", " ")}</Text>
            {reservation.checkedInAt ? (
              <Text style={[styles.text, { color: colors.textSecondary }]}>Checked in: {toCampusLabel(reservation.checkedInAt)}</Text>
            ) : null}
            {reservation.checkedOutAt ? (
              <Text style={[styles.text, { color: colors.textSecondary }]}>Checked out: {toCampusLabel(reservation.checkedOutAt)}</Text>
            ) : null}
            {!query.data?.stale && reservation.status === "CONFIRMED" && reservation.checkedInAt &&
              !reservation.checkedOutAt && nowMs < endMs ? (
              <AppButton label={t("finishUsingRoom")} onPress={() => { checkout.reset(); setConfirmCheckout(true); }} />
            ) : null}
            {showCheckInReminder ? (
              <Text style={[styles.text, { color: colors.textMuted }]}>Check in from 15 minutes before until 15 minutes after the start time to keep this booking.</Text>
            ) : null}
            {canCheckIn ? (
              <AppButton
                label={t("scanQrToCheckIn")}
                onPress={() =>
                  router.push({
                    pathname: "/(app)/scan",
                    params: { reservationId: reservation.id },
                  })
                }
              />
            ) : null}
            {reservation.status === "REJECTED" && reservation.rejectionReason ? (
            <Text style={[styles.text, { color: colors.danger }]}>Reason: {reservation.rejectionReason}</Text>
          ) : null}
          </View>
        )}
      <ConfirmationDialog visible={confirmCheckout} title="Finish using this room?"
        description="The remaining time will become available for other bookings."
        confirmLabel="Check out" onConfirm={() => checkout.mutate()}
        onClose={() => setConfirmCheckout(false)} loading={checkout.isPending} error={checkout.error} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: Spacing.xl },
  card: { gap: Spacing.md, padding: Spacing.xl, borderWidth: 1, borderRadius: Radius.lg },
  eyebrow: { ...Typography.overline },
  title: { ...Typography.headline },
  text: { ...Typography.body },
  status: { ...Typography.bodyStrong },
  message: { ...Typography.body },
});
