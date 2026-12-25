import Constants from "expo-constants";
import { StyleSheet, Text, View } from "react-native";
import { Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

export function AppVersionFooter() {
  const { colors } = useTheme();
  const version = Constants.expoConfig?.version ?? "1.6.1";

  return (
    <View style={styles.container}>
      <Text
        accessibilityLabel={`space-sync version ${version}`}
        style={[styles.text, { color: colors.textMuted }]}
      >
        space-sync v{version}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    paddingVertical: Spacing.sm,
  },
  text: {
    ...Typography.caption,
  },
});
