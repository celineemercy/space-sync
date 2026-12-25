import { useEffect, useState } from "react";
import { Animated, Easing, Image, StyleSheet, Text, View } from "react-native";
import { DarkColors, Fonts, Spacing } from "@/constants/theme";
import { useI18n } from "@/providers/language-provider";

const SPLASH_LOGO = require("../../assets/images/space-sync-splash.png");

export function BrandSplash({ visible }: { visible: boolean }) {
  const { t } = useI18n();
  const [dismissed, setDismissed] = useState(!visible);
  const [opacity] = useState(() => new Animated.Value(visible ? 1 : 0));
  const [scale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    if (visible) {
      opacity.setValue(1);
      scale.setValue(1);
      return;
    }
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 0,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(scale, {
        toValue: 1.04,
        duration: 320,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    animation.start(({ finished }) => {
      if (finished) setDismissed(true);
    });
    return () => animation.stop();
  }, [opacity, scale, visible]);

  if (!visible && dismissed) return null;

  return (
    <Animated.View
      pointerEvents={visible ? "auto" : "none"}
      style={[styles.overlay, { opacity }]}
    >
      <View style={styles.haloOuter} />
      <View style={styles.haloInner} />
      <Animated.View style={[styles.content, { transform: [{ scale }] }]}>
        <Image
          source={SPLASH_LOGO}
          style={styles.logo}
          resizeMode="contain"
          accessibilityIgnoresInvertColors
        />
        <Text style={styles.title}>space-sync</Text>
        <Text style={styles.subtitle}>{t("splashSubtitle")}</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 100,
    backgroundColor: DarkColors.background,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  haloOuter: {
    position: "absolute",
    width: 420,
    height: 420,
    borderRadius: 210,
    backgroundColor: "rgba(37, 99, 235, 0.10)",
  },
  haloInner: {
    position: "absolute",
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: "rgba(59, 130, 246, 0.14)",
  },
  content: {
    alignItems: "center",
    gap: Spacing.xs,
  },
  logo: {
    width: 200,
    height: 200,
    marginBottom: Spacing.sm,
  },
  title: {
    fontFamily: Fonts.bold,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.5,
    color: DarkColors.text,
  },
  subtitle: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 22,
    color: DarkColors.textMuted,
  },
});
