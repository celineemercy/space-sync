export const LightColors = {
  background: "#F6F8FA",
  surface: "#FFFFFF",
  surfaceMuted: "#EEF2F6",
  primary: "#2563EB",
  primaryPressed: "#1D4ED8",
  primarySurface: "#EFF6FF",
  primaryBorder: "#BFDBFE",
  accent: "#4F46E5",
  accentSurface: "#EEF2FF",
  text: "#1F2328",
  textSecondary: "#424A53",
  textMuted: "#59636E",
  border: "#D0D7DE",
  borderStrong: "#AFB8C1",
  success: "#059669",
  successSurface: "#ECFDF5",
  successBorder: "#A7F3D0",
  warning: "#B45309",
  warningSurface: "#FFFBEB",
  warningBorder: "#FDE68A",
  danger: "#CF222E",
  dangerSurface: "#FFEBE9",
  dangerBorder: "#FFCECB",
  neutral: "#424A53",
  neutralSurface: "#EEF2F6",
} as const;

export const DarkColors = {
  background: "#0D1117",
  surface: "#161B22",
  surfaceMuted: "#1F242C",
  primary: "#2F81F7",
  primaryPressed: "#1F6FEB",
  primarySurface: "#121D2F",
  primaryBorder: "#1F4B8E",
  accent: "#818CF8",
  accentSurface: "#191A2E",
  text: "#E6EDF3",
  textSecondary: "#B1BAC4",
  textMuted: "#8B949E",
  border: "#2D333B",
  borderStrong: "#444C56",
  success: "#3FB950",
  successSurface: "#0F2417",
  successBorder: "#1F5130",
  warning: "#D29922",
  warningSurface: "#271D0B",
  warningBorder: "#5C4312",
  danger: "#F85149",
  dangerSurface: "#2A1315",
  dangerBorder: "#6E2428",
  neutral: "#B1BAC4",
  neutralSurface: "#1F242C",
} as const;

export type ThemeColors = {
  [K in keyof typeof LightColors]: string;
};

export type ThemeMode = "system" | "light" | "dark";

export const Colors = LightColors;

export const Shadows = {
  card: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  subtle: {
    shadowColor: "#0F172A",
    shadowOpacity: 0.03,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
} as const;

export const Radius = { sm: 8, md: 12, lg: 16, pill: 999 } as const;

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
    fontFamily: Fonts.extraBold,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -0.6,
  },
  headline: {
    fontFamily: Fonts.bold,
    fontSize: 22,
    lineHeight: 28,
    letterSpacing: -0.4,
  },
  title: {
    fontFamily: Fonts.bold,
    fontSize: 17,
    lineHeight: 23,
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
    lineHeight: 15,
    letterSpacing: 0.8,
  },
} as const;
