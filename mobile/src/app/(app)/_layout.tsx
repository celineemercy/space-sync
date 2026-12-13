import { Redirect, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { AuthGateScreen } from "@/components/auth/auth-gate-screen";
import { Colors, Typography } from "@/constants/theme";
import { useAuth } from "@/providers/auth-provider";
import { DecisionNotificationNavigation } from "@/features/notifications/decision-notification-navigation";

export default function AppLayout() {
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

  if (!isAuthenticated) return <Redirect href="/(auth)/login" />;

  return (
    <>
      <StatusBar style="light" />
      <DecisionNotificationNavigation />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: Colors.primary },
          headerTintColor: "#FFFFFF",
          headerTitleStyle: Typography.title,
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="admin"
          options={{
            title: "Admin requests",
            headerShown: user?.role !== "ADMIN",
          }}
        />
        <Stack.Screen
          name="admin-request/[id]"
          options={{ title: "Review request" }}
        />
        <Stack.Screen name="room/[id]" options={{ title: "Room details" }} />
        <Stack.Screen
          name="reservation/[id]"
          options={{ title: "Reservation details" }}
        />
        <Stack.Screen name="scan" options={{ title: "Scan room" }} />
      </Stack>
    </>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
