import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { OfflineBanner } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { toCampusLabel } from "@/lib/date-time";
import { useRoomSchedule } from "./schedule-queries";

export function RoomScheduleSection({ roomId }: { roomId: string }) {
  const query = useRoomSchedule(roomId);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    (timer as unknown as { unref?: () => void }).unref?.();
    return () => clearInterval(timer);
  }, []);

  const days = query.data ?? [];
  const selected =
    days.find(({ schedule }) => schedule.date === selectedDate) ?? days[0];
  const items =
    selected?.schedule.items.filter((item) => Date.parse(item.endsAt) > now) ??
    [];

  const shortDay = (date: string) => {
    const value = new Date(`${date}T12:00:00Z`);
    return `${value.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${value.getUTCDate()}`;
  };

  const fullDay = (date: string) => {
    const value = new Date(`${date}T12:00:00Z`);
    return value.toLocaleDateString("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  };

  return (
    <View style={[styles.section, Shadows.card]}>
      <View style={styles.header}>
        <Text style={styles.title}>Availability calendar</Text>
        <Text style={styles.caption}>
          Classes, confirmed bookings, and pending holds for the next seven days · Asia/Jakarta
        </Text>
      </View>

      {query.isLoading ? (
        <LoadingState label="Loading room schedule..." />
      ) : query.error ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : days.length ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.days}
          >
            {days.map(({ schedule }) => {
              const active = schedule.date === selected?.schedule.date;
              const count = schedule.items.filter(
                (item) => Date.parse(item.endsAt) > now,
              ).length;
              return (
                <Pressable
                  key={schedule.date}
                  accessibilityRole="button"
                  accessibilityLabel={`${shortDay(schedule.date)}, ${count} scheduled events`}
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedDate(schedule.date)}
                  style={[styles.dayButton, active && styles.activeDay]}
                >
                  <Text style={[styles.dayText, active && styles.activeText]}>
                    {shortDay(schedule.date)}
                  </Text>
                  <Text style={[styles.dayCount, active && styles.activeSubtext]}>
                    {count ? `${count} busy` : "Open"}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.details}>
            <Text style={styles.date}>{fullDay(selected.schedule.date)}</Text>
            {selected.stale ? (
              <OfflineBanner updatedAt={selected.updatedAt} />
            ) : null}
            {items.length ? (
              items.map((item) => (
                <View key={`${item.kind}:${item.id}`} style={styles.eventRow}>
                  <View
                    style={[
                      styles.dot,
                      item.kind === "class"
                        ? styles.classDot
                        : item.kind === "pending"
                          ? styles.pendingDot
                          : styles.bookingDot,
                    ]}
                  />
                  <Text style={styles.eventText}>
                    {item.kind === "class"
                      ? "Class schedule"
                      : item.kind === "pending"
                        ? "Pending request"
                        : "Confirmed reservation"}{" "}
                    · {toCampusLabel(item.startsAt)} – {toCampusLabel(item.endsAt)}
                  </Text>
                </View>
              ))
            ) : (
              <Text style={styles.caption}>
                No classes or confirmed bookings listed for this day.
              </Text>
            )}
          </View>
        </>
      ) : null}

      <Text style={styles.note}>
        Refreshes every 5 minutes. Verify availability before submitting a request.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  header: { gap: 2 },
  title: { ...Typography.title, color: Colors.text },
  caption: { ...Typography.caption, color: Colors.textMuted },
  days: { gap: Spacing.sm, paddingVertical: 2 },
  dayButton: {
    minWidth: 78,
    minHeight: 62,
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.surface,
  },
  activeDay: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  dayText: { ...Typography.label, color: Colors.text },
  dayCount: { ...Typography.caption, color: Colors.textMuted },
  activeText: { color: "#FFFFFF" },
  activeSubtext: { color: "#DBEAFE" },
  details: {
    gap: Spacing.sm,
    padding: Spacing.md,
    backgroundColor: Colors.surfaceMuted,
    borderRadius: Radius.md,
  },
  date: { ...Typography.bodyStrong, color: Colors.text },
  eventRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  classDot: { backgroundColor: Colors.accent },
  bookingDot: { backgroundColor: Colors.primary },
  pendingDot: { backgroundColor: Colors.warning },
  eventText: { flex: 1, ...Typography.caption, color: Colors.textSecondary },
  note: { ...Typography.caption, color: Colors.textMuted },
});
