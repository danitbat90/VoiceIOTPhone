const LOCALIZED_NAME_MAX = 160;

export function languageBaseCode(value) {
  return String(value ?? "").trim().toLowerCase().split(/[-_]/)[0];
}

/** Guest-facing names only. Hebrew stays on `name` and is what the kitchen receives. */
export function sanitizeLocalizedNames(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const names = {};
  for (const [key, raw] of Object.entries(value)) {
    const code = languageBaseCode(key);
    if (!/^[a-z]{2,3}$/.test(code) || code === "he") continue;
    const text = String(raw ?? "").trim();
    if (!text || text.length > LOCALIZED_NAME_MAX) continue;
    names[code] = text;
  }
  return names;
}

export function localizedNameValues(localizedNames) {
  return Object.values(sanitizeLocalizedNames(localizedNames));
}

/** Name shown to the guest. Missing or Hebrew selections fall back to the kitchen name. */
export function menuDisplayName(name, localizedNames, language) {
  const canonical = String(name ?? "").trim();
  const code = languageBaseCode(language);
  if (!code || code === "he") return canonical;
  return sanitizeLocalizedNames(localizedNames)[code] || canonical;
}

export function guestLanguageCode(context) {
  return languageBaseCode(
    context?.session?.currentGuestLanguage
    || context?.session?.language
    || context?.restaurant?.defaultLanguage
    || "he",
  ) || "he";
}

/** Latin script alone cannot distinguish English, Spanish and French. */
export function languageFromGuestText(text, preferred) {
  const value = String(text ?? "");
  if (/[а-яё]/i.test(value)) return "ru";
  if (/\p{Script=Hebrew}/u.test(value)) return "he";
  if (/\p{Script=Arabic}/u.test(value)) return "ar";
  if (/\p{Script=Latin}/u.test(value)) {
    const code = languageBaseCode(preferred);
    return ["es", "fr"].includes(code) ? code : "en";
  }
  return "";
}
