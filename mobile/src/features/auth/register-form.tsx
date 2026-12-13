import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { registerSchema, type RegisterInput } from "./validation";

export function RegisterForm({ onSuccess, onSignIn }: { onSuccess: () => void; onSignIn: () => void }) {
  const { signUp } = useAuth();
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
    <View style={styles.card}>
      <Text style={styles.cardTitle}>Create an account</Text>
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
        <Text style={styles.signInText}>Already a member? <Text style={styles.signInAction}>Sign in</Text></Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: Colors.surface, padding: Spacing.xl, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, gap: Spacing.lg },
  cardTitle: { ...Typography.title, color: Colors.text },
  signInLink: { alignItems: "center", padding: Spacing.sm },
  signInText: { ...Typography.body, color: Colors.textMuted },
  signInAction: { ...Typography.bodyStrong, color: Colors.primary },
});
