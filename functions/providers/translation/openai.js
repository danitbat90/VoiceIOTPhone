import { createResponse, responseText } from "../../agent/openaiHttp.js";

const TRANSLATION_SCHEMA = {
  type: "object", additionalProperties: false,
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
export async function translateWithOpenAI(apiKey, input) {
  const text = String(input.text ?? "").trim();
  const targetLanguage = cleanLanguage(input.targetLanguage, "en");
  if (!text) throw new Error("Translation input cannot be empty.");
  const sourceHint = input.sourceLanguage ? cleanLanguage(input.sourceLanguage, "und") : "und";
  const model = String(input.model ?? "gpt-5-mini").trim() || "gpt-5-mini";
  const response = await createResponse(apiKey, {
    model,
    instructions: [
      "You are a restaurant message language detector and faithful translator.",
      "Detect the language of ORIGINAL_TEXT. Return a short BCP-47/ISO-style language code.",
      `Translate faithfully into ${targetLanguage} only when the detected language differs from the target language.`,
      "Preserve dish names, numbers, quantities, allergy terms, negation, uncertainty, and proper nouns exactly in meaning.",
      "Do not add explanations, advice, restaurant facts, or inferred content.",
      "If no translation is needed, return ORIGINAL_TEXT unchanged and translationNeeded=false.",
    ].join(" "),
    input: [{ role: "user", content: [{ type: "input_text", text: JSON.stringify({ sourceLanguageHint: sourceHint, targetLanguage, originalText: text }) }] }],
    store: false,
    text: { format: { type: "json_schema", name: "voice_iot_translation", strict: true, schema: TRANSLATION_SCHEMA } },
  });
  const raw = responseText(response);
  if (!raw) throw new Error("Translation provider returned no output.");
  let parsed; try { parsed = JSON.parse(raw); } catch { throw new Error("Translation provider returned invalid structured output."); }
  const detectedLanguage = cleanLanguage(parsed.detectedLanguage, sourceHint === "und" ? "und" : sourceHint);
  return { detectedLanguage, translatedText: String(parsed.translatedText ?? text).trim() || text, translationNeeded: parsed.translationNeeded === true, provider: "OPENAI", model, responseId: String(response?.id ?? "") };
}
