const LOCALIZED_NAME_MAX = 160;

export function languageBaseCode(value) {
  return String(value ?? "").trim().toLowerCase().split(/[-_]/)[0];
}

/** Guest-facing names only. Hebrew stays on `name` and is what the kitchen receives. */
export function sanitizeLocalizedNames(value, maxLength = LOCALIZED_NAME_MAX) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const names = {};
  for (const [key, raw] of Object.entries(value)) {
    const code = languageBaseCode(key);
    if (!/^[a-z]{2,3}$/.test(code) || code === "he") continue;
    const text = String(raw ?? "").trim();
    if (!text || text.length > maxLength) continue;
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

const sentenceMarkers = {
  en: /\b(?:i want|i would like|i'd like|can i|could i|what|where|how|please|do you|is there|the|with|would you|have|want|order)\b/iu,
  es: /\b(?:quiero|quisiera|puedo|podría|tienen|tienes|hay|dónde|cuánto|cuál|qué|como|por favor|me gustaría|para|con|una|los|las|pedir)\b|[¿¡]/iu,
  fr: /\b(?:je|voudrais|veux|puis|avez|vous|est-ce|quel|quelle|combien|avec|dans|pour|les|des|une|s'il|svp|commander)\b|[çœ]/iu,
};

export function languageFromGuestText(text, preferred) {
  const value = String(text ?? "").normalize("NFC").replaceAll("’", "'");
  const code = languageBaseCode(preferred);
  const words = value.match(/\p{L}+/gu) ?? [];
  const counts = { he: 0, ar: 0, ru: 0, latin: 0 };
  for (const word of words) {
    if (/\p{Script=Hebrew}/u.test(word)) counts.he++;
    else if (/\p{Script=Arabic}/u.test(word)) counts.ar++;
    else if (/\p{Script=Cyrillic}/u.test(word)) counts.ru++;
    else if (/\p{Script=Latin}/u.test(word)) counts.latin++;
  }
  const ranked = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  if (!counts[ranked[0]]) return "";
  const latinPreferred = ["en", "es", "fr"].includes(code);
  const preferredScript = latinPreferred ? "latin" : code;
  const script = counts[preferredScript] === counts[ranked[0]] ? preferredScript : ranked[0];
  if (script !== "latin") return script;
  if (counts.latin >= 2) {
    const matches = Object.keys(sentenceMarkers).filter(lang => sentenceMarkers[lang].test(value));
    if (matches.length === 1) return matches[0];
  }
  return latinPreferred ? code : "en";
}
