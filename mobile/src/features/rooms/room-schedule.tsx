import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { OfflineBanner } from "@/components/ui/status-message";
import { Colors, Radius, Spacing, Typography } from "@/constants/theme";
import { toCampusLabel } from "@/lib/date-time";
import { useRoomSchedule } from "./schedule-queries";

export function RoomScheduleSection({ roomId }: { roomId: string }) {
  const query = useRoomSchedule(roomId);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const days = query.data ?? [];
  const selected = days.find(({ schedule }) => schedule.date === selectedDate) ?? days[0];
  const items = selected?.schedule.items.filter((item) => Date.parse(item.endsAt) > now) ?? [];
  const label = (date: string) => {
    const value = new Date(`${date}T12:00:00Z`);
    return `${value.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${value.getUTCDate()}`;
  };

  return <View style={styles.section}>
    <Text style={styles.eyebrow}>PLAN AHEAD</Text>
    <Text style={styles.title}>Availability calendar</Text>
    <Text style={styles.caption}>Classes and confirmed bookings for the next seven days · Asia/Jakarta</Text>
    {query.isLoading ? <LoadingState label="Loading room schedule..." /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} /> : days.length ? <>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days}>
        {days.map(({ schedule }) => {
          const active = schedule.date === selected?.schedule.date;
          const count = schedule.items.filter((item) => Date.parse(item.endsAt) > now).length;
          return <Pressable key={schedule.date} accessibilityRole="button" accessibilityLabel={`${label(schedule.date)}, ${count} scheduled events`} accessibilityState={{ selected: active }} onPress={() => setSelectedDate(schedule.date)} style={[styles.dayButton, active && styles.activeDay]}>
            <Text style={[styles.dayText, active && styles.activeText]}>{label(schedule.date)}</Text>
            <Text style={[styles.dayCount, active && styles.activeText]}>{count ? `${count} busy` : "No events"}</Text>
          </Pressable>;
        })}
      </ScrollView>
      <View style={styles.details}>
        <Text style={styles.date}>{selected.schedule.date}</Text>
        {selected.stale ? <OfflineBanner updatedAt={selected.updatedAt} /> : null}
        {items.length ? items.map((item) => <Text key={`${item.kind}:${item.id}`} style={styles.caption}>{item.kind === "class" ? "Class schedule" : "Confirmed reservation"} · {toCampusLabel(item.startsAt)} – {toCampusLabel(item.endsAt)}</Text>) : <Text style={styles.caption}>No classes or confirmed bookings listed for this day.</Text>}
      </View>
    </> : null}
    <Text style={styles.note}>Schedules refresh every five minutes. Check availability before sending a request.</Text>
  </View>;
}
const styles = StyleSheet.create({
  section: { gap: Spacing.md, marginVertical: Spacing.md },
  eyebrow: { ...Typography.overline, color: Colors.accent },
  title: { ...Typography.title, color: Colors.text },
  caption: { ...Typography.body, color: Colors.textMuted },
  days: { gap: Spacing.sm, paddingVertical: Spacing.xs },
  dayButton: { minWidth: 84, minHeight: 70, justifyContent: "center", alignItems: "center", gap: Spacing.xs, padding: Spacing.sm, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  activeDay: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  dayText: { ...Typography.label, color: Colors.text },
  dayCount: { ...Typography.caption, color: Colors.textMuted },
  activeText: { color: "#FFFFFF" },
  details: { gap: Spacing.sm, padding: Spacing.lg, backgroundColor: Colors.surface, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border },
  date: { ...Typography.bodyStrong, color: Colors.text },
  note: { ...Typography.caption, color: Colors.textMuted },
});
