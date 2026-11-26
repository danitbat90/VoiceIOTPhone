/**
 * Gemini Live end-of-speech switch.
 *
 * Native Live mints an ephemeral token whose bidiGenerateContentSetup is
 * authoritative. The browser Constrained session sends the model id only, so
 * this module is the configuration Gemini actually uses.
 *
 * Active profile is experimental (END_SENSITIVITY_HIGH, silenceDurationMs 400).
 * Set GEMINI_LIVE_VAD_PROFILE to "baseline" to restore END_SENSITIVITY_LOW
 * and silenceDurationMs 700. Leave every other Live setting as-is.
 *
 * BROWSER_SILENCE_TIMER_MS stays 650. That timer only marks local silence; the
 * browser keeps uploading PCM and does not send audioStreamEnd on a turn.
 */

export const BROWSER_SILENCE_TIMER_MS = 650;

export const GEMINI_LIVE_VAD_PROFILES = Object.freeze({
  baseline: Object.freeze({
    disabled: false,
    startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
    endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
    prefixPaddingMs: 40,
    silenceDurationMs: 700,
  }),
  experimental: Object.freeze({
    disabled: false,
    startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
    endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
    prefixPaddingMs: 40,
    silenceDurationMs: 400,
  }),
});

/** @type {"baseline" | "experimental"} */
export const GEMINI_LIVE_VAD_PROFILE = "experimental";

/**
 * @param {"baseline" | "experimental"} [profile]
 */
export function geminiLiveAutomaticActivityDetection(profile = GEMINI_LIVE_VAD_PROFILE) {
  const selected = GEMINI_LIVE_VAD_PROFILES[profile];
  if (!selected) {
    throw new Error(`Unknown Gemini Live VAD profile "${profile}". Use "baseline" or "experimental".`);
  }
  return { ...selected };
}
