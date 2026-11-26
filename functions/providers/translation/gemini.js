import { generateGeminiContent, geminiText } from "../geminiHttp.js";

const TRANSLATION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    detectedLanguage: { type: "string", minLength: 2, maxLength: 20 },
    translatedText: { type: "string", minLength: 1, maxLength: 8000 },
    translationNeeded: { type: "boolean" },
  },
  required: ["detectedLanguage", "translatedText", "translationNeeded"],
};

function cleanLanguage(value, fallback = "und") {
  const text = String(value ?? "").trim().toLowerCase().replace(/_/g, "-");
  return /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(text) ? text : fallback;
}

export async function translateWithGemini(apiKey, input) {
  const text = String(input.text ?? "").trim();
  if (!text) throw new Error("Translation input cannot be empty.");
  const targetLanguage = cleanLanguage(input.targetLanguage, "en");
  const sourceHint = input.sourceLanguage ? cleanLanguage(input.sourceLanguage, "und") : "und";
  const model = String(input.model ?? "gemini-3.5-flash-lite").trim() || "gemini-3.5-flash-lite";
  const response = await generateGeminiContent(apiKey, model, {
    systemInstruction: {
      parts: [{ text: [
        "You are a restaurant message language detector and faithful translator.",
        "Detect the language of ORIGINAL_TEXT and return a short BCP-47/ISO-style language code.",
        `Translate faithfully into ${targetLanguage} only when the detected language differs from the target language.`,
        "Preserve dish names, numbers, quantities, allergy terms, negation, uncertainty, and proper nouns exactly in meaning.",
        "Do not add explanations, advice, restaurant facts, or inferred content.",
        "If no translation is needed, return ORIGINAL_TEXT unchanged and translationNeeded=false.",
      ].join(" ") }] },
    contents: [{ role: "user", parts: [{ text: JSON.stringify({ sourceLanguageHint: sourceHint, targetLanguage, originalText: text }) }] }],
    generationConfig: {
      temperature: 0,
      responseMimeType: "application/json",
      responseJsonSchema: TRANSLATION_SCHEMA,
    },
  });
  const raw = geminiText(response);
  if (!raw) throw new Error("Gemini translation returned no output.");
  let parsed;
  try { parsed = JSON.parse(raw); } catch { throw new Error("Gemini translation returned invalid structured output."); }
  const detectedLanguage = cleanLanguage(parsed.detectedLanguage, sourceHint === "und" ? "und" : sourceHint);
  return {
    detectedLanguage,
    translatedText: String(parsed.translatedText ?? text).trim() || text,
    translationNeeded: parsed.translationNeeded === true,
    provider: "GEMINI",
    model,
    responseId: String(response?.responseId ?? response?.id ?? ""),
  };
}
