import { describe, expect, test } from "vitest";
import {
  classifyOpenAIRealtimeTranscriptEvent,
  createVoiceTurnTracker,
  joinGeminiTranscriptParts,
  mergeGeminiLiveCaption,
  paceCaptionByProgress,
  subtitleWordCount,
  resolveOpenAIVoiceTurnId,
} from "./voiceTurnTracker";

describe("Gemini Live voice turns", () => {
  test("TEST 7 — incremental parts stay buffered until a final turn", () => {
    expect(joinGeminiTranscriptParts(["תוסיף"])).toBe("תוסיף");
    expect(joinGeminiTranscriptParts(["תוסיף", "שני"])).toBe("תוסיף שני");
    expect(joinGeminiTranscriptParts(["תוסיף", "שני", "סלמון"])).toBe("תוסיף שני סלמון");
  });

  test("Live assistant captions merge cumulative snapshots and deltas", () => {
    expect(mergeGeminiLiveCaption("", "Bonjour")).toBe("Bonjour");
    expect(mergeGeminiLiveCaption("Bonjour", "Bonjour et bienvenue")).toBe("Bonjour et bienvenue");
    expect(mergeGeminiLiveCaption("שלום", "וברכה")).toBe("שלום וברכה");
  });

  test("subtitle word slots follow audio time with a small lag", () => {
    expect(subtitleWordCount(4, 0, 4)).toBe(0);
    expect(subtitleWordCount(4, 0.1, 4, 0.2)).toBe(1);
    expect(subtitleWordCount(4, 1.0, 4, 0.2)).toBe(1);
    expect(subtitleWordCount(4, 1.3, 4, 0.2)).toBe(2);
    expect(subtitleWordCount(4, 4, 4, 0.2)).toBe(4);
  });

  test("paced captions reveal words with playback progress", () => {
    expect(paceCaptionByProgress("one two three four", 0, 0, 4)).toBe("");
    expect(paceCaptionByProgress("one two three four", 0.25, 1.3, 4)).toBe("one two");
    expect(paceCaptionByProgress("one two three four", 1, 4, 4)).toBe("one two three four");
  });

  test("TEST 11 — clientVoiceTurnId stays stable across retry of the same utterance", () => {
    let next = 0;
    const tracker = createVoiceTurnTracker(() => `client-${++next}`);
    const first = tracker.beginUtterance();
    tracker.markFinalized();
    expect(tracker.ensureUtteranceId()).toBe(first);
    expect(tracker.ensureUtteranceId()).toBe("client-1");
    expect(next).toBe(1);
  });

  test("a new utterance after finalize gets a new clientVoiceTurnId", () => {
    let next = 0;
    const tracker = createVoiceTurnTracker(() => `client-${++next}`);
    tracker.beginUtterance();
    tracker.markFinalized();
    expect(tracker.beginUtterance()).toBe("client-2");
  });
});

describe("OpenAI Realtime transcript events", () => {
  test("only completed events are final", () => {
    expect(classifyOpenAIRealtimeTranscriptEvent("conversation.item.input_audio_transcription.completed")).toBe("final");
    expect(classifyOpenAIRealtimeTranscriptEvent("conversation.item.input_audio_transcription.delta")).toBe("partial");
    expect(classifyOpenAIRealtimeTranscriptEvent("response.done")).toBe("ignore");
  });

  test("uses the provider item id when present", () => {
    expect(resolveOpenAIVoiceTurnId({ item_id: "item_123" }, "fallback")).toEqual({
      providerItemId: "item_123",
      voiceTurnId: "item_123",
    });
  });

  test("TEST 11 — falls back to the utterance-start id when item_id is missing", () => {
    const tracker = createVoiceTurnTracker(() => "stable-client-turn");
    const fallback = tracker.beginUtterance();
    const first = resolveOpenAIVoiceTurnId({}, fallback);
    tracker.markFinalized();
    const retry = resolveOpenAIVoiceTurnId({}, tracker.ensureUtteranceId());
    expect(first.voiceTurnId).toBe("stable-client-turn");
    expect(retry.voiceTurnId).toBe("stable-client-turn");
    expect(first.providerItemId).toBeNull();
  });
});

describe("reconnect-safe voice turn persistence", () => {
  test("restores a finalized Gemini turn without inventing a new id", async () => {
    const { parseRecentVoiceTurnState, serializeVoiceTurnState } = await import("./voiceTurnTracker");
    const stored = serializeVoiceTurnState({ voiceTurnId: "gemini-turn-a", state: "finalized", updatedAt: 1_000 });
    const restored = parseRecentVoiceTurnState(stored, 1_500, 5_000);
    expect(restored).toEqual({ voiceTurnId: "gemini-turn-a", state: "finalized", updatedAt: 1_000 });

    let next = 0;
    const tracker = createVoiceTurnTracker(() => `new-${++next}`);
    tracker.adoptUtterance(restored!.voiceTurnId, restored!.state === "finalized");
    expect(tracker.isFinalized()).toBe(true);
    expect(tracker.ensureUtteranceId()).toBe("gemini-turn-a");
    expect(next).toBe(0);

    expect(tracker.beginUtterance()).toBe("new-1");
    expect(tracker.isFinalized()).toBe(false);
  });

  test("does not restore stale/corrupt replay state", async () => {
    const { parseRecentVoiceTurnState, serializeVoiceTurnState } = await import("./voiceTurnTracker");
    expect(parseRecentVoiceTurnState("not-json", 10_000, 5_000)).toBeNull();
    expect(parseRecentVoiceTurnState(
      serializeVoiceTurnState({ voiceTurnId: "old", state: "finalized", updatedAt: 1_000 }),
      10_000,
      5_000,
    )).toBeNull();
  });
});
