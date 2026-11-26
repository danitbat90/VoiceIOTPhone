/** Map common language labels to ISO 639-1/639-2 base codes used by Live voice. */
const LANGUAGE_ALIASES: Record<string, string> = {
  he: "he",
  heb: "he",
  hebrew: "he",
  ivrit: "he",
  עברית: "he",
  en: "en",
  eng: "en",
  english: "en",
  anglais: "en",
  אנגלית: "en",
  fr: "fr",
  fra: "fr",
  fre: "fr",
  french: "fr",
  francais: "fr",
  français: "fr",
  צרפתית: "fr",
  ru: "ru",
  rus: "ru",
  russian: "ru",
  russe: "ru",
  русски: "ru",
  русский: "ru",
  רוסית: "ru",
  ar: "ar",
  ara: "ar",
  arabic: "ar",
  arabe: "ar",
  ערבית: "ar",
  es: "es",
  spa: "es",
  spanish: "es",
  espanol: "es",
  español: "es",
  de: "de",
  deu: "de",
  ger: "de",
  german: "de",
  deutsch: "de",
};

/**
 * Normalize restaurant / session / device language input to a base ISO code.
 * Accepts codes (`fr`) and common labels (`French`, `צרפתית`). Invalid input
 * falls back to `fallback` (default Hebrew).
 */
export function normalizeGuestLanguageCode(
  value: unknown,
  fallback = "he",
): string {
  const raw = String(value ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (!raw) return fallback;
  const aliased = LANGUAGE_ALIASES[raw] ?? LANGUAGE_ALIASES[raw.split("-")[0] ?? ""];
  if (aliased) return aliased;
  const code = raw.split("-")[0] ?? "";
  return /^[a-z]{2,3}$/.test(code) ? code : fallback;
}

export function normalizeSupportedLanguageCodes(
  values: unknown,
  fallbackDefault = "he",
): string[] {
  const list = Array.isArray(values)
    ? values.map((value) => normalizeGuestLanguageCode(value, "")).filter(Boolean)
    : [];
  const unique = [...new Set(list)];
  return unique.length ? unique : [fallbackDefault];
}
