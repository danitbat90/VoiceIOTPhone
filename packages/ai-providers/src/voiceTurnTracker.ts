export interface VoiceTurnTracker {
  beginUtterance(): string;
  adoptUtterance(id: string, finalized?: boolean): string;
  ensureUtteranceId(): string;
  currentId(): string | null;
  markFinalized(): void;
  isFinalized(): boolean;
  reset(): void;
}

export function createVoiceTurnTracker(
  createId: () => string = () => globalThis.crypto.randomUUID(),
): VoiceTurnTracker {
  let currentId: string | null = null;
  let finalized = false;

  return {
    beginUtterance() {
      currentId = createId();
      finalized = false;
      return currentId;
    },
    adoptUtterance(id, isFinalized = false) {
      const normalized = String(id ?? "").trim();
      if (!normalized) throw new Error("Cannot adopt an empty voice turn id.");
      currentId = normalized;
      finalized = isFinalized;
      return currentId;
    },
    ensureUtteranceId() {
      if (!currentId) {
        currentId = createId();
        finalized = false;
      }
      return currentId;
    },
    currentId() {
      return currentId;
    },
    markFinalized() {
      finalized = true;
    },
    isFinalized() {
      return finalized;
    },
    reset() {
      currentId = null;
      finalized = false;
    },
  };
}

export interface PersistedVoiceTurnState {
  voiceTurnId: string;
  state: "active" | "finalized";
  updatedAt: number;
}

export function serializeVoiceTurnState(state: PersistedVoiceTurnState): string {
  return JSON.stringify(state);
}

export function parseRecentVoiceTurnState(
  raw: string | null | undefined,
  nowMs: number,
  ttlMs: number,
): PersistedVoiceTurnState | null {
  if (!raw || ttlMs <= 0) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedVoiceTurnState>;
    const voiceTurnId = String(parsed.voiceTurnId ?? "").trim();
    const state = parsed.state === "active" || parsed.state === "finalized" ? parsed.state : null;
    const updatedAt = Number(parsed.updatedAt);
    if (!voiceTurnId || !state || !Number.isFinite(updatedAt)) return null;
    if (updatedAt > nowMs + 60_000) return null;
    if (nowMs - updatedAt > ttlMs) return null;
    return { voiceTurnId, state, updatedAt };
  } catch {
    return null;
  }
}

export function classifyOpenAIRealtimeTranscriptEvent(type: string): "final" | "partial" | "ignore" {
  if (type === "conversation.item.input_audio_transcription.completed") return "final";
  if (type === "conversation.item.input_audio_transcription.delta") return "partial";
  return "ignore";
}

export function resolveOpenAIVoiceTurnId(
  event: Record<string, unknown>,
  fallbackTurnId: string | null,
): { providerItemId: string | null; voiceTurnId: string | null } {
  const providerItemId = event.item_id ? String(event.item_id).trim() : null;
  const voiceTurnId = providerItemId || fallbackTurnId;
  return { providerItemId, voiceTurnId };
}

export function joinGeminiTranscriptParts(parts: string[]): string {
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Gemini Live outputTranscription may stream either deltas or cumulative snapshots.
 * Keep a stable growing caption for the Live Voice UI.
 */
export function mergeGeminiLiveCaption(previous: string, nextChunk: string): string {
  const prev = String(previous ?? "").replace(/\s+/g, " ").trim();
  const next = String(nextChunk ?? "").replace(/\s+/g, " ").trim();
  if (!next) return prev;
  if (!prev) return next;
  if (next.startsWith(prev) || next.includes(prev)) return next;
  if (prev.startsWith(next)) return prev;
  return `${prev} ${next}`.replace(/\s+/g, " ").trim();
}

/**
 * Subtitle-style word count: reveal word i when audio reaches that word's slot.
 * A small lag keeps captions from racing ahead of the spoken voice.
 */
export function subtitleWordCount(
  wordCount: number,
  elapsedSec: number,
  durationSec: number,
  lagWords = 0.2,
): number {
  const n = Math.max(0, Math.floor(wordCount));
  if (n <= 0 || elapsedSec <= 0) return 0;
  const duration = Math.max(0.08, durationSec);
  const perWord = duration / n;
  const lagged = Math.max(0, elapsedSec - perWord * Math.max(0, lagWords));
  return Math.max(0, Math.min(n, Math.floor(lagged / perWord) + 1));
}

/** Reveal caption words in speech order for the current playback position. */
export function paceCaptionByProgress(
  fullText: string,
  progress: number,
  elapsedSec?: number,
  durationSec?: number,
): string {
  const words = String(fullText ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  if (elapsedSec !== undefined && durationSec !== undefined) {
    const count = subtitleWordCount(words.length, elapsedSec, durationSec);
    return words.slice(0, count).join(" ");
  }
  const p = Math.max(0, Math.min(1, Number(progress) || 0));
  if (p <= 0) return "";
  // Fallback: floor-based so words appear as their slot is reached, not early via ceil.
  const count = Math.max(1, Math.min(words.length, Math.floor(words.length * p) + (p > 0 ? 1 : 0)));
  return words.slice(0, Math.min(words.length, count)).join(" ");
}
