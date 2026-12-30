import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  en,
  isAppLanguage,
  LANGUAGE_OPTIONS,
  TRANSLATIONS,
  type AppLanguage,
  type TranslationKey,
} from "@/i18n/translations";
import { getPreference, setPreference } from "@/storage/database";
import { useAuth } from "./auth-provider";

const LEGACY_LANGUAGE_PREF_KEY = "app-language";
const COMMON_LANGUAGE_PREF_KEY = "common-app-language";
const STUDENT_LANGUAGE_PREF_KEY = "student-app-language";
const COMMON_LANGUAGE_OPTIONS = LANGUAGE_OPTIONS.filter(({ id }) =>
  isCommonLanguage(id),
);

function isCommonLanguage(value: unknown): value is "id" | "en" {
  return value === "id" || value === "en";
}

type TranslateParams = Record<string, string | number>;
type LanguageOption = (typeof LANGUAGE_OPTIONS)[number];

function format(
  dict: Record<TranslationKey, string>,
  key: TranslationKey,
  params?: TranslateParams,
): string {
  let text = dict[key] ?? en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, () => String(v));
    }
  }
  return text;
}

type LanguageContextValue = {
  language: AppLanguage;
  languageOptions: readonly LanguageOption[];
  setLanguage: (next: AppLanguage) => void;
  t: (key: TranslationKey, params?: TranslateParams) => string;
};

const defaultContextValue: LanguageContextValue = {
  language: "en",
  languageOptions: COMMON_LANGUAGE_OPTIONS,
  setLanguage: () => undefined,
  t: (key, params) => format(en, key, params),
};

const LanguageContext =
  createContext<LanguageContextValue>(defaultContextValue);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const isStudent = user?.role === "STUDENT";
  const [commonLanguage, setCommonLanguage] = useState<"id" | "en" | null>(null);
  const [studentLanguage, setStudentLanguage] = useState<AppLanguage | null>(null);
  const language = (isStudent ? studentLanguage : null) ?? commonLanguage ?? "id";
  const languageOptions = isStudent ? LANGUAGE_OPTIONS : COMMON_LANGUAGE_OPTIONS;

  useEffect(() => {
    let active = true;
    void Promise.all([
      getPreference(LEGACY_LANGUAGE_PREF_KEY),
      getPreference(COMMON_LANGUAGE_PREF_KEY),
      getPreference(STUDENT_LANGUAGE_PREF_KEY),
    ]).then(([legacy, storedCommon, storedStudent]) => {
      if (!active) return;
      const common = isCommonLanguage(storedCommon) ? storedCommon : legacy;
      if (isCommonLanguage(common)) {
        setCommonLanguage((current) => current ?? common);
      }
      if (isAppLanguage(storedStudent)) {
        setStudentLanguage((current) => current ?? storedStudent);
      } else if (isAppLanguage(legacy)) {
        setStudentLanguage((current) => current ?? legacy);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setLanguage = useCallback(
    (next: AppLanguage) => {
      if (isStudent) {
        setStudentLanguage(next);
        void setPreference(STUDENT_LANGUAGE_PREF_KEY, next);
      } else if (isCommonLanguage(next)) {
        setCommonLanguage(next);
        void setPreference(COMMON_LANGUAGE_PREF_KEY, next);
      }
    },
    [isStudent],
  );

  const t = useCallback(
    (key: TranslationKey, params?: TranslateParams) =>
      format(TRANSLATIONS[language], key, params),
    [language],
  );

  const value = useMemo<LanguageContextValue>(
    () => ({ language, languageOptions, setLanguage, t }),
    [language, languageOptions, setLanguage, t],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useI18n() {
  return useContext(LanguageContext);
}
