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
  TRANSLATIONS,
  type AppLanguage,
  type TranslationKey,
} from "@/i18n/translations";
import { getPreference, setPreference } from "@/storage/database";

const LANGUAGE_PREF_KEY = "app-language";

type TranslateParams = Record<string, string | number>;

function format(
  dict: Record<TranslationKey, string>,
  key: TranslationKey,
  params?: TranslateParams,
): string {
  let text = dict[key] ?? en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

type LanguageContextValue = {
  language: AppLanguage;
  setLanguage: (next: AppLanguage) => void;
  t: (key: TranslationKey, params?: TranslateParams) => string;
};

const defaultContextValue: LanguageContextValue = {
  language: "en",
  setLanguage: () => undefined,
  t: (key, params) => format(en, key, params),
};

const LanguageContext =
  createContext<LanguageContextValue>(defaultContextValue);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<AppLanguage>("id");

  useEffect(() => {
    let active = true;
    void getPreference(LANGUAGE_PREF_KEY).then((stored) => {
      if (active && isAppLanguage(stored)) {
        setLanguageState(stored);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const setLanguage = useCallback((next: AppLanguage) => {
    setLanguageState(next);
    void setPreference(LANGUAGE_PREF_KEY, next);
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: TranslateParams) =>
      format(TRANSLATIONS[language], key, params),
    [language],
  );

  const value = useMemo<LanguageContextValue>(
    () => ({ language, setLanguage, t }),
    [language, setLanguage, t],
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
