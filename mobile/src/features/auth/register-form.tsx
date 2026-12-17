import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { registerSchema, type RegisterInput } from "./validation";

export function RegisterForm({ onSuccess, onSignIn }: { onSuccess: () => void; onSignIn: () => void }) {
  const { signUp } = useAuth();
  const { colors } = useTheme();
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
      <Text style={[styles.cardTitle, { color: colors.text }]}>Create an account</Text>
      <Controller control={control} name="email" render={({ field: { onBlur, onChange, value } }) => (
        <FormField label="Email" value={value} onBlur={onBlur} onChangeText={onChange} autoCapitalize="none" keyboardType="email-address" autoComplete="email" error={errors.email?.message} />
      )} />
      <Controller control={control} name="password" render={({ field: { onBlur, onChange, value } }) => (
        <FormField label="Password" value={value} onBlur={onBlur} onChangeText={onChange} secureTextEntry autoComplete="new-password" error={errors.password?.message} />
      )} />
      <Controller control={control} name="confirmPassword" render={({ field: { onBlur, onChange, value } }) => (
        <FormField label="Confirm password" value={value} onBlur={onBlur} onChangeText={onChange} secureTextEntry autoComplete="new-password" error={errors.confirmPassword?.message} />
      )} />
      {errors.root?.message ? <StatusMessage error={new Error(errors.root.message)} /> : null}
      <AppButton label="Create account" loading={isSubmitting} loadingLabel="Creating account..." onPress={() => { void submit(); }} />
      <Pressable accessibilityRole="link" onPress={onSignIn} style={styles.signInLink}>
        <Text style={[styles.signInText, { color: colors.textMuted }]}>Already a member? <Text style={[styles.signInAction, { color: colors.primary }]}>Sign in</Text></Text>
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
