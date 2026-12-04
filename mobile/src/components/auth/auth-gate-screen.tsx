import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { Screen } from "@/components/ui/screen";
import { StatusMessage } from "@/components/ui/status-message";
import { Colors, Radius, Spacing, Typography } from "@/constants/theme";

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
  return (
    <Screen contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>{title}</Text>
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
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.xl,
    gap: Spacing.lg,
    maxWidth: 440,
    width: "100%",
    alignSelf: "center",
  },
  title: {
    ...Typography.title,
    color: Colors.text,
  },
});
