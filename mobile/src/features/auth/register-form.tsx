import { zodResolver } from "@hookform/resolvers/zod";
import { useRef, type ComponentRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { registerSchema, type RegisterInput } from "./validation";

export function RegisterForm({ onSuccess, onSignIn }: { onSuccess: () => void; onSignIn: () => void }) {
  const { signUp } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmPasswordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { control, handleSubmit, setError, formState: { errors, isSubmitting } } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: "", password: "", confirmPassword: "" },
  });

  const submit = handleSubmit(async ({ email, password }) => {
    try {
      await signUp(email, password);
      onSuccess();
    } catch (error) {
      setError("root", { message: error instanceof Error ? error.message : "Unable to create your account." });
    }
  });

  return (
    <View style={[styles.card, Shadows.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.cardTitle, { color: colors.text }]}>{t("registerTitle")}</Text>
      <Controller control={control} name="email" render={({ field: { onBlur, onChange, value } }) => (
        <FormField
          label={t("emailLabel")}
          value={value}
          onBlur={onBlur}
          onChangeText={onChange}
          placeholder="you@campus.edu"
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => passwordRef.current?.focus()}
          error={errors.email?.message}
        />
      )} />
      <Controller control={control} name="password" render={({ field: { onBlur, onChange, value } }) => (
        <FormField
          inputRef={passwordRef}
          label={t("passwordLabel")}
          value={value}
          onBlur={onBlur}
          onChangeText={onChange}
          placeholder={t("atLeastChars", { min: 10 })}
          hint={t("atLeastChars", { min: 10 })}
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => confirmPasswordRef.current?.focus()}
          error={errors.password?.message}
        />
      )} />
      <Controller control={control} name="confirmPassword" render={({ field: { onBlur, onChange, value } }) => (
        <FormField
          inputRef={confirmPasswordRef}
          label={t("confirmPasswordLabel")}
          value={value}
          onBlur={onBlur}
          onChangeText={onChange}
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="done"
          onSubmitEditing={() => { void submit(); }}
          error={errors.confirmPassword?.message}
        />
      )} />
      {errors.root?.message ? <StatusMessage error={new Error(errors.root.message)} /> : null}
      <AppButton label={t("createAccountButton")} loading={isSubmitting} loadingLabel={t("creatingAccount")} onPress={() => { void submit(); }} />
      <Pressable accessibilityRole="link" onPress={onSignIn} style={styles.signInLink}>
        <Text style={[styles.signInText, { color: colors.textMuted }]}>{t("alreadyMember")} <Text style={[styles.signInAction, { color: colors.primary }]}>{t("signInLink")}</Text></Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: Spacing.xl, borderRadius: Radius.lg, borderWidth: 1, gap: Spacing.lg },
  cardTitle: { ...Typography.title },
  signInLink: { alignItems: "center", padding: Spacing.sm },
  signInText: { ...Typography.body },
  signInAction: { ...Typography.bodyStrong },
});
