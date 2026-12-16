export const LightColors = {
  background: "#F8FAFC",
  surface: "#FFFFFF",
  surfaceMuted: "#F1F5F9",
  primary: "#2563EB",
  primaryPressed: "#1D4ED8",
  primarySurface: "#EFF6FF",
  primaryBorder: "#BFDBFE",
  accent: "#4F46E5",
  accentSurface: "#EEF2FF",
  text: "#0F172A",
  textSecondary: "#334155",
  textMuted: "#64748B",
  border: "#E2E8F0",
  borderStrong: "#CBD5E1",
  success: "#059669",
  successSurface: "#ECFDF5",
  successBorder: "#A7F3D0",
  warning: "#B45309",
  warningSurface: "#FFFBEB",
  warningBorder: "#FDE68A",
  danger: "#DC2626",
  dangerSurface: "#FEF2F2",
  dangerBorder: "#FECACA",
  neutral: "#475569",
  neutralSurface: "#F1F5F9",
} as const;

export const DarkColors = {
  background: "#0B1120",
  surface: "#111A2E",
  surfaceMuted: "#1A253C",
  primary: "#3B82F6",
  primaryPressed: "#2563EB",
  primarySurface: "#172554",
  primaryBorder: "#1E40AF",
  accent: "#818CF8",
  accentSurface: "#1E1B4B",
  text: "#F8FAFC",
  textSecondary: "#CBD5E1",
  textMuted: "#94A3B8",
  border: "#1E293B",
  borderStrong: "#334155",
  success: "#34D399",
  successSurface: "#064E3B",
  successBorder: "#065F46",
  warning: "#FBBF24",
  warningSurface: "#451A03",
  warningBorder: "#78350F",
  danger: "#F87171",
  dangerSurface: "#450A0A",
  dangerBorder: "#7F1D1D",
  neutral: "#CBD5E1",
  neutralSurface: "#1E293B",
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
