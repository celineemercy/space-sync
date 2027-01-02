import { Inter_400Regular } from "@expo-google-fonts/inter/400Regular";
import { Inter_500Medium } from "@expo-google-fonts/inter/500Medium";
import { Inter_600SemiBold } from "@expo-google-fonts/inter/600SemiBold";
import { Inter_700Bold } from "@expo-google-fonts/inter/700Bold";
import { Inter_800ExtraBold } from "@expo-google-fonts/inter/800ExtraBold";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { AppUpdateGate } from "@/components/app-update-gate";
import { BrandSplash } from "@/components/brand-splash";
import { ErrorBoundary } from "@/components/error-boundary";
import { Fonts } from "@/constants/theme";
import { AppProviders } from "@/providers/app-providers";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { RuntimeDiagnostics } from "@/components/runtime-diagnostics";
import "@/features/reminders/reminders";

void SplashScreen.preventAutoHideAsync();
try {
  SplashScreen.setOptions({ duration: 350, fade: true });
} catch {
  /* setOptions may be unavailable on web or older native runtimes. */
}

function RootStack() {
  const { colors, resolvedScheme } = useTheme();
  const { isRestoring } = useAuth();
  return (
    <>
      <RuntimeDiagnostics />
      <StatusBar style={isRestoring || resolvedScheme === "dark" ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: Fonts.semiBold },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(app)" options={{ headerShown: false }} />
        <Stack.Screen
          name="delete-account"
          options={{ title: "Delete account" }}
        />
        <Stack.Screen name="privacy" options={{ title: "Privacy Policy" }} />
        <Stack.Screen name="terms" options={{ title: "Terms of Service" }} />
      </Stack>
      <AppUpdateGate />
      <BrandSplash visible={isRestoring} />
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) void SplashScreen.hideAsync();
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <AppProviders>
      <ErrorBoundary>
        <RootStack />
      </ErrorBoundary>
    </AppProviders>
  );
}
