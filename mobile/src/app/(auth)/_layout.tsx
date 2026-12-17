import { Redirect, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { AuthGateScreen } from "@/components/auth/auth-gate-screen";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";

export default function AuthLayout() {
  const { colors, resolvedScheme } = useTheme();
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
        title="Logout belum selesai — coba lagi"
        message={logoutError ?? "Logout belum selesai — coba lagi"}
        actionLabel="Coba lagi"
        loading={isSigningOut}
        loadingLabel="Mencoba logout..."
        onAction={retrySignOut}
      />
    );
  }

  if (sessionRestoreError) {
    return (
      <AuthGateScreen
        title="Tidak dapat memeriksa sesi"
        message={sessionRestoreError}
        actionLabel="Coba lagi"
        onAction={retrySessionRestore}
      />
    );
  }

  if (isAuthenticated) {
    return (
      <Redirect
        href={user?.role === "ADMIN" ? "/(app)/admin" : "/(app)/(tabs)/search"}
      />
    );
  }

  return (
    <>
      <StatusBar style={resolvedScheme === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
