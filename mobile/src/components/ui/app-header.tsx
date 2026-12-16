import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Radius, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

type Props = {
  title: string;
  description?: string;
  accountLabel?: string;
  actionLabel?: string;
  actionAccessibilityLabel?: string;
  actionIcon?: keyof typeof Ionicons.glyphMap;
  onAction?: () => void;
};

export function AppHeader({
  title,
  description,
  actionLabel,
  actionAccessibilityLabel,
  actionIcon = "log-out-outline",
  onAction,
}: Props) {
  const { colors } = useTheme();

  return (
    <SafeAreaView
      edges={["top"]}
      style={[
        styles.safeArea,
        { backgroundColor: colors.surface, borderBottomColor: colors.border },
      ]}
    >
      <View style={[styles.header, { backgroundColor: colors.surface }]}>
        <View style={styles.titleBlock}>
          <Text numberOfLines={1} style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>
          {description ? (
            <Text
              numberOfLines={1}
              style={[styles.description, { color: colors.textMuted }]}
            >
              {description}
            </Text>
          ) : null}
        </View>
        {actionLabel && onAction ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={actionAccessibilityLabel ?? actionLabel}
            onPress={onAction}
            style={({ pressed }) => [
              styles.action,
              {
                backgroundColor: colors.primarySurface,
                borderColor: colors.primaryBorder,
              },
              pressed && styles.actionPressed,
            ]}
          >
            <Ionicons name={actionIcon} color={colors.primary} size={17} />
            <Text style={[styles.actionLabel, { color: colors.primary }]}>
              {actionLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    borderBottomWidth: 1,
  },
  header: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.md,
    gap: Spacing.md,
  },
  titleBlock: { flex: 1, gap: 2 },
  title: { ...Typography.headline },
  description: { ...Typography.caption },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.xs,
    minHeight: 40,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  actionPressed: { opacity: 0.78 },
  actionLabel: { ...Typography.label },
});
