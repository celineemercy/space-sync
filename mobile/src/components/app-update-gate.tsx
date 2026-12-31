import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import { Linking, Modal, Platform, StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { apiRequest } from "@/lib/api";
import { useTheme } from "@/providers/theme-provider";

export type AppConfigPayload = {
  minAndroidVersionCode: number;
  latestAndroidVersionCode: number | null;
  playStoreUrl: string | null;
  privacyPolicyUrl: string | null;
  termsUrl: string | null;
  accountDeletionUrl: string | null;
  supportEmail: string | null;
  campusTimeZone: string;
};

const DEFAULT_PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.celineemercy.spacesync";

export function useAppConfig(enabled = true) {
  return useQuery({
    queryKey: ["app-config"],
    queryFn: () =>
      apiRequest<AppConfigPayload>("/app/config", {
        skipUnauthorizedHandler: true,
      }),
    enabled,
    retry: false,
    staleTime: 60 * 60 * 1000,
  });
}

export function AppUpdateGate({
  currentVersionCode,
  forceEnableOnAllPlatforms = false,
}: {
  currentVersionCode?: number;
  forceEnableOnAllPlatforms?: boolean;
}) {
  const { colors } = useTheme();
  const isAndroid = Platform.OS === "android" || forceEnableOnAllPlatforms;
  const resolvedVersionCode =
    currentVersionCode ?? Constants.expoConfig?.android?.versionCode;
  const shouldCheck =
    isAndroid && typeof resolvedVersionCode === "number" && resolvedVersionCode > 0;

  const { data } = useAppConfig(shouldCheck);

  if (
    !shouldCheck ||
    !data ||
    resolvedVersionCode >= data.minAndroidVersionCode
  ) {
    return null;
  }

  const updateUrl = data.playStoreUrl || DEFAULT_PLAY_STORE_URL;

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Text style={[styles.title, { color: colors.text }]}>
            Update required
          </Text>
          <Text style={[styles.body, { color: colors.textSecondary }]}>
            A newer version of space-sync is required to continue booking campus
            rooms. Please update the app from Google Play.
          </Text>
          <AppButton
            label="Update on Google Play"
            onPress={() => {
              void Linking.openURL(updateUrl).catch(() => {});
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.xl,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
  },
  card: {
    width: "100%",
    maxWidth: 400,
    padding: Spacing.xl,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.md,
  },
  title: { ...Typography.headline },
  body: { ...Typography.body },
});
