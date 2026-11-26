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
