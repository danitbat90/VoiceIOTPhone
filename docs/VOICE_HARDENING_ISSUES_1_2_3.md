# Voice Hardening - Issues 1, 2 and 3

Baseline: `voice_IOT_waiter_firebase_control_platform-audit-2026-09-10.zip`

## Issue 1 - Voice turn idempotency

Implemented in:
- `packages/ai-providers/src/voiceTurnTracker.ts`
- `packages/ai-providers/src/geminiLive.ts`
- `packages/firebase-data/src/voiceTurn.ts`
- `functions/agent/voiceTurn.js`
- corresponding tests

Highlights:
- Provider item IDs are authoritative when available.
- Gemini keeps a stable opaque voice-turn ID across reconnect/replay windows.
- Canonical message identity is derived deterministically from session + provider + turn identity.
- Partial transcripts do not become order-processing messages.
- Client-provided IDs cannot override an authoritative provider item ID.

## Issue 2 - Transcript privacy for rejected/malformed voice messages

Implemented in:
- `functions/index.js`
- `functions/agent/transcriptPrivacy.js`
- `functions/agent/transcriptPrivacy.test.js`

Highlights:
- Authoritative restaurant privacy policy is loaded/stamped before voice identity rejection.
- Rejected and ignored-partial voice messages still enter privacy cleanup.
- Failure to resolve privacy configuration is fail-closed for voice transcript retention.
- Transcript text copies are scrubbed without deleting order/idempotency metadata.

## Issue 3 - Gemini Live setup and ephemeral-token hardening

Implemented in:
- `packages/ai-providers/src/geminiLive.ts`
- `packages/ai-providers/src/geminiLive.test.ts`
- `functions/providers/realtime/gemini.js`

Highlights:
- Live setup uses `generationConfig.responseModalities` and `generationConfig.speechConfig`.
- Input/output transcription and session resumption remain setup-level configuration.
- Ephemeral token embeds the server-approved Bidi setup and omits a field mask so the server configuration is authoritative.
- Stale OpenAI model/voice values are normalized to Gemini-safe defaults.

## Validation status in this packaging environment

Static inspection confirms the modified files differ from the uploaded baseline and contain the intended fixes.

A clean `npm ci` could not complete in the packaging environment because package-registry access timed out. Therefore dependency-backed Functions/typecheck/emulator tests must be re-run on a machine with working npm access before production deployment.

Recommended local release gate:

```bash
npm ci
npm ci --prefix functions
npm run typecheck
npm run test:contracts
npm run test:frontend
npm run test:functions
npm run test:security
npm run build:hosting
```

For Gemini Live, also run the project's live smoke test with a valid Gemini API credential if present in the repository scripts/documentation.
