import Ionicons from "@expo/vector-icons/Ionicons";
import DateTimePicker, {
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { useMemo, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { Colors, Radius, Spacing, Typography } from "@/constants/theme";
import { campusTodayStart } from "@/lib/date-time";

type Picker = "date" | "start" | "end" | null;

function formatReadableDate(value: Date) {
  return value.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatReadableTime(value: Date) {
  return value.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DateTimeControls({
  date,
  startsAt,
  endsAt,
  onDateChange,
  onStartChange,
  onEndChange,
}: {
  date: Date;
  startsAt: Date;
  endsAt: Date;
  onDateChange: (value: Date) => void;
  onStartChange: (value: Date) => void;
  onEndChange: (value: Date) => void;
}) {
  const [picker, setPicker] = useState<Picker>(null);
  const minDate = useMemo(() => campusTodayStart(), []);

  const handleChange = (event: DateTimePickerEvent, selected?: Date) => {
    const current = picker;
    if (Platform.OS === "android" || event.type === "dismissed") {
      setPicker(null);
    }
    if (event.type === "dismissed" || !selected || !current) return;
    if (current === "date") onDateChange(selected);
    if (current === "start") onStartChange(selected);
    if (current === "end") onEndChange(selected);
  };

  return (
    <View style={styles.group}>
      <PickerButton
        icon="calendar-outline"
        label="Date"
        value={formatReadableDate(date)}
        onPress={() => setPicker("date")}
      />
      <View style={styles.row}>
        <View style={styles.flex}>
          <PickerButton
            icon="time-outline"
            label="Start time"
            value={formatReadableTime(startsAt)}
            onPress={() => setPicker("start")}
          />
        </View>
        <View style={styles.flex}>
          <PickerButton
            icon="time-outline"
            label="End time"
            value={formatReadableTime(endsAt)}
            onPress={() => setPicker("end")}
          />
        </View>
      </View>
      {picker ? (
        <View>
          <DateTimePicker
            value={
              picker === "date" ? date : picker === "start" ? startsAt : endsAt
            }
            mode={picker === "date" ? "date" : "time"}
            display="default"
            minimumDate={picker === "date" ? minDate : undefined}
            onChange={handleChange}
          />
          {Platform.OS === "ios" ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setPicker(null)}
              style={styles.doneButton}
            >
              <Text style={styles.doneLabel}>Done</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function PickerButton({
  icon,
  label,
  value,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  onPress: () => void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value}`}
        onPress={onPress}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Ionicons name={icon} size={17} color={Colors.primary} />
        <Text numberOfLines={1} style={styles.value}>
          {value}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: Spacing.md },
  row: { flexDirection: "row", gap: Spacing.md },
  flex: { flex: 1 },
  field: { gap: 6 },
  label: { ...Typography.label, color: Colors.textSecondary },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    minHeight: 46,
    paddingHorizontal: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: Radius.md,
    backgroundColor: Colors.surface,
  },
  pressed: { backgroundColor: Colors.primarySurface, borderColor: Colors.primary },
  value: { ...Typography.bodyStrong, color: Colors.text, flexShrink: 1 },
  doneButton: {
    alignSelf: "flex-end",
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  doneLabel: { ...Typography.label, color: Colors.primary },
});
