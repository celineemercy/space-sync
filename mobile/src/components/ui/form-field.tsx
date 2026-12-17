import Ionicons from "@expo/vector-icons/Ionicons";
import { useId, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { Radius, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

type Props = TextInputProps & { label: string; error?: string };

export function FormField({
  label,
  error,
  style,
  secureTextEntry,
  multiline,
  ...props
}: Props) {
  const { colors, resolvedScheme } = useTheme();
  const errorId = `${useId()}-error`;
  const [hidden, setHidden] = useState(Boolean(secureTextEntry));
  const showToggle = Boolean(secureTextEntry);

  return (
    <View style={styles.wrapper}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {label.includes("*")
          ? label.split(/(\*)/).map((part, index) =>
              part === "*" ? (
                <Text key={index} style={{ color: colors.danger }}>
                  *
                </Text>
              ) : (
                part
              ),
            )
          : label}
      </Text>
      <View
        style={[
          styles.inputWrap,
          {
            borderColor: error ? colors.danger : colors.borderStrong,
            backgroundColor:
              resolvedScheme === "dark" ? colors.background : colors.surface,
          },
          multiline && styles.multilineWrap,
        ]}
      >
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={error}
          aria-describedby={error ? errorId : undefined}
          aria-invalid={Boolean(error)}
          multiline={multiline}
          placeholderTextColor={colors.textMuted}
          secureTextEntry={showToggle ? hidden : false}
          style={[
            styles.input,
            { color: colors.text },
            multiline && styles.multilineInput,
            style,
          ]}
          {...props}
        />
        {showToggle ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={hidden ? `Show ${label}` : `Hide ${label}`}
            onPress={() => setHidden((prev) => !prev)}
            style={styles.eyeButton}
          >
            <Ionicons
              name={hidden ? "eye-outline" : "eye-off-outline"}
              size={20}
              color={colors.textMuted}
            />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text
          nativeID={errorId}
          accessibilityLiveRegion="polite"
          style={[styles.error, { color: colors.danger }]}
        >
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 6 },
  label: { ...Typography.label },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 46,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
  },
  multilineWrap: {
    alignItems: "flex-start",
    paddingVertical: Spacing.sm,
    minHeight: 88,
  },
  input: {
    flex: 1,
    paddingVertical: Spacing.sm,
    ...Typography.body,
  },
  multilineInput: {
    minHeight: 72,
    textAlignVertical: "top",
  },
  eyeButton: {
    paddingLeft: Spacing.sm,
    paddingVertical: Spacing.xs,
    justifyContent: "center",
    alignItems: "center",
  },
  error: { ...Typography.caption },
});
