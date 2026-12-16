import { StyleSheet, Text, View } from "react-native";
import { Radius, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";
import type { RoomStatus } from "@/types/domain";

export function roomStatusLabel(status?: RoomStatus): string {
  if (status === "MAINTENANCE") return "Under renovation";
  if (status === "DISABLED") return "Disabled";
  return "Available";
}

export function RoomStatusBadge({
  status = "ACTIVE",
  label,
}: {
  status?: RoomStatus;
  label?: string;
}) {
  const { colors } = useTheme();
  const isMaintenance = status === "MAINTENANCE";
  const isDisabled = status === "DISABLED";
  const palette = isMaintenance
    ? {
        bg: colors.warningSurface,
        border: colors.warningBorder,
        fg: colors.warning,
      }
    : isDisabled
      ? {
          bg: colors.dangerSurface,
          border: colors.dangerBorder,
          fg: colors.danger,
        }
      : {
          bg: colors.successSurface,
          border: colors.successBorder,
          fg: colors.success,
        };

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      <View style={[styles.dot, { backgroundColor: palette.fg }]} />
      <Text style={[styles.text, { color: palette.fg }]}>
        {label ?? roomStatusLabel(status)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  text: { ...Typography.caption },
});
