/** Runtime provider contracts. Business logic stays outside adapters. */
export const PROVIDER_IDS = Object.freeze({
  agent: ["OPENAI", "GEMINI", "ANTHROPIC", "CUSTOM"],
  voice: ["OPENAI", "ELEVENLABS", "DEEPGRAM", "GEMINI", "CUSTOM"],
  transcription: ["OPENAI", "DEEPGRAM", "GEMINI", "CUSTOM"],
  tts: ["OPENAI", "ELEVENLABS", "DEEPGRAM", "GEMINI", "CUSTOM"],
  translation: ["OPENAI", "GEMINI", "CUSTOM", "NONE"],
});
