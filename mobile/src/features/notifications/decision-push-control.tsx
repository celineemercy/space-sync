import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export function DecisionPushControl() {
  const { decisionPushEnabled, enableDecisionPush, disableDecisionPush } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  if (Platform.OS === "web") return null;

  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (decisionPushEnabled) await disableDecisionPush();
      else await enableDecisionPush();
    } catch (reason) {
      setError(reason instanceof Error ? reason : new Error("Unable to update notification settings."));
    } finally { setBusy(false); }
  };

  return (
    <View style={[styles.container, Shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.label, { color: colors.text }]}>{t("decisionPushTitle")}</Text>
      <Text style={[styles.hint, { color: colors.textMuted }]}>{t("decisionPushHint")}</Text>
      {error ? <StatusMessage error={error} /> : null}
      <AppButton label={decisionPushEnabled ? t("disableDecisionAlerts") : t("enableDecisionAlerts")} variant="secondary" loading={busy} onPress={() => void toggle()} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.sm, padding: Spacing.lg, borderRadius: Radius.lg, borderWidth: 1 },
  label: { ...Typography.bodyStrong },
  hint: { ...Typography.caption },
});
