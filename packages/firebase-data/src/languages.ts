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

const LOCALIZED_NAME_MAX = 160;

function languageBaseCode(value: unknown): string {
  return String(value ?? "").trim().toLowerCase().split(/[-_]/)[0] ?? "";
}

/** Guest-facing names only. Hebrew stays on `name` and is what the kitchen receives. */
export function sanitizeLocalizedNames(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const names: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    const code = languageBaseCode(key);
    if (!/^[a-z]{2,3}$/.test(code) || code === "he") continue;
    const text = String(raw ?? "").trim();
    if (!text || text.length > LOCALIZED_NAME_MAX) continue;
    names[code] = text;
  }
  return names;
}

/** Name shown to the guest. Missing or Hebrew selections fall back to the kitchen name. */
export function menuDisplayName(name: unknown, localizedNames: unknown, language: unknown): string {
  const canonical = String(name ?? "").trim();
  const code = languageBaseCode(language);
  if (!code || code === "he") return canonical;
  return sanitizeLocalizedNames(localizedNames)[code] || canonical;
}
