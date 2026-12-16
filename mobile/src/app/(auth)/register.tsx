import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Spacing, Typography } from "@/constants/theme";
import { RegisterForm } from "@/features/auth/register-form";
import { useTheme } from "@/providers/theme-provider";

export default function RegisterScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  return (
    <Screen contentContainerStyle={styles.screen}>
      <View style={styles.hero}>
        <Text style={[styles.eyebrow, { color: colors.primary }]}>
          WELCOME TO SPACE-SYNC
        </Text>
        <Text style={[styles.title, { color: colors.text }]}>
          Make room for your next idea.
        </Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          Create a student account to find and reserve campus rooms.
        </Text>
      </View>
      <RegisterForm
        onSuccess={() => router.replace("/(app)/(tabs)/search")}
        onSignIn={() => router.replace("/(auth)/login")}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    maxWidth: 520,
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: Spacing.xxl,
  },
  hero: { gap: Spacing.sm, marginBottom: Spacing.xl },
  eyebrow: { ...Typography.overline },
  title: { ...Typography.display },
  subtitle: { ...Typography.body },
});
