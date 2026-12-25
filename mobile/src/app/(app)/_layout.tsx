import { Redirect, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { AuthGateScreen } from "@/components/auth/auth-gate-screen";
import { Typography } from "@/constants/theme";
import { DecisionNotificationNavigation } from "@/features/notifications/decision-notification-navigation";
import { useAuth } from "@/providers/auth-provider";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export default function AppLayout() {
  const { colors, resolvedScheme } = useTheme();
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

  if (!isAuthenticated) return <Redirect href="/(auth)/login" />;

  return (
    <>
      <StatusBar style={resolvedScheme === "dark" ? "light" : "dark"} />
      <DecisionNotificationNavigation />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerTitleStyle: { ...Typography.title, color: colors.text },
          headerShadowVisible: true,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="inbox" options={{ title: t("navNotifications") }} />
        <Stack.Screen name="waitlist" options={{ title: t("navWaitlist") }} />
        <Stack.Screen name="admin-room-blocks" options={{ title: "Temporary room blocks" }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="admin"
          options={{
            title: "Admin console",
            headerShown: user?.role !== "ADMIN",
          }}
        />
        <Stack.Screen
          name="admin-room"
          options={{ title: "Room settings" }}
        />
        <Stack.Screen name="admin-check-in-qr" options={{ title: "Room check-in QR" }} />
        <Stack.Screen
          name="admin-schedule"
          options={{ title: "Class schedules" }}
        />
        <Stack.Screen
          name="admin-users"
          options={{ title: "Admin accounts" }}
        />
        <Stack.Screen
          name="admin-request/[id]"
          options={{ title: "Review request" }}
        />
        <Stack.Screen name="room/[id]" options={{ title: t("navRoomDetails") }} />
        <Stack.Screen
          name="reservation/[id]"
          options={{ title: t("navReservationDetails") }}
        />
        <Stack.Screen name="change-reservation" options={{ title: t("navChangeReservation") }} />
        <Stack.Screen name="admin-changes" options={{ title: "Reservation changes" }} />
        <Stack.Screen name="facility-issues" options={{ title: t("navFacilityIssues") }} />
        <Stack.Screen name="scan" options={{ title: t("navScanRoom") }} />
      </Stack>
    </>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
