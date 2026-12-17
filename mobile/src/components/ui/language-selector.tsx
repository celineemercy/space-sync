import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { LANGUAGE_OPTIONS } from "@/i18n/translations";
import { useI18n } from "@/providers/language-provider";
import { useTheme } from "@/providers/theme-provider";

export function LanguageSelector() {
  const { language, setLanguage, t } = useI18n();
  const { colors } = useTheme();

  return (
    <View
      style={[
        styles.card,
        Shadows.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <View style={styles.headerRow}>
        <Ionicons name="language-outline" size={18} color={colors.primary} />
        <Text style={[styles.title, { color: colors.text }]}>
          {t("languageTitle")}
        </Text>
      </View>
      <Text style={[styles.subtitle, { color: colors.textMuted }]}>
        {t("languageSubtitle")}
      </Text>
      <View
        style={styles.grid}
        accessibilityRole="radiogroup"
        accessibilityLabel={t("languageTitle")}
      >
        {LANGUAGE_OPTIONS.map((option) => {
          const selected = language === option.id;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={`Language ${option.englishLabel}`}
              accessibilityState={{ checked: selected }}
              onPress={() => setLanguage(option.id)}
              style={[
                styles.chip,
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
                  styles.label,
                  { color: selected ? colors.primary : colors.text },
                ]}
              >
                {option.nativeLabel}
              </Text>
              <Text
                style={[
                  styles.code,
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
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
  },
  title: { ...Typography.title },
  subtitle: { ...Typography.caption },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: Spacing.sm,
    paddingTop: 2,
  },
  chip: {
    minWidth: "30%",
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingVertical: 10,
    borderRadius: Radius.md,
    borderWidth: 1,
  },
  label: { ...Typography.label },
  code: { ...Typography.overline, fontSize: 10 },
});
