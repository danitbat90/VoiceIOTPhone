export const BROWSER_SILENCE_TIMER_MS: number;

export const GEMINI_LIVE_VAD_PROFILE: "baseline" | "experimental";

export const GEMINI_LIVE_VAD_PROFILES: {
  readonly baseline: {
    readonly disabled: false;
    readonly startOfSpeechSensitivity: "START_SENSITIVITY_LOW";
    readonly endOfSpeechSensitivity: "END_SENSITIVITY_LOW";
    readonly prefixPaddingMs: 40;
    readonly silenceDurationMs: 700;
  };
  readonly experimental: {
    readonly disabled: false;
    readonly startOfSpeechSensitivity: "START_SENSITIVITY_LOW";
    readonly endOfSpeechSensitivity: "END_SENSITIVITY_HIGH";
    readonly prefixPaddingMs: 40;
    readonly silenceDurationMs: 400;
  };
};

export function geminiLiveAutomaticActivityDetection(profile?: "baseline" | "experimental"): {
  disabled: false;
  startOfSpeechSensitivity: "START_SENSITIVITY_LOW";
  endOfSpeechSensitivity: "END_SENSITIVITY_LOW" | "END_SENSITIVITY_HIGH";
  prefixPaddingMs: 40;
  silenceDurationMs: number;
};
