import { createHash } from "node:crypto";
import { logger } from "firebase-functions";

const VOICE_TURN_ID_MAX = 256;

export const voiceTurnCounters = {
  voiceTurnsAccepted: 0,
  voiceDuplicateHits: 0,
  voicePartialIgnored: 0,
};

function normalizePart(value) {
  return String(value ?? "").trim();
}

export function resolveVoiceTurnId(input = {}) {
  // Provider ids are authoritative when available; do not let a client
  // supplied fallback id override the provider's stable event identity.
  const voiceTurnId = normalizePart(input.providerItemId)
    || normalizePart(input.voiceTurnId)
    || normalizePart(input.clientVoiceTurnId);
  if (!voiceTurnId) throw new Error("Voice turn is missing a stable voiceTurnId.");
  if (voiceTurnId.length > VOICE_TURN_ID_MAX) throw new Error("Voice turn id is too long.");
  return voiceTurnId;
}

export function voiceTurnMaterial({ sessionId, provider, voiceTurnId, providerItemId, clientVoiceTurnId } = {}) {
  const normalizedSessionId = normalizePart(sessionId);
  const normalizedProvider = normalizePart(provider).toUpperCase();
  const normalizedTurnId = resolveVoiceTurnId({ voiceTurnId, providerItemId, clientVoiceTurnId });
  if (!normalizedSessionId) throw new Error("Voice turn is missing sessionId.");
  if (!normalizedProvider) throw new Error("Voice turn is missing provider.");
  return `${normalizedSessionId}|${normalizedProvider}|${normalizedTurnId}`;
}

export function voiceMessageIdempotencyKey(input) {
  return createHash("sha256").update(voiceTurnMaterial(input), "utf8").digest("hex");
}

export function idempotencyKeyPrefix(key) {
  return String(key ?? "").slice(0, 12);
}

export function inspectVoiceGuestMessage(sessionId, messageId, message) {
  const channel = String(message?.channel ?? "TEXT");
  if (channel !== "VOICE") return { action: "not_voice" };

  const voice = message?.voice && typeof message.voice === "object" ? message.voice : null;
  if (!voice || voice.transcriptFinal === false) {
    return { action: "ignore_partial", reason: "PARTIAL_OR_MISSING" };
  }

  let expectedMessageId;
  try {
    expectedMessageId = voiceMessageIdempotencyKey({
      sessionId,
      provider: voice.provider,
      voiceTurnId: voice.voiceTurnId,
      providerItemId: voice.providerItemId,
    });
  } catch {
    return { action: "reject", reason: "MISSING_TURN_ID" };
  }

  const actualId = normalizePart(messageId) || normalizePart(message?.clientMessageId);
  if (actualId !== expectedMessageId) {
    return { action: "reject", reason: "IDENTITY_MISMATCH", expectedMessageId };
  }

  return {
    action: "accept",
    provider: normalizePart(voice.provider).toUpperCase(),
    voiceTurnId: resolveVoiceTurnId(voice),
    messageId: expectedMessageId,
  };
}

export function recordVoiceTurnMetric(name) {
  if (Object.prototype.hasOwnProperty.call(voiceTurnCounters, name)) {
    voiceTurnCounters[name] += 1;
  }
  return { ...voiceTurnCounters };
}

export function logVoiceTurnEvent(eventName, fields = {}) {
  if (eventName === "voiceTurnAccepted") recordVoiceTurnMetric("voiceTurnsAccepted");
  if (eventName === "voiceTurnDuplicate") recordVoiceTurnMetric("voiceDuplicateHits");
  if (eventName === "voiceTurnPartialIgnored") recordVoiceTurnMetric("voicePartialIgnored");
  logger.info(eventName, {
    sessionId: fields.sessionId ?? null,
    provider: fields.provider ?? null,
    voiceTurnIdPrefix: fields.voiceTurnId ? String(fields.voiceTurnId).slice(0, 8) : null,
    idempotencyKeyPrefix: idempotencyKeyPrefix(fields.messageId ?? fields.idempotencyKey),
    messageId: fields.messageId ?? null,
    reason: fields.reason ?? null,
    counters: { ...voiceTurnCounters },
  });
}
