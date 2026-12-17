import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { OfflineBanner } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { toCampusLabel } from "@/lib/date-time";
import { useTheme } from "@/providers/theme-provider";
import { useRoomSchedule } from "./schedule-queries";

export function RoomScheduleSection({ roomId, onJoinWaitlist, joiningWaitlist }: {
  roomId: string;
  onJoinWaitlist?: (startsAt: string, endsAt: string) => void;
  joiningWaitlist?: boolean;
}) {
  const { colors } = useTheme();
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
  const timeZone = selected?.schedule.timeZone;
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
    <View
      style={[
        styles.section,
        Shadows.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>
          Availability calendar
        </Text>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          Classes, confirmed bookings, and pending holds for the next seven days
          · Asia/Jakarta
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
                  style={[
                    styles.dayButton,
                    {
                      borderColor: active
                        ? colors.primary
                        : colors.borderStrong,
                      backgroundColor: active
                        ? colors.primary
                        : colors.surface,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      { color: active ? "#FFFFFF" : colors.text },
                    ]}
                  >
                    {shortDay(schedule.date)}
                  </Text>
                  <Text
                    style={[
                      styles.dayCount,
                      { color: active ? "#DBEAFE" : colors.textMuted },
                    ]}
                  >
                    {count ? `${count} busy` : "Open"}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View
            style={[styles.details, { backgroundColor: colors.surfaceMuted }]}
          >
            <Text style={[styles.date, { color: colors.text }]}>
              {fullDay(selected.schedule.date)}
            </Text>
            {selected.stale ? (
              <OfflineBanner updatedAt={selected.updatedAt} />
            ) : null}
            {items.length ? (
              items.map((item) => (
                <View key={`${item.kind}:${item.id}`} style={styles.eventRow}>
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor:
                          item.kind === "class"
                            ? colors.accent
                            : item.kind === "pending"
                              ? colors.warning
                              : colors.primary,
                      },
                    ]}
                  />
                  <Text
                    style={[styles.eventText, { color: colors.textSecondary }]}
                  >
                    {item.kind === "class"
                      ? "Class schedule"
                      : item.kind === "pending"
                        ? "Pending request"
                        : item.kind === "block" ? "Room unavailable"
                          : item.kind === "offer" ? "Waitlist hold"
                          : "Confirmed reservation"}{" "}
                    · {toCampusLabel(item.startsAt, timeZone)} –{" "}
                    {toCampusLabel(item.endsAt, timeZone)}
                  </Text>
                  {onJoinWaitlist && !selected.stale && Date.parse(item.startsAt) > now &&
                    ["reservation", "pending", "offer"].includes(item.kind) ? (
                      <AppButton label="Join waitlist" variant="secondary" size="sm"
                        loading={joiningWaitlist} onPress={() => onJoinWaitlist(item.startsAt, item.endsAt)} />
                    ) : null}
                </View>
              ))
            ) : (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                No classes or confirmed bookings listed for this day.
              </Text>
            )}
          </View>
        </>
      ) : null}

      <Text style={[styles.note, { color: colors.textMuted }]}>
        Refreshes every 5 minutes. Verify availability before submitting a
        request.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  header: { gap: 2 },
  title: { ...Typography.title },
  caption: { ...Typography.caption },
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
  },
  dayText: { ...Typography.label },
  dayCount: { ...Typography.caption },
  details: {
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  date: { ...Typography.bodyStrong },
  eventRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  eventText: { flex: 1, ...Typography.caption },
  note: { ...Typography.caption },
});
