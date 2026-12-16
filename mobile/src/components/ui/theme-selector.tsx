import Ionicons from "@expo/vector-icons/Ionicons";
import { Pressable, StyleSheet, Text, View } from "react-native";
import {
  Radius,
  Shadows,
  Spacing,
  Typography,
  type ThemeMode,
} from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

const OPTIONS: {
  id: ThemeMode;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { id: "system", label: "System", icon: "phone-portrait-outline" },
  { id: "light", label: "Light", icon: "sunny-outline" },
  { id: "dark", label: "Dark", icon: "moon-outline" },
];

export function ThemeSelector() {
  const { mode, setMode, colors } = useTheme();

  return (
    <View
      style={[
        styles.card,
        Shadows.card,
        { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
    >
      <Text style={[styles.title, { color: colors.text }]}>Appearance</Text>
      <Text style={[styles.subtitle, { color: colors.textMuted }]}>
        Choose light, dark, or match your device theme.
      </Text>
      <View
        style={[styles.bar, { backgroundColor: colors.surfaceMuted }]}
        accessibilityRole="radiogroup"
        accessibilityLabel="App theme"
      >
        {OPTIONS.map((option) => {
          const selected = mode === option.id;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={`Theme ${option.label}`}
              accessibilityState={{ checked: selected }}
              onPress={() => setMode(option.id)}
              style={[
                styles.item,
                selected && [
                  styles.itemActive,
                  Shadows.subtle,
                  { backgroundColor: colors.surface },
                ],
              ]}
            >
              <Ionicons
                name={option.icon}
                size={15}
                color={selected ? colors.primary : colors.textMuted}
              />
              <Text
                style={[
                  styles.label,
                  { color: selected ? colors.primary : colors.textMuted },
                ]}
              >
                {option.label}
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
  title: { ...Typography.title },
  subtitle: { ...Typography.caption },
  bar: {
    flexDirection: "row",
    borderRadius: Radius.md,
    padding: 4,
    gap: 4,
  },
  item: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 38,
    borderRadius: Radius.sm,
  },
  itemActive: {},
  label: { ...Typography.label },
});
