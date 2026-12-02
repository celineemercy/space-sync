import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";

export function DecisionPushControl() {
  const { decisionPushEnabled, enableDecisionPush, disableDecisionPush } = useAuth();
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
    <View style={styles.container}>
      <Text style={styles.label}>Reservation decision notifications</Text>
      <Text style={styles.hint}>Optional alerts when an admin approves or rejects your request.</Text>
      {error ? <StatusMessage error={error} /> : null}
      <AppButton label={decisionPushEnabled ? "Turn off decision alerts" : "Enable decision alerts"} variant="secondary" loading={busy} onPress={() => void toggle()} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: Spacing.sm, padding: Spacing.lg, backgroundColor: Colors.surface, borderRadius: 12 },
  label: { ...Typography.bodyStrong, color: Colors.text },
  hint: { ...Typography.caption, color: Colors.textMuted },
});
