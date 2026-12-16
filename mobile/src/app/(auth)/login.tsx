import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Shadows, Spacing, Typography } from "@/constants/theme";
import { LoginForm } from "@/features/auth/login-form";
import { useTheme } from "@/providers/theme-provider";

export default function LoginScreen() {
  const router = useRouter();
  const { colors } = useTheme();

  return (
    <Screen contentContainerStyle={styles.screen}>
      <View style={styles.hero}>
        <View
          style={[
            styles.mark,
            Shadows.card,
            { backgroundColor: colors.primary },
          ]}
        >
          <Ionicons name="business-outline" size={32} color="#FFFFFF" />
        </View>
        <Text style={[styles.title, { color: colors.text }]}>space-sync</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          Campus room booking for students and administrators.
        </Text>
      </View>

      <LoginForm
        onSuccess={(user) =>
          router.replace(
            user.role === "ADMIN" ? "/(app)/admin" : "/(app)/(tabs)/search",
          )
        }
      />
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push("/(auth)/register")}
        style={styles.registerLink}
      >
        <Text style={[styles.registerText, { color: colors.textMuted }]}>
          New to space-sync?{" "}
          <Text style={[styles.registerAction, { color: colors.primary }]}>
            Create an account
          </Text>
        </Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: {
    maxWidth: 480,
    flexGrow: 1,
    justifyContent: "center",
    paddingVertical: Spacing.xxl,
  },
  hero: { alignItems: "center", gap: Spacing.sm, marginBottom: Spacing.xs },
  mark: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  title: { ...Typography.display },
  subtitle: {
    textAlign: "center",
    ...Typography.body,
  },
  registerLink: { alignItems: "center", padding: Spacing.md },
  registerText: { ...Typography.body },
  registerAction: { ...Typography.bodyStrong },
});
