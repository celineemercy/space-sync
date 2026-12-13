import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Colors, Spacing, Typography } from "@/constants/theme";
import { RegisterForm } from "@/features/auth/register-form";

export default function RegisterScreen() {
  const router = useRouter();
  return (
    <Screen contentContainerStyle={styles.screen}>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>WELCOME TO SPACE-SYNC</Text>
        <Text style={styles.title}>Make room for your next idea.</Text>
        <Text style={styles.subtitle}>Create a student account to find and reserve campus rooms.</Text>
      </View>
      <RegisterForm onSuccess={() => router.replace("/(app)/(tabs)/search")} onSignIn={() => router.replace("/(auth)/login")} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { maxWidth: 520, flexGrow: 1, justifyContent: "center", paddingVertical: Spacing.xxl },
  hero: { gap: Spacing.sm, marginBottom: Spacing.xl },
  eyebrow: { ...Typography.overline, color: Colors.primary },
  title: { ...Typography.display, color: Colors.text },
  subtitle: { ...Typography.body, color: Colors.textMuted },
});
