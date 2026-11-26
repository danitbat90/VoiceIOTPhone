import { openAIJson } from "../../agent/openaiHttp.js";

export async function createOpenAIRealtimeClientSecret(apiKey, config = {}) {
  const model = String(config.realtimeModel ?? "gpt-realtime").trim() || "gpt-realtime";
  const voice = String(config.realtimeVoice ?? "marin").trim() || "marin";
  const transcriptionModel = String(config.transcriptionModel ?? "gpt-4o-transcribe").trim() || "gpt-4o-transcribe";
  const body = await openAIJson(apiKey, "/realtime/client_secrets", {
    method: "POST",
    body: JSON.stringify({
      session: {
        type: "realtime", model, output_modalities: ["audio"],
        audio: {
          input: {
            transcription: { model: transcriptionModel },
            noise_reduction: { type: "far_field" },
            turn_detection: { type: "semantic_vad", create_response: false, interrupt_response: true },
          },
          output: { voice },
        },
        instructions: "Voice presentation layer only. Do not answer restaurant questions or perform business actions from model memory.",
      },
    }),
  });
  const clientSecret = String(body?.value ?? body?.client_secret?.value ?? body?.client_secret ?? "").trim();
  if (!clientSecret) throw new Error("OpenAI did not return a Realtime client secret.");
  return { clientSecret, expiresAt: Number(body?.expires_at ?? body?.client_secret?.expires_at ?? 0) || null, model, voice, transcriptionModel };
}
