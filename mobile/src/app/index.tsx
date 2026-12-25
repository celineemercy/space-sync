import { Redirect } from "expo-router";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { AuthGateScreen } from "@/components/auth/auth-gate-screen";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export default function IndexRoute() {
  const { colors } = useTheme();
  const { t } = useI18n();
  const {
    isAuthenticated,
    user,
    isRestoring,
    isLogoutPending,
    isSigningOut,
    logoutError,
    sessionRestoreError,
    retrySignOut,
    retrySessionRestore,
  } = useAuth();

  if (isRestoring) {
    return (
      <View style={[styles.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }

  if (isLogoutPending) {
    return (
      <AuthGateScreen
        title={t("logoutPendingTitle")}
        message={logoutError ?? t("logoutPendingTitle")}
        actionLabel={t("tryAgain")}
        loading={isSigningOut}
        loadingLabel={t("signingOut")}
        onAction={retrySignOut}
      />
    );
  }

  if (sessionRestoreError) {
    return (
      <AuthGateScreen
        title={t("sessionVerifyFailedTitle")}
        message={sessionRestoreError}
        actionLabel={t("tryAgain")}
        onAction={retrySessionRestore}
      />
    );
  }

  return (
    <Redirect
      href={
        isAuthenticated
          ? user?.role === "ADMIN"
            ? "/(app)/admin"
            : "/(app)/(tabs)/search"
          : "/(auth)/login"
      }
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
