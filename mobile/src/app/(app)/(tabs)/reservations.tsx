import { useEffect, useState } from "react";
import { useInbox, useWaitlist } from "@/features/room-workflows/queries";
import { useRouter } from "expo-router";
import { Alert, AppState, Platform, StyleSheet, Text, View } from "react-native";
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
import { toCampusLabel } from "@/lib/date-time";
import { logRuntime } from "@/lib/runtime-log";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";
import type { Reservation } from "@/types/domain";

function statusLabel(
  reservation: Reservation,
  now: number,
  t: ReturnType<typeof useI18n>["t"],
) {
  if (reservation.checkedOutAt) return t("statusCheckedOut");
  if (reservation.status === "PENDING") return t("statusPending");
  if (reservation.status === "CONFIRMED") {
    return new Date(reservation.endsAt).getTime() <= now
      ? t("statusCompleted")
      : t("statusApproved");
  }
  if (reservation.status === "NO_SHOW") return t("statusNoShow");
  if (reservation.status === "EXPIRED") return t("statusExpired");
  if (reservation.status === "REJECTED") return t("statusRejected");
  return t("statusCancelled");
}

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
  const { t } = useI18n();
  const { showToast } = useToast();
  const reservationsQuery = useReservations();
  const inbox = useInbox();
  const waitlist = useWaitlist();
  const cancellation = useCancelReservation();
  const [reservationToCancel, setReservationToCancel] =
    useState<Reservation | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    (timer as unknown as { unref?: () => void }).unref?.();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setNow(Date.now());
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  const reservations = reservationsQuery.data?.reservations ?? [];
  const pending = reservations
    .filter((item) => item.status === "PENDING")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const confirmed = reservations
    .filter(
      (item) =>
        item.status === "CONFIRMED" && !item.checkedOutAt && new Date(item.endsAt).getTime() > now,
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const rejected = reservations
    .filter((item) => item.status === "REJECTED")
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const completed = reservations
    .filter(
      (item) =>
        ["CANCELLED", "EXPIRED", "NO_SHOW"].includes(item.status) ||
        (item.status === "CONFIRMED" && (item.checkedOutAt || new Date(item.endsAt).getTime() <= now)),
    )
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));

  const confirmCancellation = (reservation: Reservation) => {
    if (reservationsQuery.data?.stale) {
      if (Platform.OS === "web") {
        window.alert("Reconnect before cancelling a reservation.");
        return;
      }
      Alert.alert(
        "Connection required",
        "Reconnect before cancelling a reservation.",
      );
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
      showToast("Reservation cancelled.");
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
            ? `${pending.length} of 3 pending requests in review`
            : t("bookingsDescription")
        }
      />
      <Screen
        bottomInset={false}
        contentContainerStyle={styles.content}
        refreshing={reservationsQuery.isFetching && !reservationsQuery.isLoading}
        onRefresh={() => void reservationsQuery.refetch()}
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
            error={reservationsQuery.error}
            retrying={reservationsQuery.isFetching}
            onRetry={() => void reservationsQuery.refetch()}
          />
        ) : null}
        {reservationsQuery.historyError ? (
          <ErrorState
            error={reservationsQuery.historyError}
            retrying={reservationsQuery.isFetching}
            onRetry={() => void reservationsQuery.refetch()}
          />
        ) : null}
        {cancellation.error ? (
          <StatusMessage error={cancellation.error} />
        ) : null}

        {reservationsQuery.isLoading ? (
          <BookingCardSkeletonList label="Loading your reservations..." />
        ) : reservationsQuery.error && !reservationsQuery.data ? (
          <ErrorState
            error={reservationsQuery.error}
            retrying={reservationsQuery.isFetching}
            onRetry={() => void reservationsQuery.refetch()}
          />
        ) : reservations.length === 0 && reservationsQuery.historyLoading ? (
          <LoadingState label="Loading booking history..." />
        ) : reservations.length === 0 &&
          (reservationsQuery.error || reservationsQuery.historyError) ? null : reservations.length ===
          0 ? (
          <View
            style={[
              styles.emptyState,
              Shadows.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              No reservations yet
            </Text>
            <Text style={[styles.empty, { color: colors.textMuted }]}>
              Choose a time and find a room that works for you.
            </Text>
            <AppButton
              label="Find a room"
              onPress={() => router.push("/(app)/(tabs)/search")}
            />
          </View>
        ) : (
          <>
            {pending.length ? (
              <ReservationSection
                title="Awaiting approval"
                reservations={pending}
                now={now}
                empty="No requests are awaiting approval."
                onCancel={confirmCancellation}
                cancellingId={
                  cancellation.isPending ? cancellation.variables : undefined
                }
              />
            ) : null}
            {confirmed.length ? (
              <ReservationSection
                title="Upcoming"
                reservations={confirmed}
                now={now}
                stale={Boolean(reservationsQuery.data?.stale)}
                empty="You do not have an active reservation yet."
                onCancel={confirmCancellation}
                cancellingId={
                  cancellation.isPending ? cancellation.variables : undefined
                }
              />
            ) : null}
            {rejected.length ? (
              <ReservationSection
                title="Rejected"
                reservations={rejected}
                now={now}
                empty="Rejected requests will appear here."
              />
            ) : null}
            {completed.length ? (
              <ReservationSection
                title="Past bookings"
                reservations={completed}
                now={now}
                empty="Completed and cancelled reservations will appear here."
              />
            ) : null}
          </>
        )}
        {reservationsQuery.hasMore ? (
          <AppButton
            label="Load more history"
            variant="secondary"
            loading={reservationsQuery.loadingMore}
            onPress={() => void reservationsQuery.loadMore()}
          />
        ) : null}
      </Screen>
      <ConfirmationDialog
        visible={Boolean(reservationToCancel)}
        title="Cancel this reservation?"
        description={
          reservationToCancel
            ? `${reservationToCancel.room.name} on ${toCampusLabel(reservationToCancel.startsAt)} will become available to other students.`
            : ""
        }
        confirmLabel="Cancel reservation"
        cancelLabel="Keep reservation"
        tone="danger"
        loading={cancellation.isPending}
        error={cancellation.error}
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
  empty,
  onCancel,
  cancellingId,
}: {
  title: string;
  reservations: Reservation[];
  now: number;
  stale?: boolean;
  empty: string;
  onCancel?: (reservation: Reservation) => void;
  cancellingId?: string;
}) {
  const router = useRouter();
  const { colors } = useTheme();
  const { t } = useI18n();
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
      {!reservations.length ? (
        <Text style={[styles.empty, { color: colors.textMuted }]}>{empty}</Text>
      ) : null}
      {reservations.map((reservation) => {
        const pill = statusPillStyle(reservation, now, colors);
        const startMs = Date.parse(reservation.startsAt);
        const endMs = Date.parse(reservation.endsAt);
        const graceEnd = Math.min(startMs + 15 * 60_000, endMs);
        const needsUpcomingCheckIn =
          Boolean(onCancel) &&
          reservation.status === "CONFIRMED" &&
          !reservation.checkedInAt &&
          endMs > now &&
          now <= graceEnd;
        const canCheckInNow =
          needsUpcomingCheckIn && !stale && now >= startMs - 15 * 60_000;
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
              accessibilityLabel={`Room ${reservation.room.code}, ${reservation.room.name}, ${toCampusLabel(reservation.startsAt)} to ${toCampusLabel(reservation.endsAt)}, ${statusLabel(reservation, now, t)}`}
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
                    {statusLabel(reservation, now, t)}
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
                {toCampusLabel(reservation.startsAt)}
              </Text>
              {onCancel ? (
                <Text
                  importantForAccessibility="no"
                  style={[styles.timeEnd, { color: colors.textSecondary }]}
                >
                  Until {toCampusLabel(reservation.endsAt)}
                </Text>
              ) : null}
            </View>
            {reservation.status === "REJECTED" ? (
              <View
                style={[
                  styles.reasonBox,
                  { backgroundColor: colors.dangerSurface },
                ]}
              >
                <Text
                  accessibilityLabel={`Rejection reason: ${reservation.rejectionReason?.trim() || "No reason provided"}`}
                  style={[styles.reason, { color: colors.danger }]}
                >
                  Reason:{" "}
                  {reservation.rejectionReason?.trim() || "No reason provided"}
                </Text>
              </View>
            ) : null}
            <AppButton
              label="View booking"
              variant="secondary"
              size="sm"
              onPress={() =>
                router.push({
                  pathname: "/(app)/reservation/[id]",
                  params: { id: reservation.id },
                })
              }
            />
            {needsUpcomingCheckIn ? (
              <>
                <Text
                  style={[styles.timeEnd, { color: colors.textSecondary }]}
                >
                  Check in within 15 minutes of the start time to keep your
                  booking.
                </Text>
                {canCheckInNow ? (
                  <AppButton
                    label="Check in"
                    size="sm"
                    onPress={() =>
                      router.push({
                        pathname: "/(app)/reservation/[id]",
                        params: { id: reservation.id },
                      })
                    }
                  />
                ) : null}
              </>
            ) : null}
            {onCancel ? (
              <View
                style={[
                  styles.cardActions,
                  { borderTopColor: colors.border },
                ]}
              >
                {reservation.status === "CONFIRMED" ? (
                  <ReminderButton reservation={reservation} />
                ) : null}
                <AppButton
                  label="Cancel reservation"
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
  reasonBox: {
    borderRadius: Radius.sm,
    padding: Spacing.sm,
    marginTop: 4,
  },
  reason: { ...Typography.caption },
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
