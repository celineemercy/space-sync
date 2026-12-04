import { Redirect } from "expo-router";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { AuthGateScreen } from "@/components/auth/auth-gate-screen";
import { Colors } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";

export default function IndexRoute() {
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
      <View style={styles.center}>
        <ActivityIndicator color={Colors.primary} size="large" />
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
