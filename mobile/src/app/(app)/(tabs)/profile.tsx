import Ionicons from "@expo/vector-icons/Ionicons";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { AppHeader } from "@/components/ui/app-header";
import { ConfirmationDialog } from "@/components/ui/confirmation-dialog";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { ThemeSelector } from "@/components/ui/theme-selector";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { authRepository } from "@/features/auth/repository";
import { DecisionPushControl } from "@/features/notifications/decision-push-control";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";

export default function ProfileScreen() {
  const { user, accessToken, signOut, isSigningOut, updateAccessToken } =
    useAuth();
  const { colors } = useTheme();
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
  const minPasswordLen = isAdmin ? 12 : 8;

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      authRepository.changePassword(
        { currentPassword, newPassword },
        accessToken,
      ),
    onSuccess: async (result) => {
      if (result.accessToken) {
        await updateAccessToken?.(result.accessToken);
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
        title="Profile"
        description="Account details, appearance, and notifications"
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
                {isAdmin ? "Administrator account" : "Student account"}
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
              Role
            </Text>
            <View
              style={[
                styles.rolePill,
                { backgroundColor: colors.primarySurface },
              ]}
            >
              <Text style={[styles.roleText, { color: colors.primary }]}>
                {isAdmin ? "Administrator" : "Student"}
              </Text>
            </View>
          </View>
        </View>

        <ThemeSelector />

        <DecisionPushControl />

        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.name, { color: colors.text }]}>
            Change password
          </Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            Use at least {minPasswordLen} characters. Other active sessions will
            be signed out.
          </Text>
          <FormField
            label="Current password"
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
            label="New password"
            value={newPassword}
            onChangeText={(value) => {
              setPasswordFormError(null);
              setNewPassword(value);
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={`At least ${minPasswordLen} characters`}
          />
          <FormField
            label="Confirm new password"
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
            label="Update password"
            loading={changePasswordMutation.isPending}
            loadingLabel="Updating..."
            onPress={handleChangePassword}
          />
        </View>

        {error ? <StatusMessage error={error} /> : null}
        <AppButton
          label="Sign out"
          variant="danger"
          onPress={() => setConfirmSignOut(true)}
        />
      </Screen>
      <ConfirmationDialog
        visible={confirmSignOut}
        title="Sign out of space-sync?"
        description="You will need to sign in again to manage your reservations."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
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
