import { generateGeminiContent } from "./geminiHttp.js";

/** Read-aloud model. Chat stays on gemini-3.5-flash-lite. */
export const GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts";

const GEMINI_TTS_VOICES = new Set([
  "Aoede", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Zephyr",
  "Callirrhoe", "Autonoe", "Enceladus", "Iapetus", "Umbriel", "Algieba",
  "Despina", "Erinome", "Algenib",
]);

export function geminiTtsVoice(configured) {
  const voice = String(configured ?? "").trim();
  return GEMINI_TTS_VOICES.has(voice) ? voice : "Aoede";
}

/** Prefer the script of the reply so Hebrew is spoken even when a dish name is in English. */
export function speechLanguageCode(text, fallback = "he") {
  const counts = [
    ["he-IL", (String(text).match(/[\u0590-\u05FF]/g) ?? []).length],
    ["ru-RU", (String(text).match(/[\u0400-\u04FF]/g) ?? []).length],
    ["ar", (String(text).match(/[\u0600-\u06FF]/g) ?? []).length],
    ["en-US", (String(text).match(/[A-Za-z]/g) ?? []).length],
  ].sort((left, right) => right[1] - left[1]);
  if (counts[0][1] > 0) return counts[0][0];
  if (fallback === "en") return "en-US";
  if (fallback === "ru") return "ru-RU";
  if (fallback === "ar") return "ar";
  return "he-IL";
}

export function geminiTtsRequest(text, { voice, languageCode }) {
  return {
    contents: [{
      role: "user",
      parts: [{
        text,
        speechMetadata: { style: "warm and clear, like a restaurant waiter" },
      }],
    }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
        languageCode,
      },
    },
  };
}

function pcmToWav(pcm, sampleRate = 24000) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function geminiTtsWav(response) {
  const parts = response?.candidates?.[0]?.content?.parts;
  const part = Array.isArray(parts)
    ? parts.find((entry) => entry?.inlineData?.data || entry?.inline_data?.data)
    : null;
  const inline = part?.inlineData ?? part?.inline_data;
  const encoded = typeof inline?.data === "string" ? inline.data.replace(/\s/g, "") : "";
  if (!encoded) throw new Error("Gemini TTS returned no audio.");
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length) throw new Error("Gemini TTS returned no audio.");
  const mime = String(inline.mimeType ?? inline.mime_type ?? "");
  const wav = mime.includes("wav") || bytes.subarray(0, 4).toString("ascii") === "RIFF"
    ? bytes
    : pcmToWav(bytes);
  return { mimeType: "audio/wav", audio: wav.toString("base64") };
}

export async function synthesizeGeminiSpeech(apiKey, text, { voice, language } = {}, deps = {}) {
  const spoken = String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 1000);
  if (!spoken) throw new Error("Gemini TTS text is required.");
  const selectedVoice = geminiTtsVoice(voice);
  const languageCode = speechLanguageCode(spoken, language);
  const generate = deps.generate ?? generateGeminiContent;
  const response = await generate(
    apiKey,
    GEMINI_TTS_MODEL,
    geminiTtsRequest(spoken, { voice: selectedVoice, languageCode }),
    { timeoutMs: 25000, retries: 0 },
  );
  return geminiTtsWav(response);
}
