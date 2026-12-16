import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
} from "react-native";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

type Props = PressableProps & {
  label: string;
  loading?: boolean;
  loadingLabel?: string;
  variant?: "primary" | "secondary" | "danger";
  size?: "md" | "sm";
};

export function AppButton({
  label,
  loading,
  loadingLabel,
  variant = "primary",
  size = "md",
  disabled,
  style,
  accessibilityLabel,
  ...props
}: Props) {
  const { colors } = useTheme();
  const isDisabled = disabled || loading;

  const variantContainer =
    variant === "primary"
      ? { backgroundColor: colors.primary, borderColor: colors.primary }
      : variant === "danger"
        ? {
            backgroundColor: colors.dangerSurface,
            borderColor: colors.dangerBorder,
          }
        : {
            backgroundColor: colors.surface,
            borderColor: colors.borderStrong,
          };

  const labelColor =
    variant === "primary"
      ? "#FFFFFF"
      : variant === "danger"
        ? colors.danger
        : colors.text;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        size === "sm" && styles.small,
        variantContainer,
        variant === "primary" && Shadows.subtle,
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
        typeof style === "function" ? style({ pressed }) : style,
      ]}
      {...props}
    >
      {loading ? (
        <ActivityIndicator
          color={
            variant === "primary"
              ? "#FFFFFF"
              : variant === "danger"
                ? colors.danger
                : colors.primary
          }
          size="small"
          style={styles.spinner}
        />
      ) : null}
      <Text
        accessibilityLiveRegion="polite"
        numberOfLines={1}
        style={[
          styles.label,
          size === "sm" && styles.smallLabel,
          { color: labelColor },
        ]}
      >
        {loading ? (loadingLabel ?? `${label}...`) : label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 46,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.lg,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    borderWidth: 1,
  },
  small: {
    minHeight: 38,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.sm,
  },
  pressed: { opacity: 0.84 },
  disabled: { opacity: 0.5 },
  spinner: { marginRight: Spacing.sm },
  label: { ...Typography.bodyStrong },
  smallLabel: { ...Typography.label },
});
