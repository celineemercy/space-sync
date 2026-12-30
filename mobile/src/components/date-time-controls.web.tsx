import { useMemo, type ChangeEvent, type CSSProperties } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Spacing, Typography } from "@/constants/theme";
import { campusTodayStart } from "@/lib/date-time";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

type Props = {
  date: Date;
  startsAt: Date;
  endsAt: Date;
  timeZone?: string;
  onDateChange: (value: Date) => void;
  onStartChange: (value: Date) => void;
  onEndChange: (value: Date) => void;
};

function dateValue(value: Date) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function timeValue(value: Date) {
  return `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
}

function withDate(current: Date, value: string) {
  if (!value) return current;
  const parts = value.split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) {
    return current;
  }
  const [year, month, day] = parts;
  const next = new Date(current);
  next.setFullYear(year, month - 1, day);
  return Number.isFinite(next.getTime()) ? next : current;
}

function withTime(current: Date, value: string, timeZone?: string) {
  if (!value) return current;
  const parts = value.split(":").map(Number);
  if (parts.length < 2 || parts.slice(0, 2).some((part) => !Number.isFinite(part))) {
    return current;
  }
  const [hours, minutes] = parts;
  const next = timeZone ? new Date(2000, 0, 15) : new Date(current);
  next.setHours(hours, minutes, 0, 0);
  return Number.isFinite(next.getTime()) ? next : current;
}

export function DateTimeControls({
  date,
  startsAt,
  endsAt,
  timeZone,
  onDateChange,
  onStartChange,
  onEndChange,
}: Props) {
  const { colors } = useTheme();
  const { t } = useI18n();
  const minDate = useMemo(() => dateValue(campusTodayStart(new Date(), timeZone)), [timeZone]);
  return (
    <View style={styles.group}>
      {timeZone ? <Text style={[styles.label, { color: colors.textSecondary }]}>{timeZone}</Text> : null}
      <WebPicker
        label={t("bookingDate")}
        type="date"
        value={dateValue(date)}
        min={minDate}
        onChange={(event) => onDateChange(withDate(date, event.target.value))}
      />
      <View style={styles.row}>
        <View style={styles.flex}>
          <WebPicker
            label={t("bookingStart")}
            type="time"
            value={timeValue(startsAt)}
            onChange={(event) =>
              onStartChange(withTime(startsAt, event.target.value, timeZone))
            }
          />
        </View>
        <View style={styles.flex}>
          <WebPicker
            label={t("bookingEnd")}
            type="time"
            value={timeValue(endsAt)}
            onChange={(event) => onEndChange(withTime(endsAt, event.target.value, timeZone))}
          />
        </View>
      </View>
    </View>
  );
}

function WebPicker({
  label,
  type,
  value,
  min,
  onChange,
}: {
  label: string;
  type: "date" | "time";
  value: string;
  min?: string;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  const { colors, resolvedScheme } = useTheme();
  const inputStyle: CSSProperties = {
    height: 48,
    minHeight: 48,
    maxHeight: 48,
    flex: "0 0 48px",
    boxSizing: "border-box",
    width: "100%",
    padding: `0 ${Spacing.md}px`,
    border: `1px solid ${colors.borderStrong}`,
    borderRadius: 12,
    background: colors.surface,
    color: colors.text,
    colorScheme: resolvedScheme,
    ...Typography.body,
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <input
        aria-label={label}
        type={type}
        value={value}
        min={min}
        onChange={onChange}
        style={inputStyle}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: Spacing.md },
  row: { flexDirection: "row", gap: Spacing.md },
  flex: { flex: 1 },
  field: { gap: Spacing.xs },
  label: { ...Typography.label },
});
