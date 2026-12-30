import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";
import { useI18n } from "@/providers/language-provider";

export function LoadingState({ label = "Loading..." }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      accessibilityRole="progressbar"
      style={[styles.loading, { backgroundColor: colors.surface }]}
      testID="loading-state"
    >
      <ActivityIndicator color={colors.primary} size="large" />
      <Text style={[styles.loadingText, { color: colors.textMuted }]}>
        {label}
      </Text>
    </View>
  );
}

export function ErrorState({
  error,
  onRetry,
  retrying = false,
}: {
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
}) {
  const { t } = useI18n();
  return (
    <View style={styles.error} testID="error-state">
      <StatusMessage error={error} />
      <AppButton
        label={t("tryAgainAction")}
        loading={retrying}
        onPress={onRetry}
        variant="secondary"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    alignItems: "center",
    borderRadius: Radius.lg,
    gap: Spacing.md,
    padding: Spacing.xl,
  },
  loadingText: { ...Typography.body },
  error: { gap: Spacing.md },
});
