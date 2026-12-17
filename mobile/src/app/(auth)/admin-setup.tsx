import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { AdminSetupForm } from "@/features/auth/admin-setup-form";
import { authRepository } from "@/features/auth/repository";
import { useTheme } from "@/providers/theme-provider";
import type { AdminSetupStatus } from "@/types/domain";

export default function AdminSetupScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [status, setStatus] = useState<AdminSetupStatus | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    void authRepository
      .getAdminSetupStatus()
      .then((next) => {
        if (active) setStatus(next);
      })
      .catch((reason) => {
        if (active) {
          setError(
            reason instanceof Error
              ? reason
              : new Error("Unable to verify administrator setup availability."),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <Screen contentContainerStyle={styles.screen}>
      <View style={styles.hero}>
        <Text style={[styles.eyebrow, { color: colors.primary }]}>
          INITIAL SETUP
        </Text>
        <Text style={[styles.title, { color: colors.text }]}>
          Set up the first administrator.
        </Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          This one-time setup locks automatically once an administrator account
          is created.
        </Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      ) : error ? (
        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <StatusMessage error={error} />
          <AppButton
            label="Back to sign in"
            onPress={() => router.replace("/(auth)/login")}
          />
        </View>
      ) : !status?.canSetup ? (
        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.unavailableTitle, { color: colors.text }]}>
            Setup unavailable
          </Text>
          <Text style={[styles.subtitle, { color: colors.textMuted }]}>
            An administrator account already exists, or in-app setup is disabled
            on this server.
          </Text>
          <AppButton
            label="Back to sign in"
            onPress={() => router.replace("/(auth)/login")}
          />
        </View>
      ) : (
        <AdminSetupForm
          requiresToken={status.requiresToken}
          onSuccess={() => router.replace("/(app)/admin")}
          onBackToSignIn={() => router.replace("/(auth)/login")}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    maxWidth: 520,
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: Spacing.xxl,
  },
  hero: { gap: Spacing.sm, marginBottom: Spacing.xl },
  eyebrow: { ...Typography.overline },
  title: { ...Typography.display },
  subtitle: { ...Typography.body },
  center: { paddingVertical: Spacing.xxl, alignItems: "center" },
  card: {
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.lg,
  },
  unavailableTitle: { ...Typography.title },
});
