import Ionicons from "@expo/vector-icons/Ionicons";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { ErrorState, LoadingState } from "@/components/ui/async-state";
import { OfflineBanner } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { bookingError } from "@/features/reservations/booking-error";
import { toCampusLabel } from "@/lib/date-time";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useRoomSchedule } from "./schedule-queries";

export function RoomScheduleSection({
  roomId,
  campusTimeZone,
  focusedDate,
  focusedTimeRange,
  onJoinWaitlist,
  joiningWaitlist,
}: {
  roomId: string;
  campusTimeZone?: string;
  /** Campus calendar date when opened from a specific availability search. */
  focusedDate?: string;
  focusedTimeRange?: string;
  onJoinWaitlist?: (startsAt: string, endsAt: string) => void;
  joiningWaitlist?: boolean;
}) {
  const { colors } = useTheme();
  const { t, language } = useI18n();
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now);
  const query = useRoomSchedule(roomId, focusedDate, campusTimeZone, now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    (timer as unknown as { unref?: () => void }).unref?.();
    return () => clearInterval(timer);
  }, []);

  const isFocusedMode = Boolean(focusedDate);
  const days = query.data ?? [];
  const activeDate = isFocusedMode ? focusedDate : selectedDate;
  const selected =
    days.find(({ schedule }) => schedule.date === activeDate) ?? days[0];
  const timeZone = selected?.schedule.timeZone;
  const items =
    selected?.schedule.items.filter((item) => Date.parse(item.endsAt) > now) ??
    [];

  const weekdayShort = (date: string) => {
    const value = new Date(`${date}T12:00:00Z`);
    return value.toLocaleDateString(language, {
      weekday: "short",
      timeZone: "UTC",
    });
  };

  const dayNumber = (date: string) => {
    const value = new Date(`${date}T12:00:00Z`);
    return value.getUTCDate();
  };

  const shortDay = (date: string) => `${weekdayShort(date)} ${dayNumber(date)}`;

  const fullDay = (date: string) => {
    const value = new Date(`${date}T12:00:00Z`);
    return value.toLocaleDateString(language, {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  };

  const renderDetailsCard = () => {
    if (!selected) return null;
    return (
      <View
        style={[
          styles.details,
          { backgroundColor: colors.surfaceMuted },
          isFocusedMode && {
            backgroundColor: colors.primarySurface,
            borderWidth: 1,
            borderColor: colors.primaryBorder,
          },
        ]}
      >
        <View style={styles.detailsHeader}>
          <View style={styles.detailsTitleWrap}>
            <Text style={[styles.date, { color: colors.text }]}>
              {fullDay(selected.schedule.date)}
            </Text>
            {isFocusedMode && focusedTimeRange ? (
              <Text style={[styles.focusedRange, { color: colors.primary }]}>
                {t("requestedWindow", { range: focusedTimeRange })}
              </Text>
            ) : null}
          </View>
          {isFocusedMode ? (
            <View
              style={[
                styles.searchedPill,
                {
                  backgroundColor: colors.surface,
                  borderColor: colors.primaryBorder,
                },
              ]}
            >
              <Ionicons
                name="calendar-outline"
                size={12}
                color={colors.primary}
              />
              <Text style={[styles.searchedPillText, { color: colors.primary }]}>
                {t("selectedBadge")}
              </Text>
            </View>
          ) : null}
        </View>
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
                  ? t("roomScheduleClass")
                  : item.kind === "pending"
                    ? t("roomSchedulePending")
                    : item.kind === "block"
                      ? t("roomScheduleUnavailable")
                      : item.kind === "offer"
                        ? t("roomScheduleWaitlist")
                        : t("roomScheduleReservation")}{" "}
                · {toCampusLabel(item.startsAt, timeZone, language)} –{" "}
                {toCampusLabel(item.endsAt, timeZone, language)}
              </Text>
              {onJoinWaitlist &&
              !selected.stale &&
              Date.parse(item.startsAt) > now &&
              ["reservation", "pending", "offer"].includes(item.kind) ? (
                <AppButton
                  label={t("joinBookingWaitlist")}
                  variant="secondary"
                  size="sm"
                  loading={joiningWaitlist}
                  onPress={() => onJoinWaitlist(item.startsAt, item.endsAt)}
                />
              ) : null}
            </View>
          ))
        ) : (
          <Text style={[styles.caption, { color: colors.textSecondary }]}>
            {t("noScheduleForDay")}
          </Text>
        )}
      </View>
    );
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
          {isFocusedMode ? t("roomAvailability") : t("availabilityCalendar")}
        </Text>
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {isFocusedMode
            ? t("searchedDateSubtitle")
            : t("nextSevenDaysSubtitle")}
          {timeZone ? ` · ${timeZone}` : ""}
        </Text>
      </View>

      {query.isLoading ? (
        <LoadingState label={t("roomScheduleLoading")} />
      ) : query.error ? (
        <ErrorState
          error={bookingError(query.error, t)}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : days.length ? (
        isFocusedMode ? (
          <>
            {renderDetailsCard()}
            <View style={styles.overviewWrap}>
              <Text style={[styles.overviewLabel, { color: colors.textMuted }]}>
                {t("sevenDayOverview")}
              </Text>
              <View
                accessible
                accessibilityLabel={t("roomScheduleOverview", { days: days
                  .map(({ schedule }) => {
                    const count = schedule.items.filter(
                      (item) => Date.parse(item.endsAt) > now,
                    ).length;
                    return t(count ? "roomScheduleBusyDay" : "roomScheduleOpenDay", { day: shortDay(schedule.date) });
                  })
                  .join(", ") })}
                style={[
                  styles.miniCalendar,
                  {
                    backgroundColor: colors.surfaceMuted,
                    borderColor: colors.border,
                  },
                ]}
              >
                {days.map(({ schedule }) => {
                  const isTarget = schedule.date === selected?.schedule.date;
                  const count = schedule.items.filter(
                    (item) => Date.parse(item.endsAt) > now,
                  ).length;
                  return (
                    <View
                      key={schedule.date}
                      style={[
                        styles.miniCell,
                        isTarget && {
                          backgroundColor: colors.primary,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.miniWeekday,
                          {
                            color: isTarget
                              ? "rgba(255,255,255,0.8)"
                              : colors.textMuted,
                          },
                        ]}
                      >
                        {weekdayShort(schedule.date).slice(0, 2)}
                      </Text>
                      <Text
                        style={[
                          styles.miniDayNum,
                          { color: isTarget ? "#FFFFFF" : colors.text },
                        ]}
                      >
                        {dayNumber(schedule.date)}
                      </Text>
                      <View
                        style={[
                          styles.miniDot,
                          {
                            backgroundColor: isTarget
                              ? "#FFFFFF"
                              : count
                                ? colors.warning
                                : colors.success,
                          },
                        ]}
                      />
                    </View>
                  );
                })}
              </View>
              <View style={styles.legendRow}>
                <View style={styles.legendItem}>
                  <View
                    style={[
                      styles.legendDot,
                      { backgroundColor: colors.success },
                    ]}
                  />
                  <Text style={[styles.legendText, { color: colors.textMuted }]}>
                    {t("legendOpen")}
                  </Text>
                </View>
                <View style={styles.legendItem}>
                  <View
                    style={[
                      styles.legendDot,
                      { backgroundColor: colors.warning },
                    ]}
                  />
                  <Text style={[styles.legendText, { color: colors.textMuted }]}>
                    {t("legendBusy")}
                  </Text>
                </View>
                <View style={styles.legendItem}>
                  <View
                    style={[
                      styles.legendDot,
                      { backgroundColor: colors.primary },
                    ]}
                  />
                  <Text style={[styles.legendText, { color: colors.textMuted }]}>
                    {t("legendSearched")}
                  </Text>
                </View>
              </View>
            </View>
          </>
        ) : (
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
                    accessibilityLabel={t("roomScheduleEventCount", { day: shortDay(schedule.date), count })}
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
                        {
                          color: active
                            ? "rgba(255,255,255,0.85)"
                            : colors.textMuted,
                        },
                      ]}
                    >
                      {count ? `${count} busy` : "Open"}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {renderDetailsCard()}
          </>
        )
      ) : null}

      <Text style={[styles.note, { color: colors.textMuted }]}>
        {isFocusedMode
          ? t("readOnlyPreviewNote")
          : t("refreshScheduleNote")}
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
  detailsHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  detailsTitleWrap: { flex: 1, gap: 2 },
  date: { ...Typography.bodyStrong },
  focusedRange: { ...Typography.caption },
  searchedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 3,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  searchedPillText: { ...Typography.overline, fontSize: 10 },
  overviewWrap: { gap: Spacing.xs },
  overviewLabel: { ...Typography.caption },
  miniCalendar: {
    flexDirection: "row",
    padding: 6,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 4,
  },
  miniCell: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 8,
    borderRadius: Radius.sm,
    gap: 4,
  },
  miniWeekday: { ...Typography.caption, fontSize: 11, lineHeight: 14 },
  miniDayNum: { ...Typography.bodyStrong, fontSize: 14, lineHeight: 18 },
  miniDot: { width: 6, height: 6, borderRadius: 3 },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.md,
    paddingTop: 2,
  },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendDot: { width: 7, height: 7, borderRadius: 3.5 },
  legendText: { ...Typography.caption, fontSize: 11 },
  eventRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  eventText: { flex: 1, ...Typography.caption },
  note: { ...Typography.caption },
});
