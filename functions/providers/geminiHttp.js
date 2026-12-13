const BASE = "https://generativelanguage.googleapis.com/v1beta";

function isTransientGeminiFailure(status, message) {
  if (status === 429 || status === 503 || status === 500) return true;
  const text = String(message ?? "").toLowerCase();
  return text.includes("high demand")
    || text.includes("try again later")
    || text.includes("resource exhausted")
    || text.includes("unavailable")
    || text.includes("quota")
    || text.includes("rate limit");
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function geminiJson(apiKey, path, init = {}, timeoutMs = 45000, { retries = 2 } = {}) {
  if (!apiKey) throw new Error("GEMINI_API_KEY is required.");
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`${BASE}${path}`, {
        ...init,
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
          ...(init.headers ?? {}),
        },
        signal: controller.signal,
      });
      const text = await response.text();
      let body = {};
      try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
      if (!response.ok) {
        const message = body?.error?.message ?? body?.message ?? `Gemini API request failed (${response.status}).`;
        const error = new Error(String(message));
        error.status = response.status;
        if (attempt < retries && isTransientGeminiFailure(response.status, message)) {
          lastError = error;
          await sleep(400 * (2 ** attempt));
          continue;
        }
        throw error;
      }
      return body;
    } catch (error) {
      if (error?.name === "AbortError") {
        lastError = new Error("Gemini API request timed out.");
      } else {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
      const status = Number(lastError.status ?? 0);
      if (attempt < retries && (error?.name === "AbortError" || isTransientGeminiFailure(status, lastError.message))) {
        await sleep(400 * (2 ** attempt));
        continue;
      }
      throw lastError;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error("Gemini API request failed.");
}

export async function generateGeminiContent(apiKey, model, body, { timeoutMs = 45000, retries = 2 } = {}) {
  const cleanModel = String(model ?? "").replace(/^models\//, "").trim();
  if (!cleanModel) throw new Error("Gemini model is required.");
  return geminiJson(apiKey, `/models/${encodeURIComponent(cleanModel)}:generateContent`, {
    method: "POST",
    body: JSON.stringify(body),
  }, timeoutMs, { retries });
}

/** Incremental SSE parser for Gemini `streamGenerateContent?alt=sse`. */
export function createGeminiSseParser() {
  let buffer = "";
  return {
    push(chunkText) {
      buffer += String(chunkText ?? "");
      const events = [];
      while (true) {
        const normalized = buffer.replace(/\r\n/g, "\n");
        if (normalized !== buffer) buffer = normalized;
        const boundary = buffer.indexOf("\n\n");
        if (boundary < 0) break;
        const rawEvent = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = rawEvent
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).replace(/^ /, ""))
          .join("\n");
        if (!data) continue;
        if (data === "[DONE]") {
          events.push({ done: true });
          continue;
        }
        try {
          events.push({ json: JSON.parse(data) });
        } catch {
          const error = new Error("Malformed Gemini SSE JSON.");
          error.code = "malformed-sse";
          events.push({ error });
        }
      }
      return events;
    },
    flush() {
      const trailing = buffer.trim();
      buffer = "";
      if (!trailing) return [];
      // A final event may arrive without the trailing blank line.
      return this.push(`${trailing}\n\n`);
    },
  };
}

export function geminiFinishReason(event) {
  const reason = event?.candidates?.[0]?.finishReason ?? event?.candidates?.[0]?.finish_reason;
  return typeof reason === "string" ? reason : null;
}

const FAILED_FINISH = new Set([
  "SAFETY",
  "RECITATION",
  "LANGUAGE",
  "BLOCKLIST",
  "PROHIBITED_CONTENT",
  "SPII",
  "IMAGE_SAFETY",
  "IMAGE_PROHIBITED_CONTENT",
  "OTHER",
]);

export function isSuccessfulGeminiFinish(finishReason) {
  if (!finishReason) return true;
  const reason = String(finishReason).toUpperCase();
  if (FAILED_FINISH.has(reason)) return false;
  return reason === "STOP"
    || reason === "MAX_TOKENS"
    || reason === "FINISH_REASON_UNSPECIFIED"
    || reason === "UNSPECIFIED";
}

export function isGeminiPcmMime(mimeType) {
  const mime = String(mimeType ?? "").toLowerCase();
  if (!mime) return true;
  return mime.includes("audio/l16")
    || mime.includes("audio/pcm")
    || mime.includes("audio_l16")
    || mime === "audio/l16"
    || mime.includes("l16");
}

/**
 * Extract PCM audio payloads from one streamed GenerateContentResponse.
 * Rejects non-PCM MIME types. Returns empty when the event has no audio part.
 */
export function geminiStreamAudioParts(event) {
  if (event?.error) {
    const message = event.error?.message ?? event.message ?? "Gemini stream error.";
    const error = new Error(String(message));
    error.status = event.error?.code ?? event.error?.status;
    throw error;
  }
  const parts = event?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return [];
  const audioParts = [];
  for (const part of parts) {
    const inline = part?.inlineData ?? part?.inline_data;
    if (!inline) continue;
    const encoded = typeof inline.data === "string" ? inline.data.replace(/\s/g, "") : "";
    if (!encoded) continue;
    const mimeType = String(inline.mimeType ?? inline.mime_type ?? "");
    if (mimeType && !isGeminiPcmMime(mimeType)) {
      const error = new Error(`Gemini stream returned unsupported audio MIME type: ${mimeType}`);
      error.code = "unsupported-audio-mime";
      throw error;
    }
    const bytes = Buffer.from(encoded, "base64");
    if (!bytes.length) continue;
    if (bytes.subarray(0, 4).toString("ascii") === "RIFF") {
      const error = new Error("Gemini stream returned WAV audio; expected raw PCM chunks.");
      error.code = "unexpected-wav-chunk";
      throw error;
    }
    audioParts.push({
      mimeType: mimeType || "audio/l16",
      sampleRate: 24000,
      bytes,
    });
  }
  return audioParts;
}

function linkAbortSignals(timeoutMs, outerSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Gemini API request timed out.")), timeoutMs);
  const onOuterAbort = () => controller.abort(outerSignal?.reason);
  if (outerSignal) {
    if (outerSignal.aborted) onOuterAbort();
    else outerSignal.addEventListener("abort", onOuterAbort, { once: true });
  }
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener("abort", onOuterAbort);
    },
  };
}

/** Stream parsed GenerateContentResponse JSON objects from Gemini SSE. */
export async function* streamGenerateGeminiContent(apiKey, model, body, {
  timeoutMs = 25000,
  signal,
  fetchImpl = fetch,
} = {}) {
  if (!apiKey) throw new Error("GEMINI_API_KEY is required.");
  const cleanModel = String(model ?? "").replace(/^models\//, "").trim();
  if (!cleanModel) throw new Error("Gemini model is required.");
  const linked = linkAbortSignals(timeoutMs, signal);
  try {
    const response = await fetchImpl(
      `${BASE}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
          Accept: "text/event-stream",
        },
        body: JSON.stringify(body),
        signal: linked.signal,
      },
    );
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      let message = `Gemini API request failed (${response.status}).`;
      try {
        const parsed = text ? JSON.parse(text) : {};
        message = parsed?.error?.message ?? parsed?.message ?? message;
      } catch {
        if (text) message = text.slice(0, 300);
      }
      const error = new Error(String(message));
      error.status = response.status;
      throw error;
    }
    if (!response.body || typeof response.body.getReader !== "function") {
      throw new Error("Gemini stream response body is not readable.");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = createGeminiSseParser();
    let lastFinish = null;
    while (true) {
      const { done, value } = await reader.read();
      const piece = done ? parser.flush() : parser.push(decoder.decode(value, { stream: !done }));
      for (const event of piece) {
        if (event.error) throw event.error;
        if (event.done) continue;
        const json = event.json;
        if (!json || typeof json !== "object") continue;
        const finish = geminiFinishReason(json);
        if (finish) lastFinish = finish;
        yield json;
      }
      if (done) break;
    }
    if (lastFinish && !isSuccessfulGeminiFinish(lastFinish)) {
      const error = new Error(`Gemini stream finished unsuccessfully (${lastFinish}).`);
      error.code = "unsuccessful-finish";
      error.finishReason = lastFinish;
      throw error;
    }
  } catch (error) {
    if (error?.name === "AbortError") {
      const aborted = new Error(signal?.aborted ? "Gemini stream aborted." : "Gemini API request timed out.");
      aborted.name = "AbortError";
      aborted.cause = error;
      throw aborted;
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    linked.dispose();
  }
}

export function geminiCandidateContent(response) {
  return response?.candidates?.[0]?.content ?? null;
}

export function geminiFunctionCalls(response) {
  const parts = geminiCandidateContent(response)?.parts;
  if (!Array.isArray(parts)) return [];
  return parts.map((part) => part?.functionCall).filter(Boolean);
}

export function geminiText(response) {
  const parts = geminiCandidateContent(response)?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.map((part) => typeof part?.text === "string" ? part.text : "").join("").trim();
}
