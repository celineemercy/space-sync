import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { AppVersionFooter } from "@/components/ui/app-version-footer";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { LanguageSelector } from "@/components/ui/language-selector";
import { ThemeSelector } from "@/components/ui/theme-selector";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { authRepository } from "@/features/auth/repository";
import { DecisionPushControl } from "@/features/notifications/decision-push-control";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";

export default function ProfileScreen() {
  const router = useRouter();
  const { user, accessToken, signOut, isSigningOut, updateAccessToken } =
    useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { showToast } = useToast();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordFormError, setPasswordFormError] = useState<string | null>(
    null,
  );

  const isAdmin = user?.role === "ADMIN";
  const minPasswordLen = isAdmin ? 12 : 10;

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      authRepository.changePassword(
        { currentPassword, newPassword },
        accessToken,
      ),
    onSuccess: async (result) => {
      if (result.accessToken) {
        if (result.refreshToken !== undefined) {
          await updateAccessToken?.(result.accessToken, result.refreshToken);
        } else {
          await updateAccessToken?.(result.accessToken);
        }
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordFormError(null);
      showToast("Password updated successfully.");
    },
  });

  const handleChangePassword = () => {
    setPasswordFormError(null);
    if (!currentPassword) {
      setPasswordFormError("Enter your current password.");
      return;
    }
    if (newPassword.length < minPasswordLen) {
      setPasswordFormError(
        `New password must be at least ${minPasswordLen} characters.`,
      );
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordFormError(
        "New password must be different from your current password.",
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFormError("New passwords do not match.");
      return;
    }
    changePasswordMutation.reset();
    changePasswordMutation.mutate();
  };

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

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.name, { color: colors.text }]}>
            {t("changePasswordTitle")}
          </Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            {t("changePasswordHint", { min: minPasswordLen })}
          </Text>
          <FormField
            label={t("currentPassword")}
            value={currentPassword}
            onChangeText={(value) => {
              setPasswordFormError(null);
              setCurrentPassword(value);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          <FormField
            label={t("newPassword")}
            value={newPassword}
            onChangeText={(value) => {
              setPasswordFormError(null);
              setNewPassword(value);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={t("atLeastChars", { min: minPasswordLen })}
          />
          <FormField
            label={t("confirmNewPassword")}
            value={confirmPassword}
            onChangeText={(value) => {
              setPasswordFormError(null);
              setConfirmPassword(value);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
          {passwordFormError ? (
            <StatusMessage error={new Error(passwordFormError)} />
          ) : null}
          {changePasswordMutation.error ? (
            <StatusMessage error={changePasswordMutation.error} />
          ) : null}
          <AppButton
            label={t("updatePassword")}
            loading={changePasswordMutation.isPending}
            loadingLabel={t("updating")}
            onPress={handleChangePassword}
          />
        </View>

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
