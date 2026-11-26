import { createGeminiRealtimeClientSecret } from "../functions/providers/realtime/gemini.js";

const apiKey = String(process.env.GEMINI_API_KEY ?? "").trim();
if (!apiKey) {
  console.error("GEMINI_API_KEY is required for the live Gemini handshake smoke test.");
  process.exit(2);
}

const secret = await createGeminiRealtimeClientSecret(apiKey, {
  realtimeModel: process.env.GEMINI_REALTIME_MODEL || "gemini-3.1-flash-live-preview",
  realtimeVoice: process.env.GEMINI_REALTIME_VOICE || "Aoede",
});

const endpoint = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(secret.clientSecret)}`;
const ws = new WebSocket(endpoint);

const result = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => {
    try { ws.close(); } catch {}
    reject(new Error("Gemini Live setupComplete timed out."));
  }, 15_000);

  ws.addEventListener("open", () => {
    ws.send(JSON.stringify({
      setup: {
        model: `models/${secret.model}`,
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: secret.voice } },
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        sessionResumption: {},
      },
    }));
  });

  ws.addEventListener("message", async (event) => {
    let raw = event.data;
    if (raw instanceof Blob) raw = await raw.text();
    else if (raw instanceof ArrayBuffer) raw = new TextDecoder().decode(raw);
    else if (ArrayBuffer.isView(raw)) raw = new TextDecoder().decode(raw);
    let message;
    try { message = JSON.parse(String(raw)); } catch { return; }
    if (message?.setupComplete !== undefined) {
      clearTimeout(timer);
      resolve({ model: secret.model, voice: secret.voice });
      try { ws.close(); } catch {}
    }
  });

  ws.addEventListener("error", () => {
    clearTimeout(timer);
    reject(new Error("Gemini Live WebSocket handshake failed."));
  });

  ws.addEventListener("close", () => {
    // If setupComplete resolved first, closing is expected.
  });
});

console.log("Gemini Live constrained setup smoke test: PASS", result);
