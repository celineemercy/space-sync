import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useColorScheme } from "react-native";
import {
  DarkColors,
  LightColors,
  type ThemeColors,
  type ThemeMode,
} from "@/constants/theme";
import { getPreference, setPreference } from "@/storage/database";

const THEME_PREF_KEY = "theme-mode";

type ThemeContextValue = {
  mode: ThemeMode;
  resolvedScheme: "light" | "dark";
  colors: ThemeColors;
  setMode: (next: ThemeMode) => void;
};

const defaultContextValue: ThemeContextValue = {
  mode: "system",
  resolvedScheme: "light",
  colors: LightColors,
  setMode: () => undefined,
};

const ThemeContext = createContext<ThemeContextValue>(defaultContextValue);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>("system");

  useEffect(() => {
    let active = true;
    void getPreference(THEME_PREF_KEY).then((stored) => {
      if (!active) return;
      if (stored === "light" || stored === "dark" || stored === "system") {
        setModeState(stored);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void setPreference(THEME_PREF_KEY, next);
  }, []);

  const resolvedScheme: "light" | "dark" =
    mode === "system" ? (systemScheme === "dark" ? "dark" : "light") : mode;

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      resolvedScheme,
      colors: resolvedScheme === "dark" ? DarkColors : LightColors,
      setMode,
    }),
    [mode, resolvedScheme, setMode],
  );

  return (
    <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
