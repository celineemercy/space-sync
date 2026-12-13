import Ionicons from "@expo/vector-icons/Ionicons";
import { StyleSheet, Text, View } from "react-native";
import { ApiClientError } from "@/lib/api";
import { Colors, Radius, Spacing, Typography } from "@/constants/theme";

export function StatusMessage({ error }: { error: unknown }) {
  const message =
    error instanceof ApiClientError
      ? error.message
      : error instanceof Error
        ? error.message
        : "Something went wrong. Please try again.";
  return (
    <View accessibilityRole="alert" style={styles.container}>
      <Ionicons name="alert-circle-outline" size={18} color={Colors.danger} style={styles.icon} />
      <Text style={styles.text}>{message}</Text>
    </View>
  );
}

export function OfflineBanner({ updatedAt }: { updatedAt?: string | null }) {
  return (
    <View style={styles.offline}>
      <Ionicons name="cloud-offline-outline" size={17} color={Colors.warning} style={styles.icon} />
      <Text style={styles.offlineText}>
        Offline data
        {updatedAt
          ? ` · updated ${new Date(updatedAt).toLocaleString()}`
          : ""}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: Spacing.sm,
    backgroundColor: Colors.dangerSurface,
    borderWidth: 1,
    borderColor: Colors.dangerBorder,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  icon: { marginTop: 2 },
  text: { flex: 1, ...Typography.body, color: Colors.danger },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    backgroundColor: Colors.warningSurface,
    borderWidth: 1,
    borderColor: Colors.warningBorder,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  offlineText: { flex: 1, ...Typography.label, color: Colors.warning },
});
