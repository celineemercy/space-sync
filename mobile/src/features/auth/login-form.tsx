import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, type ComponentRef } from "react";
import { Controller, useForm } from "react-hook-form";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import type { User } from "@/types/domain";
import type { LoginRole } from "./repository";
import { loginSchema, type LoginInput } from "./validation";

export function LoginForm({
  onSuccess,
  role = "STUDENT",
}: {
  onSuccess: (user: User) => void;
  role?: LoginRole;
}) {
  const { signIn, sessionNotice } = useAuth();
  const { colors } = useTheme();
  const { t } = useI18n();
  const isAdmin = role === "ADMIN";
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const {
    control,
    handleSubmit,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  useEffect(() => {
    clearErrors("root");
  }, [clearErrors, role]);

  const submit = handleSubmit(async ({ email, password }) => {
    try {
      const user = await signIn(email, password, role);
      onSuccess(user);
    } catch (error) {
      setError("root", {
        message: error instanceof Error ? error.message : "Unable to sign in.",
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
        {isAdmin ? t("adminSignInTitle") : t("signInTitle")}
      </Text>
      {sessionNotice ? (
        <StatusMessage error={new Error(sessionNotice)} />
      ) : null}
      <Controller
        control={control}
        name="email"
        render={({ field: { onBlur, onChange, value } }) => (
          <FormField
            label={t("emailLabel")}
            value={value}
            onBlur={onBlur}
            onChangeText={onChange}
            placeholder={isAdmin ? "admin@campus.edu" : "you@campus.edu"}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => passwordRef.current?.focus()}
            error={errors.email?.message}
          />
        )}
      />
      <Controller
        control={control}
        name="password"
        render={({ field: { onBlur, onChange, value } }) => (
          <FormField
            inputRef={passwordRef}
            label={t("passwordLabel")}
            value={value}
            onBlur={onBlur}
            onChangeText={onChange}
            placeholder={t("passwordPlaceholder")}
            secureTextEntry
            autoComplete="password"
            returnKeyType="done"
            onSubmitEditing={() => {
              void submit();
            }}
            error={errors.password?.message}
          />
        )}
      />
      {errors.root?.message ? (
        <StatusMessage error={new Error(errors.root.message)} />
      ) : null}
      <AppButton
        label={isAdmin ? t("signInAsAdminButton") : t("signInButton")}
        loading={isSubmitting}
        loadingLabel={t("signingIn")}
        onPress={() => {
          void submit();
        }}
      />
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
});
