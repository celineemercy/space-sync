import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState, type ComponentRef } from "react";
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
import { authRepository } from "./repository";

export function RegisterForm({
  onSuccess,
  onSignIn,
}: {
  onSuccess: () => void;
  onSignIn: () => void;
}) {
  const { signUp } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();
  const { t, language } = useI18n();
  const codeText = registrationCodeText[language === "id" ? "id" : "en"];
  const [requested, setRequested] = useState(false);
  const [sending, setSending] = useState(false);
  const [resendDelay, setResendDelay] = useState(0);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const confirmPasswordRef = useRef<ComponentRef<typeof TextInput>>(null);
  const {
    control,
    handleSubmit,
    getValues,
    setValue,
    setError,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: "", code: "", password: "", confirmPassword: "" },
  });

  useEffect(() => {
    if (!resendDelay) return;
    const timer = setTimeout(() => setResendDelay(0), resendDelay * 1000);
    return () => clearTimeout(timer);
  }, [resendDelay]);

  const requestCode = async () => {
    if (sending || (requested && resendDelay)) return;
    const email = registerSchema.shape.email.safeParse(getValues("email"));
    if (!email.success) {
      setError("email", { message: email.error.issues[0]?.message });
      return;
    }
    clearErrors();
    setSending(true);
    try {
      const response = await authRepository.requestRegistrationCode(email.data);
      setValue("code", "");
      setRequested(true);
      setResendDelay(response.resendAfterSeconds);
    } catch (error) {
      setError("root", {
        message: error instanceof Error ? error.message : codeText.sendFailed,
      });
    } finally {
      setSending(false);
    }
  };

  const submit = handleSubmit(async ({ email, password, code }) => {
    try {
      await signUp(email, password, code);
      onSuccess();
    } catch (error) {
      setError("root", {
        message:
          error instanceof Error
            ? error.message
            : "Unable to create your account.",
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
        {t("registerTitle")}
      </Text>
      <Controller
        control={control}
        name="email"
        render={({ field: { onBlur, onChange, value } }) => (
          <FormField
            label={t("emailLabel")}
            value={value}
            onBlur={onBlur}
            onChangeText={onChange}
            placeholder="you@campus.edu"
            autoCapitalize="none"
            keyboardType="email-address"
            editable={!requested && !sending}
            autoComplete="email"
            returnKeyType="send"
            onSubmitEditing={() => void requestCode()}
            error={errors.email?.message}
          />
        )}
      />
      {requested ? (
        <>
          <Text style={{ color: colors.textMuted }}>
            {codeText.instructions}
          </Text>
          <Controller
            control={control}
            name="code"
            render={({ field: { onBlur, onChange, value } }) => (
              <FormField
                label={codeText.code}
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                autoComplete="one-time-code"
                keyboardType="number-pad"
                maxLength={6}
                returnKeyType="next"
                onSubmitEditing={() => passwordRef.current?.focus()}
                error={errors.code ? codeText.invalidCode : undefined}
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
                placeholder={t("atLeastChars", { min: 10 })}
                hint={t("atLeastChars", { min: 10 })}
                secureTextEntry
                autoComplete="new-password"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => confirmPasswordRef.current?.focus()}
                error={errors.password?.message}
              />
            )}
          />
          <Controller
            control={control}
            name="confirmPassword"
            render={({ field: { onBlur, onChange, value } }) => (
              <FormField
                inputRef={confirmPasswordRef}
                label={t("confirmPasswordLabel")}
                value={value}
                onBlur={onBlur}
                onChangeText={onChange}
                secureTextEntry
                autoComplete="new-password"
                returnKeyType="done"
                onSubmitEditing={() => {
                  void submit();
                }}
                error={errors.confirmPassword?.message}
              />
            )}
          />
          <AppButton
            label={t("createAccountButton")}
            disabled={sending}
            loading={isSubmitting}
            loadingLabel={t("creatingAccount")}
            onPress={() => {
              void submit();
            }}
          />
          <AppButton
            label={resendDelay ? codeText.resendWait : codeText.resend}
            variant="secondary"
            disabled={Boolean(resendDelay) || isSubmitting}
            loading={sending}
            onPress={() => void requestCode()}
          />
          <AppButton
            label={codeText.changeEmail}
            variant="secondary"
            disabled={sending || isSubmitting}
            onPress={() => {
              setRequested(false);
              setResendDelay(0);
              setValue("code", "");
              setValue("password", "");
              setValue("confirmPassword", "");
              clearErrors();
            }}
          />
        </>
      ) : (
        <AppButton
          label={codeText.send}
          loading={sending}
          onPress={() => void requestCode()}
        />
      )}
      {errors.root?.message ? (
        <StatusMessage error={new Error(errors.root.message)} />
      ) : null}
      <Pressable
        accessibilityRole="link"
        onPress={onSignIn}
        style={styles.signInLink}
      >
        <Text style={[styles.signInText, { color: colors.textMuted }]}>
          {t("alreadyMember")}{" "}
          <Text style={[styles.signInAction, { color: colors.primary }]}>
            {t("signInLink")}
          </Text>
        </Text>
      </Pressable>
      <Text style={[styles.legalNotice, { color: colors.textMuted }]}>
        By creating an account you agree to our{" "}
        <Text
          accessibilityRole="link"
          onPress={() => router.push("/terms")}
          style={{ color: colors.primary }}
        >
          Terms of Service
        </Text>{" "}
        and{" "}
        <Text
          accessibilityRole="link"
          onPress={() => router.push("/privacy")}
          style={{ color: colors.primary }}
        >
          Privacy Policy
        </Text>
        .
      </Text>
    </View>
  );
}

const registrationCodeText = {
  en: {
    send: "Send verification code",
    resend: "Resend code",
    resendWait: "You can resend after 60 seconds",
    changeEmail: "Change email",
    instructions:
      "Check your campus email, including spam, for the six-digit code.",
    code: "Verification code",
    invalidCode: "Enter the six-digit verification code.",
    sendFailed: "Unable to request a code. Try again.",
  },
  id: {
    send: "Kirim kode verifikasi",
    resend: "Kirim ulang kode",
    resendWait: "Kode bisa dikirim ulang setelah 60 detik",
    changeEmail: "Ubah email",
    instructions:
      "Periksa email kampus, termasuk folder spam, untuk menemukan kode enam digit.",
    code: "Kode verifikasi",
    invalidCode: "Masukkan kode verifikasi enam digit.",
    sendFailed: "Kode belum bisa diminta. Coba lagi.",
  },
};

const styles = StyleSheet.create({
  card: {
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.lg,
  },
  cardTitle: { ...Typography.title },
  signInLink: { alignItems: "center", padding: Spacing.sm },
  signInText: { ...Typography.body },
  signInAction: { ...Typography.bodyStrong },
  legalNotice: { ...Typography.caption, textAlign: "center" },
});
