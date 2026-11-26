import type {
  RealtimeClientSecret,
  VoiceProvider,
  VoiceProviderHandlers,
  VoiceSessionConfig,
} from "./contracts";
import {
  classifyOpenAIRealtimeTranscriptEvent,
  createVoiceTurnTracker,
  resolveOpenAIVoiceTurnId,
} from "./voiceTurnTracker";

export interface OpenAIRealtimeProviderOptions {
  getClientSecret: (input: VoiceSessionConfig) => Promise<RealtimeClientSecret>;
  audioElement?: HTMLAudioElement;
}

type RealtimeEvent = Record<string, unknown> & { type?: string };

/**
 * Presentation-only OpenAI Realtime adapter.
 *
 * Safety boundary: this adapter does NOT expose restaurant/order tools to the
 * realtime model. Final transcripts are persisted to the normal conversation
 * stream and the existing server Agent Gateway remains the only business brain.
 * Server-approved assistant text can then be spoken through this audio session.
 */
export class OpenAIRealtimeVoiceProvider implements VoiceProvider {
  readonly id = "OPENAI" as const;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private mic: MediaStream | null = null;
  private audio: HTMLAudioElement;
  private handlers: VoiceProviderHandlers | null = null;
  private connected = false;
  private pendingSpeakResolve: (() => void) | null = null;
  private speaking = false;
  private voiceTurns = createVoiceTurnTracker();

  constructor(private readonly options: OpenAIRealtimeProviderOptions) {
    this.audio = options.audioElement ?? new Audio();
    this.audio.autoplay = true;
  }

  isConnected(): boolean {
    return this.connected;
  }

  async start(config: VoiceSessionConfig, handlers: VoiceProviderHandlers): Promise<void> {
    await this.stop();
    this.handlers = handlers;
    let openTimer: number | null = null;
    try {
      const secret = await this.options.getClientSecret(config);
      const pc = new RTCPeerConnection();
      this.pc = pc;
      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) this.audio.srcObject = stream;
      };
      pc.onconnectionstatechange = () => {
        if (["failed", "closed", "disconnected"].includes(pc.connectionState)) {
          this.connected = false;
          this.speaking = false;
          this.handlers?.onSpeakingChanged?.(false);
          this.pendingSpeakResolve?.();
          this.pendingSpeakResolve = null;
        }
      };

      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      this.mic = mic;
      mic.getTracks().forEach((track) => pc.addTrack(track, mic));

      const dc = pc.createDataChannel("oai-events");
      this.dc = dc;
      dc.onmessage = (event) => this.handleEvent(event.data);
      dc.onerror = () => handlers.onError?.(new Error("OpenAI Realtime data channel failed."));

      const opened = new Promise<void>((resolve, reject) => {
        openTimer = window.setTimeout(() => reject(new Error("OpenAI Realtime connection timed out.")), 15000);
        dc.onopen = () => {
          if (openTimer !== null) window.clearTimeout(openTimer);
          openTimer = null;
          this.connected = true;
          this.send({
            type: "session.update",
            session: {
              type: "realtime",
              model: secret.model,
              output_modalities: ["audio"],
              audio: {
                input: {
                  transcription: {
                    model: config.transcriptionModel || secret.transcriptionModel || "gpt-4o-transcribe",
                    ...(config.language ? { language: config.language } : {}),
                  },
                  noise_reduction: config.noiseReduction === null
                    ? null
                    : { type: config.noiseReduction || "far_field" },
                  turn_detection: {
                    type: "semantic_vad",
                    create_response: false,
                    interrupt_response: true,
                  },
                },
                output: { voice: config.voice || secret.voice },
              },
              instructions: [
                "VOICE PRESENTATION LAYER ONLY.",
                "Do not answer the guest from your own restaurant knowledge.",
                "Do not infer prices, menu facts, allergens, availability, or order state.",
                "Input speech is transcribed and routed to a separate server-side waiter engine.",
                "When asked to speak approved text, read that approved text faithfully in the requested language.",
              ].join(" "),
            },
          });
          handlers.onReady?.();
          resolve();
        };
      });

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const response = await fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST",
        body: offer.sdp,
        headers: {
          Authorization: `Bearer ${secret.clientSecret}`,
          "Content-Type": "application/sdp",
        },
      });
      if (!response.ok) throw new Error(`OpenAI Realtime WebRTC handshake failed (${response.status}).`);
      await pc.setRemoteDescription({ type: "answer", sdp: await response.text() });
      await opened;
    } catch (error) {
      if (openTimer !== null) window.clearTimeout(openTimer);
      openTimer = null;
      await this.stop();
      const normalized = error instanceof Error ? error : new Error(String(error));
      handlers.onError?.(normalized);
      throw normalized;
    }
  }

  async stop(): Promise<void> {
    this.connected = false;
    this.speaking = false;
    this.pendingSpeakResolve?.();
    this.pendingSpeakResolve = null;
    this.dc?.close();
    this.dc = null;
    this.pc?.close();
    this.pc = null;
    this.mic?.getTracks().forEach((track) => track.stop());
    this.mic = null;
    this.audio.srcObject = null;
    this.handlers = null;
    this.voiceTurns.reset();
  }

  interrupt(): void {
    if (!this.connected || !this.speaking) return;
    this.send({ type: "response.cancel" });
    this.send({ type: "output_audio_buffer.clear" });
    this.speaking = false;
    this.handlers?.onSpeakingChanged?.(false);
    this.pendingSpeakResolve?.();
    this.pendingSpeakResolve = null;
  }

  async speak(text: string, language?: string | null): Promise<void> {
    const approved = text.trim();
    if (!approved || !this.connected) return;
    this.interrupt();
    const completion = new Promise<void>((resolve) => { this.pendingSpeakResolve = resolve; });
    this.speaking = true;
    this.handlers?.onSpeakingChanged?.(true);
    this.send({
      type: "response.create",
      response: {
        conversation: "none",
        output_modalities: ["audio"],
        instructions: [
          `Speak in ${language || "the language of the approved text"}.`,
          "Read the approved text faithfully. Do not add, remove, summarize, translate, or alter any factual content.",
          "The text has already been validated by the restaurant backend.",
        ].join(" "),
        input: [{
          type: "message",
          role: "user",
          content: [{ type: "input_text", text: `APPROVED_TEXT:\n${approved}` }],
        }],
      },
    });
    await completion;
  }

  private send(payload: Record<string, unknown>): void {
    if (!this.dc || this.dc.readyState !== "open") return;
    this.dc.send(JSON.stringify(payload));
  }

  private handleEvent(raw: string): void {
    let event: RealtimeEvent;
    try { event = JSON.parse(raw) as RealtimeEvent; } catch { return; }
    const type = String(event.type ?? "");
    const transcriptKind = classifyOpenAIRealtimeTranscriptEvent(type);
    if (transcriptKind === "partial") return;
    if (transcriptKind === "final") {
      const transcript = String(event.transcript ?? "").trim();
      if (transcript) {
        const fallbackTurnId = this.voiceTurns.ensureUtteranceId();
        const { providerItemId, voiceTurnId } = resolveOpenAIVoiceTurnId(event, fallbackTurnId);
        this.voiceTurns.markFinalized();
        if (voiceTurnId) {
          void this.handlers?.onTranscript({
            text: transcript,
            provider: "OPENAI",
            language: null,
            providerItemId,
            voiceTurnId,
            transcriptFinal: true,
          });
        }
      }
      return;
    }
    if (type === "input_audio_buffer.speech_started") {
      this.voiceTurns.beginUtterance();
      this.handlers?.onSpeechStarted?.();
    }
    if (type === "input_audio_buffer.speech_stopped") this.handlers?.onSpeechStopped?.();
    if (type === "response.done") {
      this.speaking = false;
      this.handlers?.onSpeakingChanged?.(false);
      this.pendingSpeakResolve?.();
      this.pendingSpeakResolve = null;
    }
    if (type === "error") {
      const error = event.error && typeof event.error === "object" ? event.error as Record<string, unknown> : {};
      this.speaking = false;
      this.handlers?.onSpeakingChanged?.(false);
      this.pendingSpeakResolve?.();
      this.pendingSpeakResolve = null;
      this.handlers?.onError?.(new Error(String(error.message ?? "OpenAI Realtime error.")));
    }
  }
}
