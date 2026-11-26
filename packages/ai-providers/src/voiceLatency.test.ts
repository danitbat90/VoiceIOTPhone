import { describe, expect, test } from "vitest";
import {
  VOICE_LATENCY_EVENTS,
  createVoiceLatencyTracker,
  type VoiceLatencyEventName,
  type VoiceLatencyLogFields,
} from "./voiceLatency";

function fakeClock(values: number[]) {
  let index = 0;
  return () => values[Math.min(index++, values.length - 1)]!;
}

function collectEvents() {
  const events: Array<{ name: VoiceLatencyEventName; fields: VoiceLatencyLogFields }> = [];
  const emit = (name: VoiceLatencyEventName, fields: VoiceLatencyLogFields) => {
    events.push({ name, fields });
  };
  return { events, emit };
}

describe("createVoiceLatencyTracker", () => {
  test("records speech-end to tool start, tool execution, tool-result to audio, and speech-end to first audio", () => {
    const { events, emit } = collectEvents();
    // now() call order:
    // markClientAudioSent, markSpeechEnd, emitClientLastAudioSent,
    // markToolBatchStart, markToolResultSent, markAudioChunkArrived
    const tracker = createVoiceLatencyTracker(
      fakeClock([950, 1000, 1000, 1100, 1500, 1900]),
      emit,
    );
    tracker.setSession("session-1");
    tracker.beginUtterance("turn-abcdef01");
    tracker.markClientAudioSent("turn-abcdef01");
    tracker.markSpeechEnd("local_silence", "turn-abcdef01");
    tracker.markToolBatchStart({
      voiceTurnId: "turn-abcdef01",
      toolNames: ["search_menu_with_details"],
      toolCount: 1,
    });
    tracker.markToolExecution({
      voiceTurnId: "turn-abcdef01",
      tool: "search_menu_with_details",
      callId: "call-1",
      durationMs: 250,
      ok: true,
    });
    tracker.markToolResultSent({ voiceTurnId: "turn-abcdef01", toolCount: 1 });
    tracker.markAudioChunkArrived("turn-abcdef01");

    expect(events.map((event) => event.name)).toEqual([
      VOICE_LATENCY_EVENTS.clientLastAudioSent,
      VOICE_LATENCY_EVENTS.localSilenceDetected,
      VOICE_LATENCY_EVENTS.speechEnd,
      VOICE_LATENCY_EVENTS.eosSpans,
      VOICE_LATENCY_EVENTS.speechEndToToolStart,
      VOICE_LATENCY_EVENTS.toolExecution,
      VOICE_LATENCY_EVENTS.toolResultSent,
      VOICE_LATENCY_EVENTS.responseStarted,
      VOICE_LATENCY_EVENTS.firstAudioReceived,
      VOICE_LATENCY_EVENTS.eosSpans,
      VOICE_LATENCY_EVENTS.toolResultToAudio,
      VOICE_LATENCY_EVENTS.speechEndToFirstAudio,
    ]);
    expect(events.find((event) => event.name === VOICE_LATENCY_EVENTS.speechEndToToolStart)?.fields).toMatchObject({
      sessionId: "session-1",
      voiceTurnIdPrefix: "turn-abc",
      durationMs: 100,
      speechEndSource: "local_silence",
      toolCount: 1,
      toolNames: "search_menu_with_details",
    });
    expect(events.find((event) => event.name === VOICE_LATENCY_EVENTS.toolExecution)?.fields).toMatchObject({
      tool: "search_menu_with_details",
      callIdPrefix: "call-1",
      durationMs: 250,
      ok: true,
      side: "client",
    });
    expect(events.find((event) => event.name === VOICE_LATENCY_EVENTS.toolResultToAudio)?.fields).toMatchObject({
      durationMs: 400,
      toolCount: 1,
    });
    expect(events.find((event) => event.name === VOICE_LATENCY_EVENTS.speechEndToFirstAudio)?.fields).toMatchObject({
      durationMs: 900,
      hadTools: true,
      speechEndSource: "local_silence",
    });
  });

  test("does not emit incomplete speech-to-audio after interrupt", () => {
    const { events, emit } = collectEvents();
    const tracker = createVoiceLatencyTracker(fakeClock([2000, 2500]), emit);
    tracker.setSession("session-2");
    tracker.beginUtterance("turn-xyz");
    tracker.markSpeechEnd("local_silence");
    tracker.invalidate("interrupted");
    tracker.markAudioChunkArrived();

    expect(events.map((event) => event.name)).toEqual([
      VOICE_LATENCY_EVENTS.localSilenceDetected,
      VOICE_LATENCY_EVENTS.speechEnd,
      VOICE_LATENCY_EVENTS.eosSpans,
    ]);
  });

  test("logs audio gaps only when scheduled gap or underrun is meaningful", () => {
    const { events, emit } = collectEvents();
    const tracker = createVoiceLatencyTracker(() => 3000, emit);
    tracker.setSession("session-3");
    tracker.beginUtterance("turn-gap");
    tracker.markSpeechEnd("local_silence");
    tracker.markAudioChunkArrived();

    tracker.observeScheduledChunk({
      previousCursor: 1.0,
      startAt: 1.0,
      currentTime: 0.92,
      leadSeconds: 0.08,
      isFirstChunkOfTurn: true,
    });
    expect(events.some((event) => event.name === VOICE_LATENCY_EVENTS.firstAudioScheduled)).toBe(true);
    expect(events.some((event) => event.name === VOICE_LATENCY_EVENTS.audioGap)).toBe(false);

    tracker.observeScheduledChunk({
      previousCursor: 1.0,
      startAt: 1.05,
      currentTime: 1.04,
      leadSeconds: 0.08,
      isFirstChunkOfTurn: false,
    });
    const gap = events.find((event) => event.name === VOICE_LATENCY_EVENTS.audioGap);
    expect(gap?.fields).toMatchObject({
      gapMs: 50,
      underrun: true,
      targetLeadMs: 80,
    });
  });

  test("ignores a second speech-end marker for the same utterance", () => {
    const { events, emit } = collectEvents();
    const tracker = createVoiceLatencyTracker(fakeClock([4000]), emit);
    tracker.beginUtterance("turn-1");
    tracker.markSpeechEnd("local_silence");
    tracker.markSpeechEnd("turn_complete");
    expect(events.filter((event) => event.name === VOICE_LATENCY_EVENTS.speechEnd)).toHaveLength(1);
    expect(events.find((event) => event.name === VOICE_LATENCY_EVENTS.speechEnd)?.fields.source).toBe("local_silence");
  });

  test("emits distinct Gemini voice activity and tool lifecycle point events", () => {
    const { events, emit } = collectEvents();
    // markClientAudioSent, markSpeechEnd, emitClientLastAudioSent,
    // markGeminiVoiceActivity, markToolBatchStart, markToolResultSent
    const tracker = createVoiceLatencyTracker(fakeClock([100, 200, 200, 300, 400, 500]), emit);
    tracker.setSession("session-4");
    tracker.beginUtterance("turn-tools01");
    tracker.markClientAudioSent();
    tracker.markSpeechEnd("local_silence");
    tracker.markGeminiVoiceActivity({ activityType: "ACTIVITY_END" });
    tracker.markToolBatchStart({
      voiceTurnId: "turn-tools01",
      toolNames: ["get_restaurant_profile"],
      toolCount: 1,
    });
    tracker.markToolCallReceived({
      tool: "get_restaurant_profile",
      callId: "fc-abc123",
    });
    tracker.markToolClientExecStart({
      tool: "get_restaurant_profile",
      callId: "fc-abc123",
    });
    tracker.markToolCallableRequest({
      tool: "get_restaurant_profile",
      callId: "fc-abc123",
    });
    tracker.markToolCallableResponse({
      tool: "get_restaurant_profile",
      callId: "fc-abc123",
      clientRoundTripMs: 120,
      ok: true,
    });
    tracker.markToolResultSent({ toolCount: 1, toolNames: ["get_restaurant_profile"] });
    tracker.markFirstAudioPlaybackStarted({ scheduledStartAt: 1.08, currentTime: 1.08 });

    expect(events.map((event) => event.name)).toContain(VOICE_LATENCY_EVENTS.geminiVoiceActivity);
    expect(events.map((event) => event.name)).toContain(VOICE_LATENCY_EVENTS.toolCallReceived);
    expect(events.map((event) => event.name)).toContain(VOICE_LATENCY_EVENTS.toolArgsCompleted);
    expect(events.map((event) => event.name)).toContain(VOICE_LATENCY_EVENTS.toolCallableRequest);
    expect(events.map((event) => event.name)).toContain(VOICE_LATENCY_EVENTS.toolCallableResponse);
    expect(events.map((event) => event.name)).toContain(VOICE_LATENCY_EVENTS.toolResultSent);
    expect(events.map((event) => event.name)).toContain(VOICE_LATENCY_EVENTS.firstAudioPlaybackStarted);

    const activity = events.find((event) => event.name === VOICE_LATENCY_EVENTS.geminiVoiceActivity);
    expect(activity?.fields.activityType).toBe("ACTIVITY_END");
    expect(activity?.fields.sinceLocalSpeechEndMs).toBe(100);

    const callReceived = events.find((event) => event.name === VOICE_LATENCY_EVENTS.toolCallReceived);
    expect(callReceived?.fields).toMatchObject({
      tool: "get_restaurant_profile",
      callIdPrefix: "fc-abc123",
      argsDelivery: "complete_in_toolCall",
    });
  });

  test("emits response and generation completion markers once per phase", () => {
    const { events, emit } = collectEvents();
    const tracker = createVoiceLatencyTracker(() => 7000, emit);
    tracker.setSession("session-5");
    tracker.beginUtterance("turn-resp");
    tracker.markSpeechEnd("local_silence");
    tracker.markResponseStarted({ source: "model_turn" });
    tracker.markResponseStarted({ source: "audio_chunk" });
    tracker.markGeminiGenerationComplete();
    tracker.markGeminiTurnComplete();

    expect(events.filter((event) => event.name === VOICE_LATENCY_EVENTS.responseStarted)).toHaveLength(1);
    expect(events.some((event) => event.name === VOICE_LATENCY_EVENTS.geminiGenerationComplete)).toBe(true);
    expect(events.some((event) => event.name === VOICE_LATENCY_EVENTS.geminiTurnComplete)).toBe(true);
  });

  test("records end-of-speech spans from last meaningful audio, browser silence, activity end, and first audio", () => {
    const { events, emit } = collectEvents();
    const tracker = createVoiceLatencyTracker(
      fakeClock([1000, 1650, 1650, 2100, 2200]),
      emit,
    );
    tracker.setEndOfSpeechConfig({
      browserSilenceTimerMs: 650,
      vadProfile: "experimental",
      endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
      silenceDurationMs: 400,
    });
    tracker.beginUtterance("turn-eos-01");
    tracker.markClientAudioSent();
    tracker.markSpeechEnd("local_silence");
    tracker.markGeminiVoiceActivity({ activityType: "ACTIVITY_END", localSpeechActive: false });
    tracker.markAudioChunkArrived();

    const activity = events.find((event) => event.name === VOICE_LATENCY_EVENTS.geminiVoiceActivity);
    expect(activity?.fields.last_guest_audio_to_activity_end).toBe(1100);
    expect(activity?.fields.browser_silence_to_activity_end).toBe(450);
    expect(activity?.fields.possiblePrematureEnd).toBe(false);

    const firstAudio = events.find((event) => event.name === VOICE_LATENCY_EVENTS.firstAudioReceived);
    expect(firstAudio?.fields.activity_end_to_first_audio).toBe(100);
    expect(firstAudio?.fields.last_guest_audio_to_first_audio).toBe(1200);
    expect(firstAudio?.fields.possibleMissedActivityEnd).toBe(false);

    const silence = events.find((event) => event.name === VOICE_LATENCY_EVENTS.localSilenceDetected);
    expect(silence?.fields.silenceTimerMs).toBe(650);
    expect(silence?.fields.audioUploadContinues).toBe(true);
    expect(silence?.fields.clientAudioStoppedAtMs).toBeNull();

    const config = events.find((event) => event.name === VOICE_LATENCY_EVENTS.vadConfig);
    expect(config?.fields).toMatchObject({
      vadProfile: "experimental",
      endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
      silenceDurationMs: 400,
      browserSilenceTimerMs: 650,
      audioUploadOnBrowserSilence: "continues",
    });
  });

  test("keeps a negative browser-silence span when Gemini ends speech first", () => {
    const { events, emit } = collectEvents();
    const tracker = createVoiceLatencyTracker(
      fakeClock([1000, 1400, 1650, 1650, 1700]),
      emit,
    );
    tracker.beginUtterance("turn-eos-02");
    tracker.markClientAudioSent();
    tracker.markGeminiVoiceActivity({ activityType: "ACTIVITY_END", localSpeechActive: true });
    tracker.markSpeechEnd("local_silence");
    tracker.markAudioChunkArrived();

    const firstAudio = events.find((event) => event.name === VOICE_LATENCY_EVENTS.eosSpans && event.fields.stage === "first_audio");
    expect(firstAudio?.fields.last_guest_audio_to_activity_end).toBe(400);
    expect(firstAudio?.fields.browser_silence_to_activity_end).toBe(-250);
    expect(firstAudio?.fields.activity_end_to_first_audio).toBe(300);
    expect(firstAudio?.fields.last_guest_audio_to_first_audio).toBe(700);
    expect(firstAudio?.fields.possiblePrematureEnd).toBe(true);
    expect(events.find((event) => event.name === VOICE_LATENCY_EVENTS.geminiVoiceActivity)?.fields.localSpeechActive).toBe(true);
  });
});
