import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { FormField } from "@/components/ui/form-field";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { authRepository } from "@/features/auth/repository";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/providers/toast-provider";

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { language } = useI18n();
  const { showToast } = useToast();
  const isId = language === "id";

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [requested, setRequested] = useState(false);
  const [resendDelay, setResendDelay] = useState(0);
  const [sending, setSending] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!resendDelay) return;
    const timer = setTimeout(() => setResendDelay(0), resendDelay * 1000);
    return () => clearTimeout(timer);
  }, [resendDelay]);

  const handleRequestCode = async () => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setError(
        new Error(
          isId
            ? "Masukkan alamat email yang valid."
            : "Enter a valid email address.",
        ),
      );
      return;
    }
    setError(null);
    setSending(true);
    try {
      const response = await authRepository.requestPasswordResetCode(trimmed);
      setRequested(true);
      setResendDelay(response.resendAfterSeconds);
    } catch (err) {
      setError(
        err instanceof Error
          ? err
          : new Error(
              isId
                ? "Tidak dapat mengirim kode reset."
                : "Unable to request a reset code.",
            ),
      );
    } finally {
      setSending(false);
    }
  };

  const handleConfirm = async () => {
    if (!/^\d{6}$/.test(code.trim())) {
      setError(
        new Error(
          isId
            ? "Masukkan kode verifikasi enam digit."
            : "Enter the six-digit verification code.",
        ),
      );
      return;
    }
    if (newPassword.length < 10) {
      setError(
        new Error(
          isId
            ? "Kata sandi baru minimal 10 karakter."
            : "New password must be at least 10 characters.",
        ),
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(
        new Error(
          isId ? "Konfirmasi kata sandi tidak cocok." : "Passwords do not match.",
        ),
      );
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await authRepository.confirmPasswordReset({
        email: email.trim(),
        code: code.trim(),
        newPassword,
      });
      showToast(
        isId
          ? "Kata sandi berhasil diperbarui. Silakan masuk."
          : "Password reset complete. You can now sign in.",
        "success",
      );
      router.replace("/(auth)/login");
    } catch (err) {
      setError(
        err instanceof Error
          ? err
          : new Error(
              isId
                ? "Tidak dapat mengatur ulang kata sandi."
                : "Unable to reset password.",
            ),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen contentContainerStyle={styles.screen}>
      <View
        style={[
          styles.card,
          Shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.title, { color: colors.text }]}>
          {isId ? "Reset kata sandi" : "Reset password"}
        </Text>
        <Text style={[styles.body, { color: colors.textMuted }]}>
          {isId
            ? "Masukkan email kampus Anda. Jika akun ditemukan, kami akan mengirim kode enam digit."
            : "Enter your campus email address. If an account exists, we will send a six-digit reset code."}
        </Text>

        <FormField
          label={isId ? "Email" : "Email"}
          value={email}
          onChangeText={(value) => {
            setError(null);
            setEmail(value);
          }}
          placeholder="you@campus.edu"
          autoCapitalize="none"
          keyboardType="email-address"
          editable={!requested && !sending}
        />

        {requested ? (
          <>
            <FormField
              label={isId ? "Kode verifikasi" : "Verification code"}
              value={code}
              onChangeText={(value) => {
                setError(null);
                setCode(value);
              }}
              keyboardType="number-pad"
              maxLength={6}
            />
            <FormField
              label={isId ? "Kata sandi baru" : "New password"}
              value={newPassword}
              onChangeText={(value) => {
                setError(null);
                setNewPassword(value);
              }}
              secureTextEntry
              hint={isId ? "Minimal 10 karakter" : "At least 10 characters"}
            />
            <FormField
              label={isId ? "Konfirmasi kata sandi baru" : "Confirm new password"}
              value={confirmPassword}
              onChangeText={(value) => {
                setError(null);
                setConfirmPassword(value);
              }}
              secureTextEntry
            />
            <AppButton
              label={isId ? "Perbarui kata sandi" : "Update password"}
              loading={submitting}
              onPress={() => void handleConfirm()}
            />
            <AppButton
              label={
                resendDelay
                  ? isId
                    ? "Kirim ulang setelah 60 detik"
                    : "You can resend after 60 seconds"
                  : isId
                    ? "Kirim ulang kode"
                    : "Resend code"
              }
              variant="secondary"
              disabled={Boolean(resendDelay) || submitting}
              loading={sending}
              onPress={() => void handleRequestCode()}
            />
          </>
        ) : (
          <AppButton
            label={isId ? "Kirim kode reset" : "Send reset code"}
            loading={sending}
            onPress={() => void handleRequestCode()}
          />
        )}

        {error ? <StatusMessage error={error} /> : null}

        <Pressable
          accessibilityRole="link"
          onPress={() => router.replace("/(auth)/login")}
          style={styles.backLink}
        >
          <Text style={[styles.backText, { color: colors.primary }]}>
            {isId ? "Kembali ke halaman masuk" : "Back to sign in"}
          </Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    maxWidth: 480,
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: Spacing.xxl,
  },
  card: {
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.lg,
  },
  title: { ...Typography.title },
  body: { ...Typography.body },
  backLink: { alignItems: "center", padding: Spacing.sm },
  backText: { ...Typography.bodyStrong },
});
