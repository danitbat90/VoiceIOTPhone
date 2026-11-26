import type { Firestore } from "firebase/firestore";
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { appendFinalVoiceGuestMessage } from "./conversations";
import {
  createClientVoiceTurnId,
  isFinalVoiceTranscript,
  resolveVoiceTurnId,
  voiceMessageIdempotencyKey,
  voiceTurnMaterial,
} from "./voiceTurn";

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

describe("voice turn identity", () => {
  test("prefers providerItemId over a generated client id", () => {
    expect(resolveVoiceTurnId({
      providerItemId: "item-a",
      clientVoiceTurnId: "client-a",
    })).toBe("item-a");
  });

  test("providerItemId cannot be overridden by a conflicting client voiceTurnId", () => {
    expect(resolveVoiceTurnId({
      providerItemId: "provider-authoritative",
      voiceTurnId: "client-forged",
      clientVoiceTurnId: "client-fallback",
    })).toBe("provider-authoritative");
  });

  test("falls back to a stable clientVoiceTurnId when the provider has no item id", () => {
    const clientVoiceTurnId = createClientVoiceTurnId();
    expect(resolveVoiceTurnId({ providerItemId: null, clientVoiceTurnId })).toBe(clientVoiceTurnId);
    expect(resolveVoiceTurnId({ providerItemId: null, clientVoiceTurnId })).toBe(clientVoiceTurnId);
  });

  test("does not use transcript text as the identity", () => {
    expect(voiceTurnMaterial({
      sessionId: "session-a",
      provider: "GEMINI",
      voiceTurnId: "turn-a",
    })).toBe("session-a|GEMINI|turn-a");
  });
});

describe("voice message idempotency key", () => {
  test("TEST 1 — one turn produces one deterministic key", async () => {
    const key = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "GEMINI",
      voiceTurnId: "A",
    });
    expect(key).toBe(sha256Hex("session-a|GEMINI|A"));
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key.includes("/")).toBe(false);
  });

  test("TEST 2 / 4 — exact and reconnect duplicates share the same key", async () => {
    const first = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "OPENAI",
      voiceTurnId: "A",
    });
    const retry = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "OPENAI",
      voiceTurnId: "A",
    });
    expect(retry).toBe(first);
  });

  test("TEST 5 — same transcript, different turns, different keys", async () => {
    const first = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "GEMINI",
      voiceTurnId: "A",
    });
    const second = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "GEMINI",
      voiceTurnId: "B",
    });
    expect(first).not.toBe(second);
  });

  test("TEST 6 — same turn id with a slightly different transcript still hashes the same", async () => {
    const first = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "GEMINI",
      voiceTurnId: "A",
    });
    const duplicate = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "GEMINI",
      voiceTurnId: "A",
    });
    expect(duplicate).toBe(first);
  });

  test("TEST 12 — the same turn id in another session does not collide", async () => {
    const sessionA = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "GEMINI",
      voiceTurnId: "123",
    });
    const sessionB = await voiceMessageIdempotencyKey({
      sessionId: "session-b",
      provider: "GEMINI",
      voiceTurnId: "123",
    });
    expect(sessionA).toBe(sha256Hex("session-a|GEMINI|123"));
    expect(sessionB).toBe(sha256Hex("session-b|GEMINI|123"));
    expect(sessionA).not.toBe(sessionB);
  });

  test("TEST 13 — Gemini and OpenAI turn 123 do not collide", async () => {
    const gemini = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "GEMINI",
      voiceTurnId: "123",
    });
    const openai = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "OPENAI",
      voiceTurnId: "123",
    });
    expect(gemini).toBe(sha256Hex("session-a|GEMINI|123"));
    expect(openai).toBe(sha256Hex("session-a|OPENAI|123"));
    expect(gemini).not.toBe(openai);
  });

  test("hashes unsafe raw provider ids so they cannot become Firestore paths", async () => {
    const key = await voiceMessageIdempotencyKey({
      sessionId: "session-a",
      provider: "OPENAI",
      voiceTurnId: "item/with/slashes",
    });
    expect(key.includes("/")).toBe(false);
    expect(key).toBe(sha256Hex("session-a|OPENAI|item/with/slashes"));
  });
});

describe("final vs partial transcripts", () => {
  test("TEST 7 — partial transcripts are not final", () => {
    expect(isFinalVoiceTranscript({ transcriptFinal: false })).toBe(false);
    expect(isFinalVoiceTranscript({ transcriptFinal: true })).toBe(true);
    expect(isFinalVoiceTranscript({})).toBe(true);
  });

  test("TEST 7 — persistence rejects partial transcripts before any write", async () => {
    await expect(appendFinalVoiceGuestMessage({} as Firestore, {
      sessionId: "session-a",
      deviceId: "device-a",
      content: "תוסיף",
      voice: { provider: "GEMINI", voiceTurnId: "A", transcriptFinal: false },
    })).rejects.toThrow(/Partial voice transcripts cannot create guest messages/);
  });
});
