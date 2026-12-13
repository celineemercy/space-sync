export const Colors = {
  background: "#F7F5EF",
  surface: "#FFFEFA",
  surfaceMuted: "#EFEDE5",
  primary: "#174F3E",
  primaryPressed: "#103C2F",
  accent: "#AE6C3D",
  text: "#182B25",
  textMuted: "#607169",
  border: "#DDDCD1",
  danger: "#B4232A",
  dangerSurface: "#FDE8E9",
  warning: "#9A3E0A",
  warningSurface: "#FFF0E6",
  successSurface: "#E7F1E9",
  accentSurface: "#F7E9D8",
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const Radius = { sm: 8, md: 12, lg: 18, pill: 999 } as const;

export const Fonts = {
  regular: "Inter_400Regular",
  medium: "Inter_500Medium",
  semiBold: "Inter_600SemiBold",
  bold: "Inter_700Bold",
  extraBold: "Inter_800ExtraBold",
  black: "Inter_900Black",
} as const;

export const Typography = {
  display: {
    fontFamily: Fonts.black,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.8,
  },
  headline: {
    fontFamily: Fonts.extraBold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  title: {
    fontFamily: Fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    letterSpacing: -0.2,
  },
  body: {
    fontFamily: Fonts.regular,
    fontSize: 15,
    lineHeight: 22,
  },
  bodyStrong: {
    fontFamily: Fonts.semiBold,
    fontSize: 15,
    lineHeight: 22,
  },
  label: {
    fontFamily: Fonts.semiBold,
    fontSize: 13,
    lineHeight: 18,
  },
  caption: {
    fontFamily: Fonts.medium,
    fontSize: 12,
    lineHeight: 16,
  },
  overline: {
    fontFamily: Fonts.bold,
    fontSize: 11,
    lineHeight: 16,
    letterSpacing: 1.1,
  },
} as const;
