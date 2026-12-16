import Ionicons from "@expo/vector-icons/Ionicons";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Radius, Shadows, Spacing, Typography } from "@/constants/theme";
import { useTheme } from "@/providers/theme-provider";

export type ToastTone = "success" | "info" | "error";

type ToastState = {
  id: number;
  message: string;
  tone: ToastTone;
};

type ToastContextValue = {
  showToast: (message: string, tone?: ToastTone) => void;
};

const ToastContext = createContext<ToastContextValue>({
  showToast: () => undefined,
});

const TOAST_DURATION_MS = 3200;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const [toast, setToast] = useState<ToastState | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counterRef = useRef(0);

  const dismiss = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastTone = "success") => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      counterRef.current += 1;
      setToast({ id: counterRef.current, message, tone });
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        setToast(null);
      }, TOAST_DURATION_MS);
    },
    [],
  );

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const value = useMemo(() => ({ showToast }), [showToast]);

  const palette =
    toast?.tone === "error"
      ? {
          bg: colors.dangerSurface,
          border: colors.dangerBorder,
          fg: colors.danger,
          icon: "alert-circle" as const,
        }
      : toast?.tone === "info"
        ? {
            bg: colors.primarySurface,
            border: colors.primaryBorder,
            fg: colors.primary,
            icon: "information-circle" as const,
          }
        : {
            bg: colors.successSurface,
            border: colors.successBorder,
            fg: colors.success,
            icon: "checkmark-circle" as const,
          };

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <View pointerEvents="box-none" style={styles.host}>
          <Pressable
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            onPress={dismiss}
            style={[
              styles.toast,
              Shadows.card,
              {
                backgroundColor: palette.bg,
                borderColor: palette.border,
              },
            ]}
          >
            <Ionicons name={palette.icon} size={18} color={palette.fg} />
            <Text style={[styles.text, { color: palette.fg }]}>
              {toast.message}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    left: Spacing.lg,
    right: Spacing.lg,
    bottom: 84,
    alignItems: "center",
    zIndex: 999,
  },
  toast: {
    width: "100%",
    maxWidth: 480,
    flexDirection: "row",
    alignItems: "center",
    gap: Spacing.sm,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
  },
  text: {
    flex: 1,
    ...Typography.label,
  },
});
