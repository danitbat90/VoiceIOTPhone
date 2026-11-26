export type VoiceTurnProvider = "OPENAI" | "ELEVENLABS" | "DEEPGRAM" | "GEMINI" | "CUSTOM";

export interface VoiceTurnIdentityInput {
  sessionId: string;
  provider: VoiceTurnProvider | string;
  voiceTurnId?: string | null;
  providerItemId?: string | null;
}

const VOICE_TURN_ID_MAX = 256;

function normalizePart(value: unknown): string {
  return String(value ?? "").trim();
}

export function resolveVoiceTurnId(input: {
  providerItemId?: string | null;
  voiceTurnId?: string | null;
  clientVoiceTurnId?: string | null;
}): string {
  // A provider-issued immutable item id is stronger than any client-supplied
  // fallback id and therefore wins whenever it exists.
  const voiceTurnId = normalizePart(input.providerItemId)
    || normalizePart(input.voiceTurnId)
    || normalizePart(input.clientVoiceTurnId);
  if (!voiceTurnId) {
    throw new Error("Voice turn is missing a stable voiceTurnId.");
  }
  if (voiceTurnId.length > VOICE_TURN_ID_MAX) {
    throw new Error("Voice turn id is too long.");
  }
  return voiceTurnId;
}

export function voiceTurnMaterial(input: VoiceTurnIdentityInput): string {
  const sessionId = normalizePart(input.sessionId);
  const provider = normalizePart(input.provider).toUpperCase();
  const voiceTurnId = resolveVoiceTurnId(input);
  if (!sessionId) throw new Error("Voice turn is missing sessionId.");
  if (!provider) throw new Error("Voice turn is missing provider.");
  return `${sessionId}|${provider}|${voiceTurnId}`;
}

function bytesToHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Deterministic Firestore document id for one provider voice turn in one session.
 * SHA-256 hex so raw provider ids cannot create path segments.
 */
export async function voiceMessageIdempotencyKey(input: VoiceTurnIdentityInput): Promise<string> {
  const material = voiceTurnMaterial(input);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return bytesToHex(digest);
}

export function isFinalVoiceTranscript(input: { transcriptFinal?: boolean | null } | null | undefined): boolean {
  return input?.transcriptFinal !== false;
}

export function assertFinalVoiceTranscript(input: { transcriptFinal?: boolean | null; channel?: string } | null | undefined): void {
  if (input && input.transcriptFinal === false) {
    throw new Error("Partial voice transcripts cannot create guest messages.");
  }
}

export function createClientVoiceTurnId(): string {
  return globalThis.crypto.randomUUID();
}
