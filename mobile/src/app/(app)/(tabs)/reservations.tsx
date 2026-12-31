import { useState } from "react";
import { useInboxUnreadCount, useWaitlist } from "@/features/room-workflows/queries";
import { useRouter } from "expo-router";
import { Alert, Platform, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { Screen } from "@/components/ui/screen";
import { BookingCardSkeletonList } from "@/components/ui/skeleton";
import { OfflineBanner, StatusMessage } from "@/components/ui/status-message";
import {
  Radius,
  Shadows,
  Spacing,
  Typography,
  type ThemeColors,
} from "@/constants/theme";
import { ReminderButton } from "@/features/reminders/reminder-button";
import {
  useCancelReservation,
  useReservations,
} from "@/features/reservations/queries";
import { useBookingContext } from "@/features/rooms/booking-context";
import {
  ReservationNextStep,
  reservationStatusLabel,
  useReservationClock,
} from "@/features/reservations/reservation-next-step";
import { bookingError } from "@/features/reservations/booking-error";
import { toCampusLabel } from "@/lib/date-time";
import { logRuntime } from "@/lib/runtime-log";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";
import type { Reservation } from "@/types/domain";

function statusPillStyle(
  reservation: Reservation,
  now: number,
  colors: ThemeColors,
) {
  if (reservation.status === "CONFIRMED") {
    const completed = new Date(reservation.endsAt).getTime() <= now;
    if (completed) {
      return {
        bg: colors.neutralSurface,
        border: colors.border,
        text: colors.neutral,
      };
    }
    return {
      bg: colors.successSurface,
      border: colors.successBorder,
      text: colors.success,
    };
  }
  if (reservation.status === "PENDING") {
    return {
      bg: colors.warningSurface,
      border: colors.warningBorder,
      text: colors.warning,
    };
  }
  if (reservation.status === "REJECTED") {
    return {
      bg: colors.dangerSurface,
      border: colors.dangerBorder,
      text: colors.danger,
    };
  }
  return {
    bg: colors.neutralSurface,
    border: colors.border,
    text: colors.neutral,
  };
}

export default function ReservationsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { t, language } = useI18n();
  const { showToast } = useToast();
  const reservationsQuery = useReservations();
  const bookingContext = useBookingContext();
  const timeZone = bookingContext.data;
  const refresh = () => {
    void reservationsQuery.refetch();
    void bookingContext.refetch();
  };
  const inbox = useInboxUnreadCount();
  const waitlist = useWaitlist();
  const cancellation = useCancelReservation();
  const [reservationToCancel, setReservationToCancel] =
    useState<Reservation | null>(null);
  const reservations = reservationsQuery.data?.reservations ?? [];
  const now = useReservationClock(reservations);
  const pending = reservations
    .filter((item) => item.status === "PENDING")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const confirmed = reservations
    .filter(
      (item) =>
        item.status === "CONFIRMED" &&
        !item.checkedOutAt &&
        new Date(item.endsAt).getTime() > now,
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const rejected = reservations
    .filter((item) => item.status === "REJECTED")
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const completed = reservations
    .filter(
      (item) =>
        ["CANCELLED", "EXPIRED", "NO_SHOW"].includes(item.status) ||
        (item.status === "CONFIRMED" &&
          (item.checkedOutAt || new Date(item.endsAt).getTime() <= now)),
    )
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  const confirmCancellation = (reservation: Reservation) => {
    if (reservationsQuery.data?.stale) {
      if (Platform.OS === "web") {
        window.alert(t("reconnectCancel"));
        return;
      }
      Alert.alert(t("connectionRequired"), t("reconnectCancel"));
      return;
    }

    cancellation.reset();
    setReservationToCancel(reservation);
  };

  const cancelReservation = async () => {
    if (!reservationToCancel) return;
    try {
      await cancellation.mutateAsync(reservationToCancel.id);
      setReservationToCancel(null);
      showToast(t("bookingCancelled"));
    } catch {
      logRuntime("warn", "cancellation_failed");
    }
  };

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <AppHeader
        title={t("bookingsTitle")}
        description={
          pending.length
            ? t("pendingCount", { count: pending.length })
            : t("bookingsDescription")
        }
      />
      <Screen
        bottomInset={false}
        contentContainerStyle={styles.content}
        refreshing={
          reservationsQuery.isFetching && !reservationsQuery.isLoading
        }
        onRefresh={refresh}
      >
        <AppButton
          label={
            inbox.data?.unread
              ? t("notificationsUnreadButton", { count: inbox.data.unread })
              : t("notificationsButton")
          }
          variant="secondary"
          onPress={() => router.push("/(app)/inbox")}
        />
        {waitlist.data?.enabled || waitlist.data?.items.length ? (
          <AppButton
            label={t("waitlistButton")}
            variant="secondary"
            onPress={() => router.push("/(app)/waitlist")}
          />
        ) : null}
        {reservationsQuery.data?.stale ? (
          <OfflineBanner updatedAt={reservationsQuery.data.updatedAt} />
        ) : null}
        {reservationsQuery.error && reservationsQuery.data ? (
          <ErrorState
            error={bookingError(reservationsQuery.error, t)}
            retrying={reservationsQuery.isFetching}
            onRetry={refresh}
          />
        ) : null}
        {reservationsQuery.historyError ? (
          <ErrorState
            error={bookingError(reservationsQuery.historyError, t)}
            retrying={reservationsQuery.isFetching}
            onRetry={refresh}
          />
        ) : null}
        {cancellation.error ? (
          <StatusMessage error={bookingError(cancellation.error, t)} />
        ) : null}

        {reservationsQuery.isLoading ? (
          <BookingCardSkeletonList label={t("loadingBookings")} />
        ) : reservationsQuery.error && !reservationsQuery.data ? (
          <ErrorState
            error={bookingError(reservationsQuery.error, t)}
            retrying={reservationsQuery.isFetching}
            onRetry={refresh}
          />
        ) : reservations.length === 0 && reservationsQuery.historyLoading ? (
          <LoadingState label={t("loadingHistory")} />
        ) : reservations.length === 0 &&
          (reservationsQuery.error ||
            reservationsQuery.historyError) ? null : reservations.length ===
          0 ? (
          <View
            style={[
              styles.emptyState,
              Shadows.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {t("noBookingsYet")}
            </Text>
            <Text style={[styles.empty, { color: colors.textMuted }]}>
              {t("noBookingsHint")}
            </Text>
            <AppButton
              label={t("findRoom")}
              onPress={() => router.push("/(app)/(tabs)/search")}
            />
          </View>
        ) : (
          <>
            {pending.length ? (
              <ReservationSection
                title={t("pendingBookings")}
                reservations={pending}
                now={now}
                stale={Boolean(reservationsQuery.data?.stale)}
                timeZone={timeZone}
                onRefresh={refresh}
                onCancel={confirmCancellation}
                cancellingId={
                  cancellation.isPending ? cancellation.variables : undefined
                }
              />
            ) : null}
            {confirmed.length ? (
              <ReservationSection
                title={t("upcomingBookings")}
                reservations={confirmed}
                now={now}
                stale={Boolean(reservationsQuery.data?.stale)}
                timeZone={timeZone}
                onRefresh={refresh}
                onCancel={confirmCancellation}
                cancellingId={
                  cancellation.isPending ? cancellation.variables : undefined
                }
              />
            ) : null}
            {rejected.length ? (
              <ReservationSection
                title={t("rejectedBookings")}
                reservations={rejected}
                now={now}
                stale={Boolean(reservationsQuery.data?.stale)}
                timeZone={timeZone}
                onRefresh={refresh}
              />
            ) : null}
            {completed.length ? (
              <ReservationSection
                title={t("pastBookings")}
                reservations={completed}
                now={now}
                stale={Boolean(reservationsQuery.data?.stale)}
                timeZone={timeZone}
                onRefresh={refresh}
              />
            ) : null}
          </>
        )}
        {reservationsQuery.hasMore ? (
          <AppButton
            label={t("moreBookingHistory")}
            variant="secondary"
            loading={reservationsQuery.loadingMore}
            onPress={() => void reservationsQuery.loadMore()}
          />
        ) : null}
      </Screen>
      <ConfirmationDialog
        visible={Boolean(reservationToCancel)}
        title={t("cancelBookingTitle")}
        description={
          reservationToCancel
            ? t("cancelBookingMessage", {
                room: reservationToCancel.room.name,
                time: timeZone
                  ? toCampusLabel(
                      reservationToCancel.startsAt,
                      timeZone,
                      language,
                    )
                  : t("bookingTimeUnknown"),
              })
            : ""
        }
        confirmLabel={t("cancelBooking")}
        cancelLabel={t("keepBooking")}
        tone="danger"
        loading={cancellation.isPending}
        error={bookingError(cancellation.error, t)}
        onClose={() => setReservationToCancel(null)}
        onConfirm={cancelReservation}
      />
    </View>
  );
}

function ReservationSection({
  title,
  reservations,
  now,
  stale = false,
  timeZone,
  onRefresh,
  onCancel,
  cancellingId,
}: {
  title: string;
  reservations: Reservation[];
  now: number;
  stale?: boolean;
  timeZone?: string;
  onRefresh: () => void;
  onCancel?: (reservation: Reservation) => void;
  cancellingId?: string;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { t, language } = useI18n();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
      {reservations.map((reservation) => {
        const pill = statusPillStyle(reservation, now, colors);
        const start = timeZone
          ? toCampusLabel(reservation.startsAt, timeZone, language)
          : t("bookingTimeUnknown");
        const end = timeZone
          ? toCampusLabel(reservation.endsAt, timeZone, language)
          : t("bookingTimeUnknown");
        const status = reservationStatusLabel(reservation, now, t);
        return (
          <View
            key={reservation.id}
            style={[
              styles.card,
              Shadows.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View
              accessible
              accessibilityLabel={t("bookingCardLabel", {
                code: reservation.room.code,
                room: reservation.room.name,
                time: t("bookingTimeRange", { start, end }),
                status,
              })}
            >
              <View style={styles.row}>
                <View style={styles.flex}>
                  <Text
                    importantForAccessibility="no"
                    style={[styles.code, { color: colors.primary }]}
                  >
                    {reservation.room.code}
                  </Text>
                  <Text
                    importantForAccessibility="no"
                    style={[styles.title, { color: colors.text }]}
                  >
                    {reservation.room.name}
                  </Text>
                </View>
                <View
                  style={[
                    styles.statusWrap,
                    { backgroundColor: pill.bg, borderColor: pill.border },
                  ]}
                >
                  <Text style={[styles.status, { color: pill.text }]}>
                    {status}
                  </Text>
                </View>
              </View>
              {onCancel ? (
                <Text
                  importantForAccessibility="no"
                  style={[styles.location, { color: colors.textMuted }]}
                >
                  {reservation.room.location}
                </Text>
              ) : null}
              <Text
                importantForAccessibility="no"
                style={[styles.time, { color: colors.text }]}
              >
                {start}
              </Text>
              {onCancel ? (
                <Text
                  importantForAccessibility="no"
                  style={[styles.timeEnd, { color: colors.textSecondary }]}
                >
                  {t("bookingUntil", { time: end })}
                </Text>
              ) : null}
            </View>
            <ReservationNextStep
              compact
              reservation={reservation}
              now={now}
              timeZone={timeZone}
              stale={stale}
              onRefresh={onRefresh}
            />
            <AppButton
              label={t("viewBooking")}
              variant="secondary"
              size="sm"
              onPress={() =>
                router.push({
                  pathname: "/(app)/reservation/[id]",
                  params: { id: reservation.id },
                })
              }
            />
            {onCancel ? (
              <View
                style={[styles.cardActions, { borderTopColor: colors.border }]}
              >
                {reservation.status === "CONFIRMED" ? (
                  <ReminderButton reservation={reservation} />
                ) : null}
                <AppButton
                  label={t("cancelBooking")}
                  variant="danger"
                  size="sm"
                  loading={cancellingId === reservation.id}
                  onPress={() => onCancel(reservation)}
                />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { paddingTop: Spacing.md },
  section: { gap: Spacing.md },
  sectionTitle: { ...Typography.title },
  emptyState: {
    gap: Spacing.md,
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  emptyTitle: { ...Typography.title, textAlign: "center" },
  empty: {
    textAlign: "center",
    ...Typography.body,
  },
  card: {
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.xs,
  },
  row: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.md },
  flex: { flex: 1 },
  code: { ...Typography.overline },
  title: { ...Typography.title },
  location: { ...Typography.body },
  time: { ...Typography.bodyStrong, marginTop: 4 },
  timeEnd: { ...Typography.body },
  statusWrap: {
    borderWidth: 1,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  status: { ...Typography.caption },
  cardActions: {
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: 1,
  },
});
