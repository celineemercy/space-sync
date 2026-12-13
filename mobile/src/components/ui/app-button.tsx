import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
} from "react-native";
import { Colors, Radius, Shadows, Spacing, Typography } from "@/constants/theme";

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
  const isDisabled = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      style={({ pressed }) => [
        styles.base,
        size === "sm" && styles.small,
        styles[variant],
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
                ? Colors.danger
                : Colors.primary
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
          variant === "secondary" && styles.secondaryLabel,
          variant === "danger" && styles.dangerLabel,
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
  primary: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  secondary: {
    backgroundColor: Colors.surface,
    borderColor: Colors.borderStrong,
  },
  danger: {
    backgroundColor: Colors.dangerSurface,
    borderColor: Colors.dangerBorder,
  },
  pressed: { opacity: 0.84 },
  disabled: { opacity: 0.5 },
  spinner: { marginRight: Spacing.sm },
  label: { ...Typography.bodyStrong, color: "#FFFFFF" },
  smallLabel: { ...Typography.label, color: "#FFFFFF" },
  secondaryLabel: { color: Colors.text },
  dangerLabel: { color: Colors.danger },
});
