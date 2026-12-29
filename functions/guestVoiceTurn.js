import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** A signed reply may be spoken for this long after it was produced. */
export const SPEECH_TURN_TTL_MS = 5 * 60 * 1000;
/** Signed turns may seed a live voice session for this long. */
export const CONTEXT_TURN_TTL_MS = 4 * 60 * 60 * 1000;
export const MAX_CONTEXT_TURNS = 10;
const MAX_REPLY_CHARS = 4000;
const MAX_CONTEXT_CHARS = 600;

function signingKey(secret) {
  const value = String(secret ?? "").trim();
  return value ? createHmac("sha256", value).update("gaia-guest-voice-turn-v1").digest() : null;
}

function signature(key, scope, turn) {
  return createHmac("sha256", key).update(JSON.stringify([
    scope.restaurant.id, scope.branch.id, scope.sessionId, scope.authUid,
    turn.id, turn.issuedAt, turn.question, turn.reply,
  ])).digest("base64url");
}

/**
 * Bind a backend-produced chat turn to this guest and visit without storing it.
 * The guest's device holds the turn in memory and returns it with the proof.
 */
export function signGuestVoiceTurn(secret, scope, question, reply, id = randomBytes(8).toString("hex"), now = Date.now()) {
  const key = signingKey(secret);
  if (!key || typeof reply !== "string" || !reply.trim() || reply.length > MAX_REPLY_CHARS) return null;
  const turn = { id: String(id), issuedAt: now, question: String(question ?? ""), reply };
  return { ...turn, proof: signature(key, scope, turn) };
}

export function verifyGuestVoiceTurn(secret, scope, value, maxAgeMs, now = Date.now()) {
  const key = signingKey(secret);
  if (!key || !value || typeof value !== "object") return null;
  const { id, issuedAt, question, reply, proof } = value;
  if (typeof id !== "string" || !id || id.length > 200 || !Number.isSafeInteger(issuedAt)
    || typeof question !== "string" || question.length > 1000
    || typeof reply !== "string" || !reply.trim() || reply.length > MAX_REPLY_CHARS
    || typeof proof !== "string" || proof.length !== 43) return null;
  if (issuedAt > now + 60_000 || now - issuedAt > maxAgeMs) return null;
  const turn = { id, issuedAt, question, reply };
  const expected = Buffer.from(signature(key, scope, turn));
  const actual = Buffer.from(proof);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? turn : null;
}

/** Verified, de-duplicated turns in the order the backend produced them. */
export function verifiedContextMessages(secret, scope, values, now = Date.now()) {
  if (!Array.isArray(values)) return [];
  const turns = new Map();
  for (const value of values.slice(-MAX_CONTEXT_TURNS)) {
    const turn = verifyGuestVoiceTurn(secret, scope, value, CONTEXT_TURN_TTL_MS, now);
    if (turn && !turns.has(turn.id)) turns.set(turn.id, turn);
  }
  return [...turns.values()].sort((left, right) => left.issuedAt - right.issuedAt).flatMap((turn) => [
    { role: "GUEST", text: turn.question },
    { role: "ASSISTANT", text: turn.reply },
  ]);
}

export function liveVoiceContext(messages) {
  return messages.slice(-MAX_CONTEXT_TURNS * 2).flatMap((row) => {
    const text = String(row?.text ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_CONTEXT_CHARS);
    if (!text || row.assistantUnavailable === true) return [];
    return [{ role: row.role === "ASSISTANT" ? "ASSISTANT" : "GUEST", text }];
  });
}
