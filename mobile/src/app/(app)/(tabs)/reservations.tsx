import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { Alert, AppState, Platform, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { Screen } from "@/components/ui/screen";
import { OfflineBanner, StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { ReminderButton } from "@/features/reminders/reminder-button";
import {
  useCancelReservation,
  useReservations,
} from "@/features/reservations/queries";
import { toCampusLabel } from "@/lib/date-time";
import { logRuntime } from "@/lib/runtime-log";
import type { Reservation } from "@/types/domain";

function statusLabel(reservation: Reservation, now: number) {
  if (reservation.status === "PENDING") return "Awaiting approval";
  if (reservation.status === "CONFIRMED") {
    return new Date(reservation.endsAt).getTime() <= now
      ? "Completed"
      : "Approved";
  }
  if (reservation.status === "NO_SHOW") return "No-show";
  if (reservation.status === "EXPIRED") return "Expired";
  if (reservation.status === "REJECTED") return "Rejected";
  return "Cancelled";
}

function statusPillStyle(reservation: Reservation, now: number) {
  if (reservation.status === "CONFIRMED") {
    const completed = new Date(reservation.endsAt).getTime() <= now;
    if (completed) {
      return { bg: Colors.neutralSurface, border: Colors.border, text: Colors.neutral };
    }
    return { bg: Colors.successSurface, border: Colors.successBorder, text: Colors.success };
  }
  if (reservation.status === "PENDING") {
    return { bg: Colors.warningSurface, border: Colors.warningBorder, text: Colors.warning };
  }
  if (reservation.status === "REJECTED") {
    return { bg: Colors.dangerSurface, border: Colors.dangerBorder, text: Colors.danger };
  }
  return { bg: Colors.neutralSurface, border: Colors.border, text: Colors.neutral };
}

export default function ReservationsScreen() {
  const router = useRouter();
  const reservationsQuery = useReservations();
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
        item.status === "CONFIRMED" && new Date(item.endsAt).getTime() > now,
    )
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const rejected = reservations
    .filter((item) => item.status === "REJECTED")
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const completed = reservations
    .filter(
      (item) =>
        ["CANCELLED", "EXPIRED", "NO_SHOW"].includes(item.status) ||
        (item.status === "CONFIRMED" && new Date(item.endsAt).getTime() <= now),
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
    } catch {
      logRuntime("warn", "cancellation_failed");
    }
  };

  return (
    <View style={styles.page}>
      <AppHeader
        title="Bookings"
        description={
          pending.length
            ? `${pending.length} of 3 pending requests in review`
            : "Track upcoming bookings and past activity"
        }
      />
      <Screen bottomInset={false} contentContainerStyle={styles.content}>
        {reservationsQuery.data?.stale ? (
          <OfflineBanner updatedAt={reservationsQuery.data.updatedAt} />
        ) : null}
        {reservationsQuery.error && reservationsQuery.data ? <ErrorState error={reservationsQuery.error}
          retrying={reservationsQuery.isFetching} onRetry={() => void reservationsQuery.refetch()} /> : null}
        {reservationsQuery.historyError ? <ErrorState error={reservationsQuery.historyError}
          retrying={reservationsQuery.isFetching} onRetry={() => void reservationsQuery.refetch()} /> : null}
        {cancellation.error ? (
          <StatusMessage error={cancellation.error} />
        ) : null}

        {reservationsQuery.isLoading ? (
          <LoadingState label="Loading your reservations..." />
        ) : reservationsQuery.error && !reservationsQuery.data ? (
          <ErrorState
            error={reservationsQuery.error}
            retrying={reservationsQuery.isFetching}
            onRetry={() => void reservationsQuery.refetch()}
          />
        ) : reservations.length === 0 && reservationsQuery.historyLoading ? (
          <LoadingState label="Loading booking history..." />
        ) : reservations.length === 0 && (reservationsQuery.error || reservationsQuery.historyError) ? null : reservations.length === 0 ? (
          <View style={[styles.emptyState, Shadows.card]}>
            <Text style={styles.emptyTitle}>No reservations yet</Text>
            <Text style={styles.empty}>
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
        {reservationsQuery.hasMore ? <AppButton label="Load more history" variant="secondary"
          loading={reservationsQuery.loadingMore} onPress={() => void reservationsQuery.loadMore()} /> : null}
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
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {!reservations.length ? <Text style={styles.empty}>{empty}</Text> : null}
      {reservations.map((reservation) => {
        const pill = statusPillStyle(reservation, now);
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
          <View key={reservation.id} style={[styles.card, Shadows.card]}>
            <View
              accessible
              accessibilityLabel={`Room ${reservation.room.code}, ${reservation.room.name}, ${toCampusLabel(reservation.startsAt)} to ${toCampusLabel(reservation.endsAt)}, ${statusLabel(reservation, now)}`}
            >
              <View style={styles.row}>
                <View style={styles.flex}>
                  <Text importantForAccessibility="no" style={styles.code}>
                    {reservation.room.code}
                  </Text>
                  <Text importantForAccessibility="no" style={styles.title}>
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
                    {statusLabel(reservation, now)}
                  </Text>
                </View>
              </View>
              {onCancel ? (
                <Text importantForAccessibility="no" style={styles.location}>
                  {reservation.room.location}
                </Text>
              ) : null}
              <Text importantForAccessibility="no" style={styles.time}>
                {toCampusLabel(reservation.startsAt)}
              </Text>
              {onCancel ? (
                <Text importantForAccessibility="no" style={styles.timeEnd}>
                  Until {toCampusLabel(reservation.endsAt)}
                </Text>
              ) : null}
            </View>
            {reservation.status === "REJECTED" ? (
              <View style={styles.reasonBox}>
                <Text
                  accessibilityLabel={`Rejection reason: ${reservation.rejectionReason?.trim() || "No reason provided"}`}
                  style={styles.reason}
                >
                  Reason: {reservation.rejectionReason?.trim() || "No reason provided"}
                </Text>
              </View>
            ) : null}
            <AppButton label="View booking" variant="secondary" size="sm"
              onPress={() => router.push({ pathname: "/(app)/reservation/[id]", params: { id: reservation.id } })} />
            {needsUpcomingCheckIn ? (
              <>
                <Text style={styles.timeEnd}>Check in within 15 minutes of the start time to keep your booking.</Text>
                {canCheckInNow ? (
                  <AppButton label="Check in" size="sm" onPress={() => router.push({
                    pathname: "/(app)/reservation/[id]", params: { id: reservation.id },
                  })} />
                ) : null}
              </>
            ) : null}
            {onCancel ? (
              <View style={styles.cardActions}>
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
  page: { flex: 1, backgroundColor: Colors.background },
  content: { paddingTop: Spacing.md },
  section: { gap: Spacing.md },
  sectionTitle: { ...Typography.title, color: Colors.text },
  emptyState: {
    gap: Spacing.md,
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  emptyTitle: { ...Typography.title, color: Colors.text, textAlign: "center" },
  empty: {
    color: Colors.textMuted,
    textAlign: "center",
    ...Typography.body,
  },
  card: {
    backgroundColor: Colors.surface,
    padding: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.xs,
  },
  row: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.md },
  flex: { flex: 1 },
  code: { color: Colors.primary, ...Typography.overline },
  title: { ...Typography.title, color: Colors.text },
  location: { ...Typography.body, color: Colors.textMuted },
  time: { ...Typography.bodyStrong, color: Colors.text, marginTop: 4 },
  timeEnd: { ...Typography.body, color: Colors.textSecondary },
  reasonBox: {
    backgroundColor: Colors.dangerSurface,
    borderRadius: Radius.sm,
    padding: Spacing.sm,
    marginTop: 4,
  },
  reason: { ...Typography.caption, color: Colors.danger },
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
    borderTopColor: Colors.border,
  },
});
