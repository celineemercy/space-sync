import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { LoginForm } from "@/features/auth/login-form";
import { authRepository, type LoginRole } from "@/features/auth/repository";
import { useTheme } from "@/providers/theme-provider";

const ROLE_OPTIONS: { value: LoginRole; label: string }[] = [
  { value: "STUDENT", label: "Student" },
  { value: "ADMIN", label: "Admin" },
];

export default function LoginScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [role, setRole] = useState<LoginRole>("STUDENT");
  const [canSetupAdmin, setCanSetupAdmin] = useState<boolean | null>(null);

  useEffect(() => {
    if (role !== "ADMIN") return;
    let active = true;
    void authRepository
      .getAdminSetupStatus()
      .then((status) => {
        if (active) setCanSetupAdmin(status.canSetup);
      })
      .catch(() => {
        if (active) setCanSetupAdmin(false);
      });
    return () => {
      active = false;
    };
  }, [role]);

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
          <Ionicons
            name={
              role === "ADMIN"
                ? "shield-checkmark-outline"
                : "business-outline"
            }
            size={32}
            color="#FFFFFF"
          />
        </View>
        <Text style={[styles.title, { color: colors.text }]}>space-sync</Text>
        <Text style={[styles.subtitle, { color: colors.textMuted }]}>
          Campus room booking for students and administrators.
        </Text>
      </View>

      <View
        accessibilityRole="tablist"
        style={[
          styles.segmented,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        {ROLE_OPTIONS.map((option) => {
          const selected = role === option.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => setRole(option.value)}
              style={[
                styles.segment,
                selected && { backgroundColor: colors.primary },
              ]}
            >
              <Text
                style={[
                  styles.segmentLabel,
                  { color: selected ? "#FFFFFF" : colors.textMuted },
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <LoginForm
        role={role}
        onSuccess={(user) =>
          router.replace(
            user.role === "ADMIN" ? "/(app)/admin" : "/(app)/(tabs)/search",
          )
        }
      />

      {role === "STUDENT" ? (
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
      ) : canSetupAdmin ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push("/(auth)/admin-setup")}
          style={styles.registerLink}
        >
          <Text style={[styles.registerText, { color: colors.textMuted }]}>
            No administrator account yet?{" "}
            <Text style={[styles.registerAction, { color: colors.primary }]}>
              Set up first admin
            </Text>
          </Text>
        </Pressable>
      ) : canSetupAdmin === false ? (
        <Text style={[styles.adminHint, { color: colors.textMuted }]}>
          Need an admin account? Ask an existing administrator.
        </Text>
      ) : null}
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
  segmented: {
    flexDirection: "row",
    padding: 4,
    borderRadius: Radius.md,
    borderWidth: 1,
    gap: 4,
  },
  segment: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: Spacing.sm,
    borderRadius: Radius.sm,
  },
  segmentLabel: { ...Typography.bodyStrong },
  registerLink: { alignItems: "center", padding: Spacing.md },
  registerText: { ...Typography.body, textAlign: "center" },
  registerAction: { ...Typography.bodyStrong },
  adminHint: {
    ...Typography.caption,
    textAlign: "center",
    padding: Spacing.md,
  },
});
