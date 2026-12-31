import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { AppButton } from "@/components/ui/app-button";
import { Spacing, Typography } from "@/constants/theme";
import { logRuntime } from "@/lib/runtime-log";
import { reportClientCrash } from "@/lib/error-telemetry";
import { useTheme } from "@/providers/theme-provider";

function ErrorFallback({ onRetry }: { onRetry: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Text style={[styles.title, { color: colors.text }]}>
        Something went wrong
      </Text>
      <Text style={[styles.body, { color: colors.textMuted }]}>
        An unexpected error occurred while displaying this screen.
      </Text>
      <AppButton label="Try again" onPress={onRetry} />
    </View>
  );
}

type State = { hasError: boolean };

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info?: React.ErrorInfo) {
    /* Error state is rendered safely without exposing internal stack traces. */
    logRuntime("error", "render_error", { name: error.name || "Error" });
    reportClientCrash(error, info?.componentStack ?? undefined);
  }

  render() {
    if (this.state.hasError) {
      return <ErrorFallback onRetry={() => this.setState({ hasError: false })} />;
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: Spacing.xxl,
    gap: Spacing.md,
  },
  title: { ...Typography.title, textAlign: "center" },
  body: {
    ...Typography.body,
    textAlign: "center",
    maxWidth: 360,
  },
});
