/**
 * Measurement-only latency instrumentation for Native Gemini Live Voice Mode.
 *
 * Emits structured console.info events. Incomplete spans (interrupt, stop, new
 * utterance) are discarded so they never become misleading durations. Never logs
 * transcripts, menu contents, or secrets.
 *
 * Gemini Live (BidiGenerateContent) does not expose OpenAI-style events such as
 * `input_audio_buffer.speech_stopped` or `response.created`. Server VAD is exposed
 * as top-level `voiceActivity` (`ACTIVITY_START` / `ACTIVITY_END`) when the API
 * sends it. Function-call arguments arrive complete inside `toolCall.functionCalls`
 * (no streamed-args-complete event).
 */

export const VOICE_LATENCY_EVENTS = Object.freeze({
  // Existing duration / marker events (names preserved for prior test-run comparison).
  speechEnd: "voice_latency_speech_end",
  speechEndToToolStart: "voice_latency_speech_end_to_tool_start",
  toolExecution: "voice_latency_tool_execution",
  toolResultToAudio: "voice_latency_tool_result_to_audio",
  speechEndToFirstAudio: "voice_latency_speech_end_to_first_audio",
  audioGap: "voice_latency_audio_gap",

  // A. Client audio input
  clientLastAudioSent: "voice_latency_client_last_audio_sent",
  localSilenceDetected: "voice_latency_local_silence_detected",
  clientAudioStreamEnd: "voice_latency_client_audio_stream_end",

  // B. Gemini Live server events (actual BidiGenerateContent surface)
  geminiVoiceActivity: "voice_latency_gemini_voice_activity",
  geminiGenerationComplete: "voice_latency_gemini_generation_complete",
  geminiTurnComplete: "voice_latency_gemini_turn_complete",
  geminiInterrupted: "voice_latency_gemini_interrupted",

  // C. Tool lifecycle
  toolCallReceived: "voice_latency_tool_call_received",
  toolArgsCompleted: "voice_latency_tool_args_completed",
  toolClientExecStart: "voice_latency_tool_client_exec_start",
  toolCallableRequest: "voice_latency_tool_callable_request",
  toolCallableResponse: "voice_latency_tool_callable_response",
  toolResultSent: "voice_latency_tool_result_sent",

  // D. Audio response lifecycle (receive ≠ schedule ≠ audible playback)
  responseStarted: "voice_latency_response_started",
  firstAudioReceived: "voice_latency_first_audio_received",
  firstAudioScheduled: "voice_latency_first_audio_scheduled",
  firstAudioPlaybackStarted: "voice_latency_first_audio_playback_started",

  // End-of-speech experiment. Existing events above stay stable.
  vadConfig: "voice_latency_vad_config",
  eosSpans: "voice_latency_eos_spans",
} as const);

export type VoiceLatencyEventName =
  (typeof VOICE_LATENCY_EVENTS)[keyof typeof VOICE_LATENCY_EVENTS];

export type VoiceLatencySpeechEndSource = "local_silence" | "hold_release" | "turn_complete";

export type VoiceLatencyGeminiVoiceActivityType = "ACTIVITY_START" | "ACTIVITY_END" | "TYPE_UNSPECIFIED" | "UNKNOWN";

export type VoiceLatencyLogFields = Record<string, string | number | boolean | null | undefined>;

export type VoiceLatencyEmitter = (
  eventName: VoiceLatencyEventName,
  fields: VoiceLatencyLogFields,
) => void;

const AUDIO_GAP_LOG_THRESHOLD_MS = 10;
const AUDIO_UNDERRUN_LEAD_MS = 40;

function safeDurationMs(startedAt: number | null, endedAt: number): number | null {
  if (startedAt === null) return null;
  const elapsed = endedAt - startedAt;
  return Number.isFinite(elapsed) ? Math.max(0, Math.round(elapsed)) : null;
}

/** Signed so an ACTIVITY_END that arrives before the browser timer stays visible. */
function signedDurationMs(startedAt: number | null, endedAt: number | null): number | null {
  if (startedAt === null || endedAt === null) return null;
  const elapsed = endedAt - startedAt;
  return Number.isFinite(elapsed) ? Math.round(elapsed) : null;
}

function voiceTurnIdPrefix(voiceTurnId: string | null | undefined): string | null {
  const id = String(voiceTurnId ?? "").trim();
  return id ? id.slice(0, 8) : null;
}

function callIdPrefix(callId: string | null | undefined): string | null {
  const id = String(callId ?? "").trim();
  return id ? id.slice(0, 12) : null;
}

function defaultEmitter(eventName: VoiceLatencyEventName, fields: VoiceLatencyLogFields): void {
  // Mirror App / Functions structured logs: event name + flat fields object.
  console.info(eventName, fields);
}

export interface VoiceLatencyTracker {
  setSession(sessionId: string | null): void;
  setEndOfSpeechConfig(input: {
    browserSilenceTimerMs: number;
    vadProfile: string;
    endOfSpeechSensitivity: string;
    silenceDurationMs: number;
  }): void;
  beginUtterance(voiceTurnId: string | null): void;
  markClientAudioSent(voiceTurnId?: string | null): void;
  markSpeechEnd(source: VoiceLatencySpeechEndSource, voiceTurnId?: string | null): void;
  markClientAudioStreamEnd(reason: string): void;
  markGeminiVoiceActivity(input: {
    voiceTurnId?: string | null;
    activityType: VoiceLatencyGeminiVoiceActivityType;
    /** True while the browser still considers the guest utterance active. */
    localSpeechActive?: boolean;
  }): void;
  markGeminiGenerationComplete(voiceTurnId?: string | null): void;
  markGeminiTurnComplete(voiceTurnId?: string | null): void;
  markGeminiInterrupted(voiceTurnId?: string | null, details?: { localSpeechActive?: boolean }): void;
  markToolBatchStart(input: {
    voiceTurnId?: string | null;
    toolNames: string[];
    toolCount: number;
  }): void;
  markToolCallReceived(input: {
    voiceTurnId?: string | null;
    tool: string;
    callId?: string | null;
  }): void;
  markToolClientExecStart(input: {
    voiceTurnId?: string | null;
    tool: string;
    callId?: string | null;
  }): void;
  markToolCallableRequest(input: {
    voiceTurnId?: string | null;
    tool: string;
    callId?: string | null;
  }): void;
  markToolCallableResponse(input: {
    voiceTurnId?: string | null;
    tool: string;
    callId?: string | null;
    clientRoundTripMs: number;
    ok: boolean;
  }): void;
  markToolExecution(input: {
    voiceTurnId?: string | null;
    tool: string;
    callId?: string | null;
    durationMs: number;
    ok: boolean;
  }): void;
  markToolResultSent(input?: {
    voiceTurnId?: string | null;
    toolCount?: number;
    toolNames?: string[];
  }): void;
  markResponseStarted(input?: {
    voiceTurnId?: string | null;
    source?: "model_turn" | "audio_chunk" | "output_transcription";
  }): void;
  markAudioChunkArrived(voiceTurnId?: string | null): void;
  observeScheduledChunk(input: {
    voiceTurnId?: string | null;
    previousCursor: number;
    startAt: number;
    currentTime: number;
    leadSeconds: number;
    isFirstChunkOfTurn: boolean;
  }): void;
  markFirstAudioPlaybackStarted(input?: {
    voiceTurnId?: string | null;
    scheduledStartAt?: number;
    currentTime?: number;
  }): void;
  invalidate(reason: string): void;
  reset(): void;
}

/**
 * Client-side turn clock for Native Live Voice latency metrics.
 *
 * Local RMS silence (~650ms) is NOT Gemini's speech-end. Prefer
 * `voice_latency_local_silence_detected` vs `voice_latency_gemini_voice_activity`
 * (ACTIVITY_END) when both are present. Existing `voice_latency_speech_end` remains
 * as the speech→* span anchor for comparison with prior runs.
 */
export function createVoiceLatencyTracker(
  now: () => number = () => performance.now(),
  emit: VoiceLatencyEmitter = defaultEmitter,
): VoiceLatencyTracker {
  let sessionId: string | null = null;
  let voiceTurnId: string | null = null;
  /** False after interrupt/stop until the next beginUtterance. */
  let measuring = false;
  let browserSilenceTimerMs = 650;
  let vadProfile: string | null = null;
  let vadEndOfSpeechSensitivity: string | null = null;
  let vadSilenceDurationMs: number | null = null;
  let vadConfigEmitted = false;
  let speechEndAt: number | null = null;
  let speechEndWallMs: number | null = null;
  let speechEndSource: VoiceLatencySpeechEndSource | null = null;
  let lastClientAudioSentAt: number | null = null;
  let lastClientAudioWallMs: number | null = null;
  let clientAudioStoppedAt: number | null = null;
  let clientAudioStoppedWallMs: number | null = null;
  let awaitingFirstAudioAfterSpeech = false;
  let speechEndToToolEmitted = false;
  let toolResultSentAt: number | null = null;
  let toolResultToolCount = 0;
  let awaitingAudioAfterTools = false;
  let hadToolsThisUtterance = false;
  let audioChunksThisTurn = 0;
  let responseStartedEmitted = false;
  let firstAudioReceivedEmitted = false;
  let firstAudioScheduledEmitted = false;
  let firstAudioPlaybackStartedEmitted = false;
  let geminiActivityEndAt: number | null = null;
  let geminiActivityEndWallMs: number | null = null;
  let activityEndDuringLocalSpeech: boolean | null = null;
  let firstAudioAt: number | null = null;
  let firstAudioWallMs: number | null = null;

  const baseFields = (): VoiceLatencyLogFields => ({
    sessionId,
    voiceTurnIdPrefix: voiceTurnIdPrefix(voiceTurnId),
    // Wall clock for cross-log correlation; durations use monotonic `now()`.
    atMs: Date.now(),
  });

  const toolFields = (tool: string, callId?: string | null): VoiceLatencyLogFields => ({
    tool: String(tool ?? "").slice(0, 80),
    callIdPrefix: callIdPrefix(callId),
  });

  const adoptVoiceTurn = (next: string | null | undefined) => {
    const id = String(next ?? "").trim();
    if (id) voiceTurnId = id;
  };

  const clearPending = () => {
    measuring = false;
    speechEndAt = null;
    speechEndWallMs = null;
    speechEndSource = null;
    lastClientAudioSentAt = null;
    lastClientAudioWallMs = null;
    awaitingFirstAudioAfterSpeech = false;
    speechEndToToolEmitted = false;
    toolResultSentAt = null;
    toolResultToolCount = 0;
    awaitingAudioAfterTools = false;
    hadToolsThisUtterance = false;
    audioChunksThisTurn = 0;
    responseStartedEmitted = false;
    firstAudioReceivedEmitted = false;
    firstAudioScheduledEmitted = false;
    firstAudioPlaybackStartedEmitted = false;
    geminiActivityEndAt = null;
    geminiActivityEndWallMs = null;
    activityEndDuringLocalSpeech = null;
    firstAudioAt = null;
    firstAudioWallMs = null;
  };

  const eosFields = (): VoiceLatencyLogFields => ({
    lastMeaningfulGuestAudioAtMs: lastClientAudioWallMs,
    browserSilenceDetectedAtMs: speechEndWallMs,
    clientAudioStoppedAtMs: clientAudioStoppedWallMs,
    geminiActivityEndAtMs: geminiActivityEndWallMs,
    firstResponseAudioAtMs: firstAudioWallMs,
    last_guest_audio_to_activity_end: signedDurationMs(lastClientAudioSentAt, geminiActivityEndAt),
    browser_silence_to_activity_end: signedDurationMs(speechEndAt, geminiActivityEndAt),
    activity_end_to_first_audio: signedDurationMs(geminiActivityEndAt, firstAudioAt),
    last_guest_audio_to_first_audio: signedDurationMs(lastClientAudioSentAt, firstAudioAt),
    audioUploadContinues: clientAudioStoppedAt === null,
    activityEndObserved: geminiActivityEndAt !== null,
    possiblePrematureEnd: activityEndDuringLocalSpeech === true,
    possibleMissedActivityEnd: firstAudioAt !== null && geminiActivityEndAt === null,
  });

  const emitEosSpans = (stage: "local_silence" | "activity_end" | "first_audio") => {
    emit(VOICE_LATENCY_EVENTS.eosSpans, {
      ...baseFields(),
      stage,
      vadProfile,
      endOfSpeechSensitivity: vadEndOfSpeechSensitivity,
      silenceDurationMs: vadSilenceDurationMs,
      browserSilenceTimerMs,
      ...eosFields(),
    });
  };

  const emitClientLastAudioSent = () => {
    if (lastClientAudioSentAt === null) return;
    const t = now();
    emit(VOICE_LATENCY_EVENTS.clientLastAudioSent, {
      ...baseFields(),
      sinceLastAudioSentMs: safeDurationMs(lastClientAudioSentAt, t),
    });
  };

  return {
    setSession(nextSessionId) {
      sessionId = String(nextSessionId ?? "").trim() || null;
    },

    setEndOfSpeechConfig(input) {
      browserSilenceTimerMs = Math.max(0, Math.round(input.browserSilenceTimerMs));
      vadProfile = String(input.vadProfile ?? "").slice(0, 40) || null;
      vadEndOfSpeechSensitivity = String(input.endOfSpeechSensitivity ?? "").slice(0, 80) || null;
      vadSilenceDurationMs = Number.isFinite(input.silenceDurationMs) ? Math.round(input.silenceDurationMs) : null;
      if (vadConfigEmitted) return;
      vadConfigEmitted = true;
      emit(VOICE_LATENCY_EVENTS.vadConfig, {
        ...baseFields(),
        vadProfile,
        endOfSpeechSensitivity: vadEndOfSpeechSensitivity,
        silenceDurationMs: vadSilenceDurationMs,
        browserSilenceTimerMs,
        audioUploadOnBrowserSilence: "continues",
      });
    },

    beginUtterance(nextVoiceTurnId) {
      // Drop incomplete spans from the previous utterance rather than emitting
      // partial durations after barge-in or a new guest turn.
      clearPending();
      measuring = true;
      adoptVoiceTurn(nextVoiceTurnId);
    },

    markClientAudioSent(nextVoiceTurnId) {
      if (!measuring) return;
      adoptVoiceTurn(nextVoiceTurnId);
      lastClientAudioSentAt = now();
      lastClientAudioWallMs = Date.now();
    },

    markSpeechEnd(source, nextVoiceTurnId) {
      adoptVoiceTurn(nextVoiceTurnId);
      if (speechEndAt !== null) return;
      measuring = true;
      const t = now();
      speechEndAt = t;
      speechEndWallMs = Date.now();
      speechEndSource = source;
      awaitingFirstAudioAfterSpeech = true;
      speechEndToToolEmitted = false;
      audioChunksThisTurn = 0;
      responseStartedEmitted = false;
      firstAudioReceivedEmitted = false;
      firstAudioScheduledEmitted = false;
      firstAudioPlaybackStartedEmitted = false;

      if (source === "local_silence") {
        emitClientLastAudioSent();
        emit(VOICE_LATENCY_EVENTS.localSilenceDetected, {
          ...baseFields(),
          silenceTimerMs: browserSilenceTimerMs,
          lastMeaningfulGuestAudioAtMs: lastClientAudioWallMs,
          browserSilenceDetectedAtMs: speechEndWallMs,
          clientAudioStoppedAtMs: clientAudioStoppedWallMs,
          audioUploadContinues: clientAudioStoppedAt === null,
        });
      }

      emit(VOICE_LATENCY_EVENTS.speechEnd, {
        ...baseFields(),
        source,
      });
      if (source === "local_silence" || source === "hold_release") emitEosSpans("local_silence");
    },

    markClientAudioStreamEnd(reason) {
      clientAudioStoppedAt = now();
      clientAudioStoppedWallMs = Date.now();
      emit(VOICE_LATENCY_EVENTS.clientAudioStreamEnd, {
        ...baseFields(),
        reason: String(reason ?? "").slice(0, 80),
        clientAudioStoppedAtMs: clientAudioStoppedWallMs,
      });
    },

    markGeminiVoiceActivity({ voiceTurnId: nextVoiceTurnId, activityType, localSpeechActive }) {
      adoptVoiceTurn(nextVoiceTurnId);
      const t = now();
      const type = activityType || "UNKNOWN";
      if (type === "ACTIVITY_END") {
        geminiActivityEndAt = t;
        geminiActivityEndWallMs = Date.now();
        activityEndDuringLocalSpeech = localSpeechActive === true;
      }
      emit(VOICE_LATENCY_EVENTS.geminiVoiceActivity, {
        ...baseFields(),
        activityType: type,
        sinceLocalSpeechEndMs: speechEndAt !== null ? safeDurationMs(speechEndAt, t) : null,
        sinceLastClientAudioMs: lastClientAudioSentAt !== null
          ? safeDurationMs(lastClientAudioSentAt, t)
          : null,
        localSpeechActive: localSpeechActive ?? null,
        ...(type === "ACTIVITY_END" ? eosFields() : {}),
      });
      if (type === "ACTIVITY_END") emitEosSpans("activity_end");
    },

    markGeminiGenerationComplete(nextVoiceTurnId) {
      if (!measuring) return;
      adoptVoiceTurn(nextVoiceTurnId);
      const t = now();
      emit(VOICE_LATENCY_EVENTS.geminiGenerationComplete, {
        ...baseFields(),
        sinceLocalSpeechEndMs: speechEndAt !== null ? safeDurationMs(speechEndAt, t) : null,
        sinceToolResultMs: toolResultSentAt !== null ? safeDurationMs(toolResultSentAt, t) : null,
      });
    },

    markGeminiTurnComplete(nextVoiceTurnId) {
      adoptVoiceTurn(nextVoiceTurnId);
      emit(VOICE_LATENCY_EVENTS.geminiTurnComplete, {
        ...baseFields(),
        hadTools: hadToolsThisUtterance,
      });
    },

    markGeminiInterrupted(nextVoiceTurnId, details) {
      adoptVoiceTurn(nextVoiceTurnId);
      emit(VOICE_LATENCY_EVENTS.geminiInterrupted, {
        ...baseFields(),
        localSpeechActive: details?.localSpeechActive ?? null,
      });
    },

    markToolBatchStart({ voiceTurnId: nextVoiceTurnId, toolNames, toolCount }) {
      adoptVoiceTurn(nextVoiceTurnId);
      measuring = true;
      hadToolsThisUtterance = true;
      if (!speechEndToToolEmitted && speechEndAt !== null) {
        const t = now();
        const durationMs = safeDurationMs(speechEndAt, t);
        if (durationMs !== null) {
          speechEndToToolEmitted = true;
          emit(VOICE_LATENCY_EVENTS.speechEndToToolStart, {
            ...baseFields(),
            durationMs,
            speechEndSource,
            sinceGeminiActivityEndMs: geminiActivityEndAt !== null
              ? safeDurationMs(geminiActivityEndAt, t)
              : null,
            toolCount,
            toolNames: toolNames.filter(Boolean).slice(0, 8).join(","),
          });
        }
      }
    },

    markToolCallReceived({ voiceTurnId: nextVoiceTurnId, tool, callId }) {
      adoptVoiceTurn(nextVoiceTurnId);
      const fields = {
        ...baseFields(),
        ...toolFields(tool, callId),
        argsDelivery: "complete_in_toolCall",
      };
      emit(VOICE_LATENCY_EVENTS.toolCallReceived, fields);
      // Gemini Live delivers complete args inside toolCall; there is no separate
      // streamed-arguments-done event on this API surface.
      emit(VOICE_LATENCY_EVENTS.toolArgsCompleted, fields);
    },

    markToolClientExecStart({ voiceTurnId: nextVoiceTurnId, tool, callId }) {
      adoptVoiceTurn(nextVoiceTurnId);
      emit(VOICE_LATENCY_EVENTS.toolClientExecStart, {
        ...baseFields(),
        ...toolFields(tool, callId),
      });
    },

    markToolCallableRequest({ voiceTurnId: nextVoiceTurnId, tool, callId }) {
      adoptVoiceTurn(nextVoiceTurnId);
      emit(VOICE_LATENCY_EVENTS.toolCallableRequest, {
        ...baseFields(),
        ...toolFields(tool, callId),
      });
    },

    markToolCallableResponse({
      voiceTurnId: nextVoiceTurnId,
      tool,
      callId,
      clientRoundTripMs,
      ok,
    }) {
      adoptVoiceTurn(nextVoiceTurnId);
      emit(VOICE_LATENCY_EVENTS.toolCallableResponse, {
        ...baseFields(),
        ...toolFields(tool, callId),
        clientRoundTripMs: Math.max(0, Math.round(clientRoundTripMs)),
        ok,
      });
    },

    markToolExecution({ voiceTurnId: nextVoiceTurnId, tool, callId, durationMs, ok }) {
      adoptVoiceTurn(nextVoiceTurnId);
      emit(VOICE_LATENCY_EVENTS.toolExecution, {
        ...baseFields(),
        ...toolFields(tool, callId),
        durationMs: Math.max(0, Math.round(durationMs)),
        ok,
        side: "client",
      });
    },

    markToolResultSent({ voiceTurnId: nextVoiceTurnId, toolCount, toolNames } = {}) {
      adoptVoiceTurn(nextVoiceTurnId);
      toolResultSentAt = now();
      toolResultToolCount = Math.max(0, Number(toolCount) || 0);
      awaitingAudioAfterTools = true;
      // Post-tool model reply is a new response phase for receive/schedule/playback.
      responseStartedEmitted = false;
      firstAudioReceivedEmitted = false;
      firstAudioScheduledEmitted = false;
      firstAudioPlaybackStartedEmitted = false;
      audioChunksThisTurn = 0;
      emit(VOICE_LATENCY_EVENTS.toolResultSent, {
        ...baseFields(),
        toolCount: toolResultToolCount,
        toolNames: (toolNames ?? []).filter(Boolean).slice(0, 8).join(",") || undefined,
      });
    },

    markResponseStarted({ voiceTurnId: nextVoiceTurnId, source } = {}) {
      if (!measuring) return;
      adoptVoiceTurn(nextVoiceTurnId);
      if (responseStartedEmitted) return;
      responseStartedEmitted = true;
      const t = now();
      emit(VOICE_LATENCY_EVENTS.responseStarted, {
        ...baseFields(),
        source: source ?? "model_turn",
        sinceLocalSpeechEndMs: speechEndAt !== null ? safeDurationMs(speechEndAt, t) : null,
        sinceToolResultMs: toolResultSentAt !== null ? safeDurationMs(toolResultSentAt, t) : null,
        hadTools: hadToolsThisUtterance,
      });
    },

    markAudioChunkArrived(nextVoiceTurnId) {
      adoptVoiceTurn(nextVoiceTurnId);
      if (!measuring) return;
      const t = now();

      if (!responseStartedEmitted) {
        responseStartedEmitted = true;
        emit(VOICE_LATENCY_EVENTS.responseStarted, {
          ...baseFields(),
          source: "audio_chunk",
          sinceLocalSpeechEndMs: speechEndAt !== null ? safeDurationMs(speechEndAt, t) : null,
          sinceToolResultMs: toolResultSentAt !== null ? safeDurationMs(toolResultSentAt, t) : null,
          hadTools: hadToolsThisUtterance,
        });
      }

      if (!firstAudioReceivedEmitted) {
        firstAudioReceivedEmitted = true;
        const firstSample = firstAudioAt === null;
        if (firstSample) {
          firstAudioAt = t;
          firstAudioWallMs = Date.now();
        }
        emit(VOICE_LATENCY_EVENTS.firstAudioReceived, {
          ...baseFields(),
          sinceLocalSpeechEndMs: speechEndAt !== null ? safeDurationMs(speechEndAt, t) : null,
          sinceToolResultMs: toolResultSentAt !== null ? safeDurationMs(toolResultSentAt, t) : null,
          hadTools: hadToolsThisUtterance,
          ...eosFields(),
        });
        if (firstSample) emitEosSpans("first_audio");
      }

      if (awaitingAudioAfterTools && toolResultSentAt !== null) {
        const durationMs = safeDurationMs(toolResultSentAt, t);
        if (durationMs !== null) {
          emit(VOICE_LATENCY_EVENTS.toolResultToAudio, {
            ...baseFields(),
            durationMs,
            toolCount: toolResultToolCount,
          });
        }
        awaitingAudioAfterTools = false;
        toolResultSentAt = null;
        toolResultToolCount = 0;
      }

      if (awaitingFirstAudioAfterSpeech && speechEndAt !== null) {
        const durationMs = safeDurationMs(speechEndAt, t);
        if (durationMs !== null) {
          emit(VOICE_LATENCY_EVENTS.speechEndToFirstAudio, {
            ...baseFields(),
            durationMs,
            speechEndSource,
            hadTools: hadToolsThisUtterance,
          });
        }
        awaitingFirstAudioAfterSpeech = false;
        // New model reply after guest speech — restart gap accounting.
        audioChunksThisTurn = 0;
      }
    },

    observeScheduledChunk({
      voiceTurnId: nextVoiceTurnId,
      previousCursor,
      startAt,
      currentTime,
      leadSeconds,
      isFirstChunkOfTurn,
    }) {
      adoptVoiceTurn(nextVoiceTurnId);
      if (!measuring) return;
      audioChunksThisTurn += 1;

      if ((isFirstChunkOfTurn || audioChunksThisTurn <= 1) && !firstAudioScheduledEmitted) {
        firstAudioScheduledEmitted = true;
        const leadMs = Math.max(0, Math.round((startAt - currentTime) * 1000));
        emit(VOICE_LATENCY_EVENTS.firstAudioScheduled, {
          ...baseFields(),
          leadMs,
          targetLeadMs: Math.round(leadSeconds * 1000),
          sinceFirstAudioReceivedMs: null,
        });
      }

      if (isFirstChunkOfTurn || audioChunksThisTurn <= 1) return;

      const scheduledGapMs = Math.max(0, Math.round((startAt - previousCursor) * 1000));
      const leadMs = Math.max(0, Math.round((startAt - currentTime) * 1000));
      const underrun = leadMs < AUDIO_UNDERRUN_LEAD_MS;
      if (scheduledGapMs < AUDIO_GAP_LOG_THRESHOLD_MS && !underrun) return;

      emit(VOICE_LATENCY_EVENTS.audioGap, {
        ...baseFields(),
        gapMs: scheduledGapMs,
        leadMs,
        targetLeadMs: Math.round(leadSeconds * 1000),
        underrun,
      });
    },

    markFirstAudioPlaybackStarted({
      voiceTurnId: nextVoiceTurnId,
      scheduledStartAt,
      currentTime,
    } = {}) {
      adoptVoiceTurn(nextVoiceTurnId);
      if (!measuring || firstAudioPlaybackStartedEmitted) return;
      firstAudioPlaybackStartedEmitted = true;
      emit(VOICE_LATENCY_EVENTS.firstAudioPlaybackStarted, {
        ...baseFields(),
        scheduledStartAt: scheduledStartAt ?? null,
        audioContextCurrentTime: currentTime ?? null,
        note: "AudioContext schedule time reached; audible output may still depend on device/OS buffering.",
      });
    },

    invalidate(_reason) {
      clearPending();
    },

    reset() {
      sessionId = null;
      voiceTurnId = null;
      browserSilenceTimerMs = 650;
      vadProfile = null;
      vadEndOfSpeechSensitivity = null;
      vadSilenceDurationMs = null;
      vadConfigEmitted = false;
      clientAudioStoppedAt = null;
      clientAudioStoppedWallMs = null;
      clearPending();
    },
  };
}
