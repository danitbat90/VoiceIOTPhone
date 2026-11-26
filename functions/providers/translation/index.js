import { translateWithGemini } from "./gemini.js";
import { translateWithOpenAI } from "./openai.js";

function normalizedLanguage(value) {
  return String(value ?? "").trim().toLowerCase().replace(/_/g, "-");
}

export function sameBaseLanguage(left, right) {
  const a = normalizedLanguage(left).split("-")[0];
  const b = normalizedLanguage(right).split("-")[0];
  return Boolean(a && b && a !== "und" && b !== "und" && a === b);
}

/**
 * Detect scripts that are unambiguous enough to avoid an LLM round-trip.
 * This product supports Hebrew, English, and Russian. Latin letters therefore
 * map to English — the only Latin guest language in the supported set.
 * Voice transcripts can still provide originalLanguage directly.
 */
export function detectLanguageFromScript(text) {
  const value = String(text ?? "");
  if (!value.trim()) return null;
  if (/\p{Script=Hebrew}/u.test(value)) return "he";
  if (/\p{Script=Cyrillic}/u.test(value)) return "ru";
  if (/\p{Script=Arabic}/u.test(value)) return "ar";
  if (/\p{Script=Latin}/u.test(value)) return "en";
  return null;
}

export async function translateText(config, secrets, input) {
  const provider = String(config?.translationProvider ?? "OPENAI").toUpperCase();
  if (provider === "NONE") {
    return { detectedLanguage: String(input.sourceLanguage ?? "und"), translatedText: String(input.text ?? ""), translationNeeded: false, provider: "NONE", model: "", responseId: "" };
  }
  if (provider === "OPENAI") {
    const apiKey = typeof secrets === "string" ? secrets : String(secrets?.openAiApiKey ?? "");
    if (!apiKey) throw new Error("OPENAI_API_KEY is required for OpenAI translation.");
    return translateWithOpenAI(apiKey, { ...input, model: config?.translationModel ?? "gpt-5-mini" });
  }
  if (provider === "GEMINI") {
    const apiKey = typeof secrets === "string" ? "" : String(secrets?.geminiApiKey ?? "");
    if (!apiKey) throw new Error("GEMINI_API_KEY is required for Gemini translation.");
    return translateWithGemini(apiKey, { ...input, model: config?.translationModel ?? "gemini-3.5-flash-lite" });
  }
  throw new Error(`Translation provider ${provider} has no installed adapter.`);
}
