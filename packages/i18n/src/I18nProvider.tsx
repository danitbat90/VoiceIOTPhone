import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  applyDocumentLocale,
  DEFAULT_LOCALE,
  LOCALE_META,
  readStoredLocale,
  writeStoredLocale,
  type Locale,
} from "./locales";
import { MESSAGES, type Messages } from "./messages";

interface I18nValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: Messages;
  dir: "rtl" | "ltr";
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children, fallbackLocale = DEFAULT_LOCALE }: {
  children: ReactNode;
  fallbackLocale?: Locale;
}) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (typeof window === "undefined") return fallbackLocale;
    return readStoredLocale(fallbackLocale);
  });

  useEffect(() => {
    applyDocumentLocale(locale);
    writeStoredLocale(locale);
  }, [locale]);

  const value = useMemo<I18nValue>(() => {
    const t = MESSAGES[locale];
    return {
      locale,
      setLocale: setLocaleState,
      t,
      dir: LOCALE_META[locale].dir,
    };
  }, [locale]);

  return createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error("useI18n must be used within I18nProvider");
  }
  return ctx;
}
