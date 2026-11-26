const OPENAI_BASE_URL = "https://api.openai.com/v1";

export class OpenAIHttpError extends Error {
  constructor(message, status = 0, body = null) {
    super(message);
    this.name = "OpenAIHttpError";
    this.status = status;
    this.body = body;
  }
}

function headers(apiKey, extra = {}) {
  return {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

export async function openAIJson(apiKey, path, init = {}, { timeoutMs = 20000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${OPENAI_BASE_URL}${path}`, {
      ...init,
      headers: headers(apiKey, init.headers ?? {}),
      signal: controller.signal,
    });
    const text = await response.text();
    let body = null;
    if (text) {
      try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 2000) }; }
    }
    if (!response.ok) {
      const detail = body?.error?.message || body?.raw || response.statusText;
      throw new OpenAIHttpError(`OpenAI request failed (${response.status}): ${detail}`, response.status, body);
    }
    return body;
  } catch (error) {
    if (error?.name === "AbortError") throw new OpenAIHttpError("OpenAI request timed out.", 0);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function createResponse(apiKey, payload, options = {}) {
  return openAIJson(apiKey, "/responses", {
    method: "POST",
    body: JSON.stringify(payload),
  }, options);
}

export async function searchVectorStore(apiKey, vectorStoreId, payload) {
  return openAIJson(apiKey, `/vector_stores/${encodeURIComponent(vectorStoreId)}/search`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function responseFunctionCalls(response) {
  return Array.isArray(response?.output)
    ? response.output.filter((item) => item?.type === "function_call" && typeof item.name === "string")
    : [];
}

export function responseText(response) {
  if (typeof response?.output_text === "string" && response.output_text.trim()) return response.output_text;
  const chunks = [];
  for (const item of Array.isArray(response?.output) ? response.output : []) {
    for (const content of Array.isArray(item?.content) ? item.content : []) {
      if (content?.type === "output_text" && typeof content.text === "string") chunks.push(content.text);
    }
  }
  return chunks.join("\n").trim();
}
