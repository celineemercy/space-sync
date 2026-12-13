import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import type { User } from "@/types/domain";
import { loginSchema, type LoginInput } from "./validation";

export function LoginForm({ onSuccess }: { onSuccess: (user: User) => void }) {
  const { signIn, sessionNotice } = useAuth();
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const submit = handleSubmit(async ({ email, password }) => {
    try {
      const user = await signIn(email, password);
      onSuccess(user);
    } catch (error) {
      setError("root", {
        message: error instanceof Error ? error.message : "Unable to sign in.",
      });
    }
  });

  return (
    <View style={[styles.card, Shadows.card]}>
      <Text style={styles.cardTitle}>Sign in</Text>
      {sessionNotice ? (
        <StatusMessage error={new Error(sessionNotice)} />
      ) : null}
      <Controller
        control={control}
        name="email"
        render={({ field: { onBlur, onChange, value } }) => (
          <FormField
            label="Email"
            value={value}
            onBlur={onBlur}
            onChangeText={onChange}
            placeholder="you@campus.edu"
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            error={errors.email?.message}
          />
        )}
      />
      <Controller
        control={control}
        name="password"
        render={({ field: { onBlur, onChange, value } }) => (
          <FormField
            label="Password"
            value={value}
            onBlur={onBlur}
            onChangeText={onChange}
            placeholder="Enter your password"
            secureTextEntry
            autoComplete="password"
            error={errors.password?.message}
          />
        )}
      />
      {errors.root?.message ? (
        <StatusMessage error={new Error(errors.root.message)} />
      ) : null}
      <AppButton
        label="Sign in"
        loading={isSubmitting}
        loadingLabel="Signing in..."
        onPress={() => {
          void submit();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.lg,
  },
  cardTitle: { ...Typography.title, color: Colors.text },
});
