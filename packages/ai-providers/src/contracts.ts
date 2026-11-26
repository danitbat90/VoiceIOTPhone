export type AgentProviderId = "OPENAI" | "GEMINI" | "ANTHROPIC" | "CUSTOM";
export type VoiceProviderId = "OPENAI" | "ELEVENLABS" | "DEEPGRAM" | "GEMINI" | "CUSTOM";
export type TranscriptionProviderId = "OPENAI" | "DEEPGRAM" | "GEMINI" | "CUSTOM";
export type TtsProviderId = "OPENAI" | "ELEVENLABS" | "DEEPGRAM" | "GEMINI" | "CUSTOM";
export type TranslationProviderId = "OPENAI" | "GEMINI" | "CUSTOM" | "NONE";

export interface VoiceTranscript {
  text: string;
  provider: VoiceProviderId | TranscriptionProviderId;
  language?: string | null;
  confidence?: number | null;
  providerItemId?: string | null;
  voiceTurnId?: string | null;
  transcriptFinal?: boolean;
}

export interface VoiceSessionConfig {
  sessionId: string;
  language?: string | null;
  responseLanguage?: string | null;
  voice?: string;
  transcriptionModel?: string;
  noiseReduction?: "near_field" | "far_field" | null;
}

export interface VoiceDishPreview {
  menuItemId: string;
  name: string;
  imageUrl: string;
}

export interface VoiceProviderHandlers {
  onReady?: () => void;
  /** Fired when the server resolves the Live session start/sticky language. */
  onSessionLanguage?: (language: string) => void;
  onTranscript: (transcript: VoiceTranscript) => void | Promise<void>;
  /** Live captions of what the assistant is currently saying (null to clear). */
  onAssistantTranscript?: (text: string | null) => void;
  onSpeechStarted?: () => void;
  onSpeechStopped?: () => void;
  onSpeakingChanged?: (speaking: boolean) => void;
  /** Pass null to clear a previously shown dish photo. */
  onDishPreview?: (preview: VoiceDishPreview | null) => void;
  onError?: (error: Error) => void;
}

export interface VoiceProvider {
  readonly id: VoiceProviderId;
  start(config: VoiceSessionConfig, handlers: VoiceProviderHandlers): Promise<void>;
  stop(): Promise<void>;
  interrupt(): void;
  speak(text: string, language?: string | null): Promise<void>;
  isConnected(): boolean;
}

export interface TranscriptionProvider {
  readonly id: TranscriptionProviderId;
  transcribe(input: Blob, language?: string | null): Promise<VoiceTranscript>;
}

export interface TtsProvider {
  readonly id: TtsProviderId;
  speak(text: string, language?: string | null): Promise<void>;
  stop(): void;
}

export interface TranslationRequest {
  text: string;
  sourceLanguage?: string | null;
  targetLanguage: string;
}

export interface TranslationResult {
  text: string;
  sourceLanguage: string | null;
  targetLanguage: string;
  provider: TranslationProviderId;
}

export interface TranslationProvider {
  readonly id: TranslationProviderId;
  translate(request: TranslationRequest): Promise<TranslationResult>;
}

export interface AgentTurnInput {
  sessionId: string;
  messageId: string;
}

export interface AgentProvider<TResult = unknown> {
  readonly id: AgentProviderId;
  runTurn(input: AgentTurnInput): Promise<TResult>;
}

export interface RealtimeClientSecret {
  provider: VoiceProviderId;
  clientSecret: string;
  expiresAt?: number | null;
  model: string;
  voice: string;
  transcriptionModel?: string;
  /** Resolved Live sticky/start language the model was locked to. */
  startLanguage?: string | null;
  /** Locked Gemini Live end-of-speech profile. Measurement only. */
  vadProfile?: "baseline" | "experimental" | null;
  vadSilenceDurationMs?: number | null;
  vadEndOfSpeechSensitivity?: string | null;
}
