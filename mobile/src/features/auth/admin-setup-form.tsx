import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { adminSetupSchema, type AdminSetupInput } from "./validation";

export function AdminSetupForm({
  requiresToken,
  onSuccess,
  onBackToSignIn,
}: {
  requiresToken: boolean;
  onSuccess: () => void;
  onBackToSignIn: () => void;
}) {
  const { setupAdmin } = useAuth();
  const { colors } = useTheme();
  const {
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AdminSetupInput>({
    resolver: zodResolver(adminSetupSchema),
    defaultValues: {
      email: "",
      password: "",
      confirmPassword: "",
      setupToken: "",
    },
  });

  const submit = handleSubmit(async ({ email, password, setupToken }) => {
    if (requiresToken && !setupToken?.trim()) {
      setError("setupToken", { message: "Enter the administrator setup token." });
      return;
    }
    try {
      await setupAdmin(email, password, setupToken?.trim() || undefined);
      onSuccess();
    } catch (error) {
      setError("root", {
        message:
          error instanceof Error
            ? error.message
            : "Unable to create the administrator account.",
      });
    }
  });

  return (
    <View
      style={[
        styles.card,
        Shadows.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={[styles.cardTitle, { color: colors.text }]}>
        Create first admin
      </Text>
      <Controller
        control={control}
        name="email"
        render={({ field: { onBlur, onChange, value } }) => (
          <FormField
            label="Email"
            value={value}
            onBlur={onBlur}
            onChangeText={onChange}
            placeholder="admin@campus.edu"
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
            placeholder="At least 12 characters"
            secureTextEntry
            autoComplete="new-password"
            error={errors.password?.message}
          />
        )}
      />
      <Controller
        control={control}
        name="confirmPassword"
        render={({ field: { onBlur, onChange, value } }) => (
          <FormField
            label="Confirm password"
            value={value}
            onBlur={onBlur}
            onChangeText={onChange}
            placeholder="Re-enter your password"
            secureTextEntry
            autoComplete="new-password"
            error={errors.confirmPassword?.message}
          />
        )}
      />
      {requiresToken ? (
        <Controller
          control={control}
          name="setupToken"
          render={({ field: { onBlur, onChange, value } }) => (
            <FormField
              label="Setup token"
              value={value ?? ""}
              onBlur={onBlur}
              onChangeText={onChange}
              placeholder="Enter ADMIN_SETUP_TOKEN from server"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              error={errors.setupToken?.message}
            />
          )}
        />
      ) : null}
      {errors.root?.message ? (
        <StatusMessage error={new Error(errors.root.message)} />
      ) : null}
      <AppButton
        label="Create admin account"
        loading={isSubmitting}
        loadingLabel="Creating admin..."
        onPress={() => {
          void submit();
        }}
      />
      <Pressable
        accessibilityRole="link"
        onPress={onBackToSignIn}
        style={styles.backLink}
      >
        <Text style={[styles.backText, { color: colors.textMuted }]}>
          Already have an account?{" "}
          <Text style={[styles.backAction, { color: colors.primary }]}>
            Sign in
          </Text>
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.lg,
  },
  cardTitle: { ...Typography.title },
  backLink: { alignItems: "center", padding: Spacing.sm },
  backText: { ...Typography.body },
  backAction: { ...Typography.bodyStrong },
});
