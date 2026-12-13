import { StyleSheet, Text, View } from "react-native";
import { Colors, Radius, Spacing, Typography } from "@/constants/theme";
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
  const isMaintenance = status === "MAINTENANCE";
  const isDisabled = status === "DISABLED";
  return (
    <View
      style={[
        styles.badge,
        isMaintenance
          ? styles.maintenance
          : isDisabled
            ? styles.disabled
            : styles.active,
      ]}
    >
      <View
        style={[
          styles.dot,
          isMaintenance
            ? styles.maintenanceDot
            : isDisabled
              ? styles.disabledDot
              : styles.activeDot,
        ]}
      />
      <Text
        style={[
          styles.text,
          isMaintenance
            ? styles.maintenanceText
            : isDisabled
              ? styles.disabledText
              : styles.activeText,
        ]}
      >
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
  active: {
    backgroundColor: Colors.successSurface,
    borderColor: Colors.successBorder,
  },
  activeDot: { backgroundColor: Colors.success },
  activeText: { color: Colors.success },
  maintenance: {
    backgroundColor: Colors.warningSurface,
    borderColor: Colors.warningBorder,
  },
  maintenanceDot: { backgroundColor: Colors.warning },
  maintenanceText: { color: Colors.warning },
  disabled: {
    backgroundColor: Colors.dangerSurface,
    borderColor: Colors.dangerBorder,
  },
  disabledDot: { backgroundColor: Colors.danger },
  disabledText: { color: Colors.danger },
});
