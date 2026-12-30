import Ionicons from "@expo/vector-icons/Ionicons";
import { StyleSheet, Text, View } from "react-native";
import { ApiClientError } from "@/lib/api";
import { Radius, Spacing, Typography } from "@/constants/theme";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export function StatusMessage({ error }: { error: unknown }) {
  const { colors } = useTheme();
  const message =
    error instanceof ApiClientError
      ? error.message
      : error instanceof Error
        ? error.message
        : "Something went wrong. Please try again.";
  return (
    <View
      accessibilityRole="alert"
      style={[
        styles.container,
        {
          backgroundColor: colors.dangerSurface,
          borderColor: colors.dangerBorder,
        },
      ]}
    >
      <Ionicons
        name="alert-circle-outline"
        size={18}
        color={colors.danger}
        style={styles.icon}
      />
      <Text style={[styles.text, { color: colors.danger }]}>{message}</Text>
    </View>
  );
}

export function OfflineBanner({ updatedAt }: { updatedAt?: string | null }) {
  const { colors } = useTheme();
  const { t, language } = useI18n();
  return (
    <View
      style={[
        styles.offline,
        {
          backgroundColor: colors.warningSurface,
          borderColor: colors.warningBorder,
        },
      ]}
    >
      <Ionicons
        name="cloud-offline-outline"
        size={17}
        color={colors.warning}
        style={styles.icon}
      />
      <Text style={[styles.offlineText, { color: colors.warning }]}>
        {t("offlineData")}
        {updatedAt
          ? t("cacheUpdatedAt", { time: new Date(updatedAt).toLocaleString(language) })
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
    borderWidth: 1,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  icon: { marginTop: 2 },
  text: { flex: 1, ...Typography.body },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    borderWidth: 1,
    padding: Spacing.md,
    borderRadius: Radius.md,
  },
  offlineText: { flex: 1, ...Typography.label },
});
