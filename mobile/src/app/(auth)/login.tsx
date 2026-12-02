import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Colors, Spacing, Typography } from "@/constants/theme";
import { LoginForm } from "@/features/auth/login-form";

export default function LoginScreen() {
  const router = useRouter();

  return (
    <Screen contentContainerStyle={styles.screen}>
      <View style={styles.hero}>
        <View style={styles.mark}>
          <Text style={styles.markText}>SS</Text>
        </View>
        <Text style={styles.title}>space-sync</Text>
        <Text style={styles.subtitle}>
          Find and reserve the right campus room.
        </Text>
      </View>

      <LoginForm onSuccess={(user) => router.replace(user.role === "ADMIN" ? "/(app)/admin" : "/(app)/(tabs)/search")} />
      <Pressable accessibilityRole="link" onPress={() => router.push("/(auth)/register")} style={styles.registerLink}>
        <Text style={styles.registerText}>New to space-sync? <Text style={styles.registerAction}>Create an account</Text></Text>
      </Pressable>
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
  hero: { alignItems: "center", gap: Spacing.sm },
  mark: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: Colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  markText: { ...Typography.headline, color: "#FFFFFF" },
  title: { ...Typography.display, color: Colors.text },
  subtitle: {
    color: Colors.textMuted,
    textAlign: "center",
    ...Typography.body,
  },
  registerLink: { alignItems: "center", padding: Spacing.lg },
  registerText: { ...Typography.body, color: Colors.textMuted },
  registerAction: { color: Colors.primary, ...Typography.bodyStrong },
});
