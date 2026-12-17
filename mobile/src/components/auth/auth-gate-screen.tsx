import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

type AuthGateScreenProps = {
  title: string;
  message: string;
  actionLabel: string;
  loading?: boolean;
  loadingLabel?: string;
  onAction: () => void | Promise<void>;
};

export function AuthGateScreen({
  title,
  message,
  actionLabel,
  loading = false,
  loadingLabel,
  onAction,
}: AuthGateScreenProps) {
  const { colors } = useTheme();
  return (
    <Screen contentContainerStyle={styles.container}>
      <View
        style={[
          styles.card,
          Shadows.card,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        <StatusMessage error={new Error(message)} />
        <AppButton
          label={actionLabel}
          loading={loading}
          loadingLabel={loadingLabel}
          onPress={() => void onAction()}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    justifyContent: "center",
    padding: Spacing.xl,
  },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.lg,
    maxWidth: 440,
    width: "100%",
    alignSelf: "center",
  },
  title: {
    ...Typography.title,
  },
});
