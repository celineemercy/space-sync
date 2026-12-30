import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { AppVersionFooter } from "@/components/ui/app-version-footer";
import { ChangePasswordCard } from "@/components/ui/change-password-card";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { LanguageSelector } from "@/components/ui/language-selector";
import { ThemeSelector } from "@/components/ui/theme-selector";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { DecisionPushControl } from "@/features/notifications/decision-push-control";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export default function ProfileScreen() {
  const router = useRouter();
  const { user, signOut, isSigningOut } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const isAdmin = user?.role === "ADMIN";

  const handleSignOut = async () => {
    setError(null);
    try {
      await signOut();
      setConfirmSignOut(false);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason
          : new Error("Could not sign out. Try again."),
      );
    }
  };

  return (
    <View style={[styles.page, { backgroundColor: colors.background }]}>
      <AppHeader
        title={t("profileTitle")}
        description={t("profileDescription")}
      />
      <Screen bottomInset={false} contentContainerStyle={styles.content}>
        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.profileHeader}>
            <View
              style={[
                styles.avatar,
                { backgroundColor: colors.primarySurface },
              ]}
            >
              <Ionicons
                name={isAdmin ? "shield-checkmark-outline" : "person-outline"}
                size={26}
                color={colors.primary}
              />
            </View>
            <View style={styles.flex}>
              <Text style={[styles.name, { color: colors.text }]}>
                {isAdmin ? t("adminAccount") : t("studentAccount")}
              </Text>
              <Text
                selectable
                style={[styles.email, { color: colors.textSecondary }]}
              >
                {user?.email ?? "—"}
              </Text>
            </View>
          </View>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />
          <View style={styles.metaRow}>
            <Text style={[styles.label, { color: colors.textMuted }]}>
              {t("roleLabel")}
            </Text>
            <View
              style={[
                styles.rolePill,
                { backgroundColor: colors.primarySurface },
              ]}
            >
              <Text style={[styles.roleText, { color: colors.primary }]}>
                {isAdmin ? t("adminRole") : t("studentRole")}
              </Text>
            </View>
          </View>
        </View>

        <ThemeSelector />

        <LanguageSelector />

        <DecisionPushControl />

        {!isAdmin ? (
          <AppButton
            label={t("myReports")}
            variant="secondary"
            onPress={() => router.push("/(app)/facility-issues")}
          />
        ) : null}

        <ChangePasswordCard />

        {error ? <StatusMessage error={error} /> : null}
        <AppButton
          label={t("signOut")}
          variant="danger"
          onPress={() => setConfirmSignOut(true)}
        />
        <AppVersionFooter />
      </Screen>
      <ConfirmationDialog
        visible={confirmSignOut}
        title={t("signOutTitle")}
        description={t("signOutDescription")}
        confirmLabel={t("signOut")}
        cancelLabel={t("staySignedIn")}
        tone="danger"
        loading={isSigningOut}
        error={error}
        onClose={() => setConfirmSignOut(false)}
        onConfirm={() => void handleSignOut()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  content: { paddingTop: Spacing.md },
  card: {
    padding: Spacing.lg,
    gap: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  profileHeader: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  flex: { flex: 1, gap: 2 },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  name: { ...Typography.title },
  email: { ...Typography.body },
  hint: { ...Typography.caption },
  divider: { height: 1 },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: { ...Typography.label },
  rolePill: {
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  roleText: { ...Typography.caption },
});
