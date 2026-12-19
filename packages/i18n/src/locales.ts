export const LOCALES = ["he", "en", "ru", "ar", "es", "fr"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "he";

export const STAFF_LOCALES = ["he", "en", "ru", "ar"] as const;

export const LOCALE_META: Record<
  Locale,
  { label: string; nativeLabel: string; dir: "rtl" | "ltr"; htmlLang: string }
> = {
  he: { label: "Hebrew", nativeLabel: "עברית", dir: "rtl", htmlLang: "he" },
  en: { label: "English", nativeLabel: "English", dir: "ltr", htmlLang: "en" },
  ru: { label: "Russian", nativeLabel: "Русский", dir: "ltr", htmlLang: "ru" },
  ar: { label: "Arabic", nativeLabel: "العربية", dir: "rtl", htmlLang: "ar" },
  es: { label: "Spanish", nativeLabel: "Español", dir: "ltr", htmlLang: "es" },
  fr: { label: "French", nativeLabel: "Français", dir: "ltr", htmlLang: "fr" },
};

export const STORAGE_KEY = "voice-iot-locale";

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

export function preferredGuestLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const primary = language.toLowerCase().split(/[-_]/)[0];
    if (isLocale(primary)) return primary;
  }
  return DEFAULT_LOCALE;
}

export function readStoredLocale(fallback: Locale = DEFAULT_LOCALE): Locale {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw && isLocale(raw)) return raw;
  } catch {
    // Ignore private-mode / SSR storage failures.
  }
  return fallback;
}

export function writeStoredLocale(locale: Locale): void {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Ignore private-mode storage failures.
  }
}

export function applyDocumentLocale(locale: Locale): void {
  const meta = LOCALE_META[locale];
  document.documentElement.lang = meta.htmlLang;
  document.documentElement.dir = meta.dir;
}
