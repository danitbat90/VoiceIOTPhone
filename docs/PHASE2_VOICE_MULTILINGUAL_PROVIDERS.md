# Phase 2 — Multilingual Voice & Provider Architecture

## Goal

Add real multilingual voice capability without giving the realtime/audio provider any authority over restaurant truth or order mutations. Voice is a presentation and transport layer around the same grounded Agent Gateway, Safe Tool Layer, Firestore data, human handoff, and anti-hallucination controls already used by text chat.

## Provider abstractions

The shared `packages/ai-providers` package defines independent contracts for:

- `AgentProvider` — reasoning/tool orchestration.
- `VoiceProvider` — realtime microphone/speaker session lifecycle.
- `TranscriptionProvider` — speech-to-text.
- `TtsProvider` — text-to-speech.
- `TranslationProvider` — faithful message translation/language detection.

Provider identifiers are intentionally broader than the adapters installed today so future adapters can be added without changing restaurant business logic.

| Capability | Installed adapter | Contract-ready future IDs |
| --- | --- | --- |
| Agent | OpenAI Responses; Gemini `generateContent` | Anthropic, Custom |
| Voice realtime | OpenAI Realtime; Gemini Live | ElevenLabs, Deepgram, Custom |
| Transcription | OpenAI Realtime; Gemini Live input transcription | Deepgram, Custom |
| TTS | OpenAI Realtime; verified Gemini Live audio | ElevenLabs, Deepgram, Custom |
| Translation | OpenAI Responses; Gemini structured translation | Custom, None |

Selecting a future provider in configuration does not silently fall back to OpenAI. If an adapter is not installed, the backend fails closed with a provider-not-configured state.

## Critical trust boundary

Realtime audio does **not** receive menu/order business tools.

```text
Microphone
  -> configured realtime provider (OpenAI Realtime or Gemini Live; presentation-only transcription)
  -> Firestore GUEST message
  -> language detection / staff translation
  -> Agent Gateway
  -> Safe Tools / Hybrid RAG
  -> canonical server validation
  -> approved ASSISTANT text
  -> Firestore
  -> configured realtime provider speaks the approved text
```

The audio provider therefore cannot bypass the seven anti-hallucination rules. Price, availability, modifiers, allergen status, order state, confirmation, and mutations still belong to deterministic backend code.

## Multilingual message model

Every public message preserves the original utterance/text. Translation is additive and never replaces the source.

```ts
{
  content: "Je voudrais quelque chose sans noix",
  originalText: "Je voudrais quelque chose sans noix",
  originalLanguage: "fr",
  detectedLanguage: "fr",
  responseLanguage: "fr",

  staffTranslation: {
    text: "אני רוצה משהו ללא אגוזים",
    language: "he",
    provider: "OPENAI"
  },

  guestTranslation: null,
  translationStatus: "READY",
  translationError: null,

  voice: {
    provider: "OPENAI",
    providerItemId: "..."
  }
}
```

`originalText` is immutable from the device's point of view. A paired device may submit only its source message and optional safe voice metadata. It cannot submit its own staff translation or claim a backend-detected language.

## Conversation language state

A conversation retains the original `language` field for backwards compatibility and now also tracks:

- `languageMode`: `AUTO` or `LOCKED`.
- `currentGuestLanguage`: the language the agent should currently reply in.
- `lastDetectedLanguage`: the most recently detected guest language.
- `staffLanguage`: the language used for Manager Console translations.

With `AUTO`, a new guest message may change `currentGuestLanguage` without resetting the session. That supports natural language switching at a table.

## Staff translations

- Guest/AI text is translated for staff when the restaurant has `autoTranslateForStaff=true` and the guest language differs from `staffLanguage`.
- A manager's public reply is translated back to `currentGuestLanguage`; the device renders that guest translation while the Manager Console preserves and shows the manager's original text.
- Translation failures are explicit (`translationStatus=ERROR`) and never overwrite original text.
- Translation is not a source of canonical restaurant facts. It only transforms already-existing message text.

## OpenAI Realtime adapter

`OpenAIRealtimeVoiceProvider` in `packages/ai-providers` uses a short-lived client secret obtained from the authenticated Firebase callable `createRealtimeClientSecret`.

The callable checks:

1. Firebase Authentication is present.
2. The conversation is active.
3. The session belongs to a paired, enabled device whose `authUid` matches the caller and whose restaurant/branch/table assignment still matches the conversation.
4. The restaurant, branch, and table are still active and tenant-consistent.
5. Voice is enabled for the restaurant.
6. The selected realtime/transcription/TTS adapters are installed.

The permanent `OPENAI_API_KEY` remains a Firebase Function Secret and is never returned to the browser. Gemini follows the same boundary with `GEMINI_API_KEY`; the browser receives only a short-lived constrained Gemini Live ephemeral token.

The first adapter enables:

- WebRTC microphone/audio.
- `gpt-realtime` by default.
- realtime input transcription (`gpt-4o-transcribe` default).
- far-field input noise reduction.
- semantic voice activity detection.
- interruption/barge-in.
- speech output of **server-approved text only**.

## Manager Console

`Knowledge Base / AI` now configures the provider layer independently:

- Agent provider/model/temperature.
- Voice provider + realtime model/voice.
- Transcription provider/model.
- TTS provider.
- Translation provider/model.
- Staff language.
- Automatic language detection and staff translation.

`Conversations` displays:

- original message text;
- detected/source language;
- text vs voice channel;
- staff translation;
- guest translation for public staff replies;
- translation errors;
- session current/last/staff language state.

The existing Human Handoff / Resume controls continue to operate on the same conversation stream regardless of language or text/voice input.

## Device Simulator

The AI Waiter screen has two modes. Text mode keeps the typed composer and the Agent Gateway. Live voice asks for a native Gemini Live session and does not send Gemini transcripts back through that gateway. OpenAI Realtime, when selected outside Live voice, still speaks server-approved replies. Public manager replies use `guestTranslation` when staff and guest languages differ. See `NATIVE_LIVE_VOICE_MODE.md`.

Microphone access requires a secure browser context (HTTPS or localhost).

## RAG compatibility

Vector RAG remains advisory and branch-scoped. Syncing the Knowledge Base does not rewrite the chosen Agent Provider. Operational truth continues to come from structured Firestore tools.

## Setup

```bash
npm install
npm install --prefix functions
npx firebase functions:secrets:set OPENAI_API_KEY --project voiceiotwaiter
npx firebase functions:secrets:set GEMINI_API_KEY --project voiceiotwaiter
npm run typecheck
npm run test:frontend
npm run test:functions
npm run test:security
npm run build:hosting
npm run deploy
```

Then:

1. In Manager Console -> `Restaurant profile`, enable **Voice enabled** for the restaurant.
2. Open Manager Console -> `Knowledge Base / AI`.
3. For a no-cost development trial, click **Use Gemini free defaults**; otherwise choose the installed OpenAI providers.
4. Set the staff language for the restaurant/team.
5. Enable AI only after canonical menu/allergen data is ready.

## Deliberate non-goals in this release

- ElevenLabs, Deepgram, Anthropic and Custom are provider contracts/configuration targets, not installed network adapters yet.
- Voice does not perform direct speech-to-speech business reasoning; the grounded text Agent Gateway remains the only business agent.
- Translation does not confer trust on Knowledge Base text or infer allergen safety.


## Gemini Live

Gemini Live is installed as a presentation-only voice adapter using a Firebase-minted, one-use ephemeral token constrained to the configured audio model. It receives no menu/order business tools; transcribed guest speech re-enters the same trusted Agent Gateway.

For `gemini-3.1-flash-live-preview`, incremental approved text is sent through Live `realtimeInput`. Generated audio is buffered rather than played immediately. The adapter also requests output-audio transcription and compares the normalized output transcript with the exact server-approved reply. If they do not match, playback fails closed and the generated audio is discarded. This adds a small amount of latency but keeps the spoken layer aligned with the backend truth boundary.

See `PHASE2_GEMINI_FREE_TIER.md` for the free-pilot setup.


## Native Gemini Live grounding implementation

Gemini Live now runs a native audio-in/audio-out conversation rather than sending each completed guest transcript through the text Agent Gateway for the spoken reply. Its server-locked Live setup exposes read-only grounding tools (`search_menu`, `get_menu_item`, restaurant profile/operations, current order read, and advisory knowledge search). Tool execution is routed through the `executeRealtimeVoiceTool` callable, which re-checks the authenticated paired device, active session, Gemini voice configuration, and a strict read-only allowlist before using the existing canonical Agent tool runtime. The permanent Gemini API key remains server-side; the browser receives only the existing ephemeral Live token.

Order mutations are intentionally not exposed as Gemini Live tools in this change. They must continue through the existing Agent Gateway/order validation flow; the Live model is instructed not to claim that it changed an order.
