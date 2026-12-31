import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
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
import { useBookingContext } from "@/features/rooms/booking-context";
import {
  ReservationNextStep,
  reservationStatusLabel,
  useReservationClock,
} from "@/features/reservations/reservation-next-step";
import { bookingError } from "@/features/reservations/booking-error";
import { shareReservationIcs } from "@/features/reservations/calendar-export";
import { ChangeList } from "@/features/booking-tools/change-list";
import { toCampusLabel } from "@/lib/date-time";

export default function ReservationDetailScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const id = Array.isArray(params.id)
    ? (params.id[0] ?? "")
    : (params.id ?? "");
  const router = useRouter();
  const { accessToken } = useAuth();
  const { colors } = useTheme();
  const { t, language } = useI18n();
  const query = useReservation(id);
  const bookingContext = useBookingContext();
  const timeZone = bookingContext.data;
  const refresh = () => {
    void query.refetch();
    void bookingContext.refetch();
  };
  const formatTime = (value: string) =>
    timeZone
      ? toCampusLabel(value, timeZone, language)
      : t("bookingTimeUnknown");
  const client = useQueryClient();
  const [confirmCheckout, setConfirmCheckout] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const checkout = useMutation({
    mutationFn: () =>
      apiRequest(
        `/reservations/${encodeURIComponent(id)}/check-out`,
        { method: "POST" },
        accessToken,
      ),
    onSuccess: async () => {
      setConfirmCheckout(false);
      await cancelReminder(id).catch(() => undefined);
      await Promise.all(
        ["reservations", "room-schedule", "availability", "waitlist"].map(
          (key) => client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  const cancelMutation = useMutation({
    mutationFn: () =>
      apiRequest(
        `/reservations/${encodeURIComponent(id)}/cancel`,
        { method: "PATCH" },
        accessToken,
      ),
    onSuccess: async () => {
      setConfirmCancel(false);
      await cancelReminder(id).catch(() => undefined);
      await Promise.all(
        ["reservations", "room-schedule", "availability", "waitlist"].map(
          (key) => client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
  const reservation = query.data?.reservation;
  const nowMs = useReservationClock(reservation ? [reservation] : []);
  const startMs = reservation ? Date.parse(reservation.startsAt) : NaN;
  const endMs = reservation ? Date.parse(reservation.endsAt) : NaN;

  return (
    <Screen contentContainerStyle={styles.content}>
      {query.isLoading ? (
        <LoadingState label={t("loadingBooking")} />
      ) : query.error && !query.data ? (
        <ErrorState
          error={bookingError(query.error, t)}
          retrying={query.isFetching}
          onRetry={refresh}
        />
      ) : !reservation ? (
        <Text style={[styles.message, { color: colors.text }]}>
          {t("bookingUnavailable")}
        </Text>
      ) : (
        <View
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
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
          <ChangeList reservationId={reservation.id} timeZone={timeZone} />
          <Text style={[styles.eyebrow, { color: colors.accent }]}>
            {t("bookingDetailHeading")}
          </Text>
          <Text style={[styles.title, { color: colors.text }]}>
            {reservation.room.name}
          </Text>
          <Text style={[styles.text, { color: colors.textSecondary }]}>
            {t("bookingRoomInfo", {
              code: reservation.room.code,
              location: reservation.room.location,
            })}
          </Text>
          <Text style={[styles.text, { color: colors.textSecondary }]}>
            {timeZone
              ? t("bookingTimeRange", {
                  start: formatTime(reservation.startsAt),
                  end: formatTime(reservation.endsAt),
                })
              : t("bookingTimeUnknown")}
          </Text>
          {reservation.purpose ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>
              {t("bookingPurposeInfo", { purpose: reservation.purpose })}
            </Text>
          ) : null}
          {reservation.organization ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>
              {t("bookingOrganizationInfo", {
                organization: reservation.organization,
              })}
            </Text>
          ) : null}
          {reservation.expectedAttendees != null ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>
              {t("bookingAttendeesInfo", {
                count: reservation.expectedAttendees,
                max: reservation.room.capacity,
              })}
            </Text>
          ) : null}
          <Text style={[styles.status, { color: colors.primary }]}>
            {t("bookingStatusInfo", {
              status: reservationStatusLabel(reservation, nowMs, t),
            })}
          </Text>
          {reservation.checkedInAt ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>
              {t("bookingCheckedInInfo", {
                time: formatTime(reservation.checkedInAt),
              })}
            </Text>
          ) : null}
          {reservation.checkedOutAt ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>
              {t("bookingCheckedOutInfo", {
                time: formatTime(reservation.checkedOutAt),
              })}
            </Text>
          ) : null}
          {!query.data?.stale &&
          reservation.status === "CONFIRMED" &&
          reservation.checkedInAt &&
          !reservation.checkedOutAt &&
          nowMs < endMs ? (
            <AppButton
              label={t("finishUsingRoom")}
              onPress={() => {
                checkout.reset();
                setConfirmCheckout(true);
              }}
            />
          ) : null}
          {!query.data?.stale &&
          ["PENDING", "CONFIRMED"].includes(reservation.status) &&
          !reservation.checkedOutAt &&
          nowMs < endMs ? (
            <AppButton
              label={t("cancelBooking")}
              variant="danger"
              onPress={() => {
                cancelMutation.reset();
                setConfirmCancel(true);
              }}
            />
          ) : null}
          {!query.data?.stale &&
          ["PENDING", "CONFIRMED"].includes(reservation.status) &&
          !reservation.checkedOutAt &&
          nowMs < endMs ? (
            <AppButton
              label="Add to calendar (.ics)"
              variant="secondary"
              onPress={() => {
                void shareReservationIcs(reservation).catch(() => undefined);
              }}
            />
          ) : null}
          <AppButton
            label="Book this room again"
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: "/(app)/room/[id]",
                params: { id: reservation.room.id },
              })
            }
          />
          <ReservationNextStep
            reservation={reservation}
            now={nowMs}
            timeZone={timeZone}
            stale={Boolean(query.data?.stale)}
            onRefresh={refresh}
          />
        </View>
      )}
      <ConfirmationDialog
        visible={confirmCheckout}
        title={t("checkoutTitle")}
        description={t("checkoutMessage")}
        confirmLabel={t("checkoutConfirm")}
        onConfirm={() => checkout.mutate()}
        onClose={() => setConfirmCheckout(false)}
        loading={checkout.isPending}
        error={bookingError(checkout.error, t)}
      />
      <ConfirmationDialog
        visible={confirmCancel}
        title={t("cancelBookingTitle")}
        description={
          reservation
            ? t("cancelBookingMessage", {
                room: reservation.room.name,
                time: formatTime(reservation.startsAt),
              })
            : ""
        }
        confirmLabel={t("cancelBooking")}
        cancelLabel={t("keepBooking")}
        tone="danger"
        onConfirm={() => cancelMutation.mutate()}
        onClose={() => setConfirmCancel(false)}
        loading={cancelMutation.isPending}
        error={bookingError(cancelMutation.error, t)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingTop: Spacing.xl },
  card: {
    gap: Spacing.md,
    padding: Spacing.xl,
    borderWidth: 1,
    borderRadius: Radius.lg,
  },
  eyebrow: { ...Typography.overline },
  title: { ...Typography.headline },
  text: { ...Typography.body },
  status: { ...Typography.bodyStrong },
  message: { ...Typography.body },
});
