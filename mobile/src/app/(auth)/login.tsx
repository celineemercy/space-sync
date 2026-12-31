import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { AppVersionFooter } from "@/components/ui/app-version-footer";
import { Screen } from "@/components/ui/screen";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { LoginForm } from "@/features/auth/login-form";
import { authRepository, type LoginRole } from "@/features/auth/repository";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

const ROLE_OPTIONS: {
  value: LoginRole;
  labelKey: "roleStudent" | "roleAdmin";
}[] = [
  { value: "STUDENT", labelKey: "roleStudent" },
  { value: "ADMIN", labelKey: "roleAdmin" },
];

export default function LoginScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { language, languageOptions, setLanguage, t } = useI18n();
  const [role, setRole] = useState<LoginRole>("STUDENT");
  const [canSetupAdmin, setCanSetupAdmin] = useState<boolean | null>(null);
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);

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
      <View style={styles.topRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("languageTitle")}
          onPress={() => setLanguageMenuOpen(true)}
          style={[
            styles.langPill,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <Ionicons name="language-outline" size={16} color={colors.primary} />
          <Text style={[styles.langPillText, { color: colors.text }]}>
            {language.toUpperCase()}
          </Text>
        </Pressable>
      </View>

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
          {t("loginSubtitle")}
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
                {t(option.labelKey)}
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

      <Pressable
        accessibilityRole="button"
        onPress={() => router.push("/(auth)/forgot-password")}
        style={styles.registerLink}
      >
        <Text style={[styles.registerAction, { color: colors.primary }]}>
          {language === "id" ? "Lupa kata sandi?" : "Forgot password?"}
        </Text>
      </Pressable>

      {role === "STUDENT" ? (
        <Pressable
          accessibilityRole="link"
          onPress={() => router.push("/(auth)/register")}
          style={styles.registerLink}
        >
          <Text style={[styles.registerText, { color: colors.textMuted }]}>
            {t("newToApp")}{" "}
            <Text style={[styles.registerAction, { color: colors.primary }]}>
              {t("createAccount")}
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
            {t("noAdminYet")}{" "}
            <Text style={[styles.registerAction, { color: colors.primary }]}>
              {t("setupFirstAdmin")}
            </Text>
          </Text>
        </Pressable>
      ) : canSetupAdmin === false ? (
        <Text style={[styles.adminHint, { color: colors.textMuted }]}>
          {t("adminHint")}
        </Text>
      ) : null}

      <AppVersionFooter />

      <Modal
        visible={languageMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLanguageMenuOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setLanguageMenuOpen(false)}
        >
          <View
            style={[
              styles.modalCard,
              Shadows.card,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              {t("languageTitle")}
            </Text>
            <View style={styles.langList}>
              {languageOptions.map((option) => {
                const selected = option.id === language;
                return (
                  <Pressable
                    key={option.id}
                    accessibilityRole="radio"
                    accessibilityLabel={`Language ${option.englishLabel}`}
                    accessibilityState={{ checked: selected }}
                    onPress={() => {
                      setLanguage(option.id);
                      setLanguageMenuOpen(false);
                    }}
                    style={[
                      styles.langOption,
                      {
                        backgroundColor: selected
                          ? colors.primarySurface
                          : colors.surfaceMuted,
                        borderColor: selected ? colors.primary : colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.langOptionLabel,
                        { color: selected ? colors.primary : colors.text },
                      ]}
                    >
                      {option.nativeLabel}
                    </Text>
                    <Text
                      style={[
                        styles.langOptionCode,
                        { color: selected ? colors.primary : colors.textMuted },
                      ]}
                    >
                      {option.id.toUpperCase()}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Pressable>
      </Modal>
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
  topRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  langPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  langPillText: {
    ...Typography.label,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "center",
    alignItems: "center",
    padding: Spacing.xl,
  },
  modalCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  modalTitle: {
    ...Typography.title,
  },
  langList: {
    gap: Spacing.sm,
  },
  langOption: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  langOptionLabel: {
    ...Typography.label,
  },
  langOptionCode: {
    ...Typography.overline,
    fontSize: 10,
  },
});
