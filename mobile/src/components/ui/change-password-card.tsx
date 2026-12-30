import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { authRepository } from "@/features/auth/repository";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";

export function ChangePasswordCard() {
  const { user, accessToken, updateAccessToken } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const { showToast } = useToast();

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
      showToast(t("passwordUpdatedSuccess"));
    },
  });

  const handleChangePassword = () => {
    setPasswordFormError(null);
    if (!currentPassword) {
      setPasswordFormError(t("enterCurrentPassword"));
      return;
    }
    if (newPassword.length < minPasswordLen) {
      setPasswordFormError(t("newPasswordTooShort", { min: minPasswordLen }));
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordFormError(t("newPasswordMustDiffer"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordFormError(t("newPasswordsMismatch"));
      return;
    }
    changePasswordMutation.reset();
    changePasswordMutation.mutate();
  };

  return (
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
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.lg,
    gap: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  name: { ...Typography.title },
  hint: { ...Typography.caption },
});
