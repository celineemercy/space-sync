import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Radius, Shadows, Spacing } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

function SkeletonBlock({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const [opacity] = useState(() => new Animated.Value(0.55));

  useEffect(() => {
    let active = true;
    let animation: Animated.CompositeAnimation | null = null;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (!active || reduced) return;
        animation = Animated.loop(
          Animated.sequence([
            Animated.timing(opacity, {
              toValue: 1,
              duration: 700,
              useNativeDriver: true,
            }),
            Animated.timing(opacity, {
              toValue: 0.45,
              duration: 700,
              useNativeDriver: true,
            }),
          ]),
        );
        animation.start();
      })
      .catch(() => undefined);
    return () => {
      active = false;
      animation?.stop();
    };
  }, [opacity]);

  return (
    <Animated.View
      style={[
        styles.block,
        { backgroundColor: colors.surfaceMuted, opacity },
        style,
      ]}
    />
  );
}

export function RoomCardSkeletonList({
  count = 3,
  label = "Loading campus rooms...",
}: {
  count?: number;
  label?: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      accessibilityRole="progressbar"
      testID="loading-state"
      style={styles.list}
    >
      {Array.from({ length: count }).map((_, index) => (
        <View
          key={index}
          style={[
            styles.card,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <SkeletonBlock style={styles.media} />
          <View style={styles.body}>
            <View style={styles.row}>
              <SkeletonBlock style={styles.titleLine} />
              <SkeletonBlock style={styles.pill} />
            </View>
            <SkeletonBlock style={styles.subtitleLine} />
            <View style={styles.chipRow}>
              <SkeletonBlock style={styles.chip} />
              <SkeletonBlock style={styles.chip} />
              <SkeletonBlock style={styles.chip} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

export function BookingCardSkeletonList({
  count = 3,
  label = "Loading your reservations...",
}: {
  count?: number;
  label?: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel={label}
      accessibilityLiveRegion="polite"
      accessibilityRole="progressbar"
      testID="loading-state"
      style={styles.list}
    >
      {Array.from({ length: count }).map((_, index) => (
        <View
          key={index}
          style={[
            styles.bookingCard,
            Shadows.card,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.row}>
            <SkeletonBlock style={styles.titleLine} />
            <SkeletonBlock style={styles.pill} />
          </View>
          <SkeletonBlock style={styles.subtitleLine} />
          <SkeletonBlock style={styles.shortLine} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.md },
  block: { borderRadius: Radius.sm },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: "hidden",
  },
  media: { height: 148, borderRadius: 0 },
  body: { padding: Spacing.lg, gap: Spacing.sm },
  bookingCard: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: Spacing.sm,
  },
  titleLine: { height: 18, width: "60%" },
  pill: { height: 22, width: 64, borderRadius: Radius.pill },
  subtitleLine: { height: 14, width: "45%" },
  shortLine: { height: 14, width: "35%" },
  chipRow: { flexDirection: "row", gap: 6, marginTop: 2 },
  chip: { height: 24, width: 68 },
});
