import test from "node:test";
import assert from "node:assert/strict";
import {
  GEMINI_TTS_MODEL,
  geminiTtsRequest,
  geminiTtsVoice,
  geminiTtsWav,
  speechLanguageCode,
  synthesizeGeminiSpeech,
} from "./geminiTts.js";

test("Gemini TTS speaks Hebrew with the restaurant Gemini voice", () => {
  assert.equal(geminiTtsVoice("Kore"), "Kore");
  assert.equal(geminiTtsVoice("marin"), "Aoede");
  assert.equal(speechLanguageCode("יש חומוס היום, וה-steak נגמר"), "he-IL");
  const request = geminiTtsRequest("יש חומוס", { voice: "Aoede", languageCode: "he-IL" });
  assert.equal(request.contents[0].parts[0].text, "יש חומוס");
  assert.equal(request.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Aoede");
  assert.equal(request.generationConfig.speechConfig.languageCode, "he-IL");
  assert.deepEqual(request.generationConfig.responseModalities, ["AUDIO"]);
});

test("Gemini TTS wraps raw PCM as WAV and keeps a WAV payload", () => {
  const pcm = geminiTtsWav({
    candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/l16", data: Buffer.from([1, 2, 3, 4]).toString("base64") } }] } }],
  });
  assert.equal(pcm.mimeType, "audio/wav");
  assert.equal(Buffer.from(pcm.audio, "base64").subarray(0, 4).toString("ascii"), "RIFF");
  const wav = geminiTtsWav({
    candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: Buffer.from("RIFF....").toString("base64") } }] } }],
  });
  assert.equal(Buffer.from(wav.audio, "base64").subarray(0, 4).toString("ascii"), "RIFF");
});

test("Gemini TTS calls flash-lite TTS with the verbatim reply", async () => {
  let seen = null;
  const result = await synthesizeGeminiSpeech("test-key", "  שלום  ", { voice: "marin", language: "he" }, {
    generate: async (apiKey, model, body) => {
      seen = { apiKey, model, body };
      return {
        candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: Buffer.from("RIFFok").toString("base64") } }] } }],
      };
    },
  });
  assert.equal(seen.apiKey, "test-key");
  assert.equal(seen.model, GEMINI_TTS_MODEL);
  assert.equal(seen.body.contents[0].parts[0].text, "שלום");
  assert.equal(seen.body.generationConfig.speechConfig.languageCode, "he-IL");
  assert.equal(seen.body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, "Aoede");
  assert.equal(result.mimeType, "audio/wav");
});
