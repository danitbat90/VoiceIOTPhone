# AI Agent Gateway

This directory is the trusted server boundary between guest conversations, configured AI providers (OpenAI or Gemini), structured restaurant data, Hybrid RAG, and order writes.

## Current behavior

- A paired device can create only public `GUEST` messages.
- `onGuestConversationMessage` creates idempotent agent runs anchored to the current guest message.
- Manager `RESUME_AI` commands create fresh `MANAGER_RESUME` runs anchored to the current public turn and `controlRevision`.
- OpenAI and Gemini agent adapters are installed behind `providers/registry.js`; each restaurant remains disabled by default until an Owner/Admin explicitly enables AI.
- Gemini uses `GEMINI_API_KEY` as a Firebase Secret and can run the free pilot with Firestore-only Knowledge retrieval, without `OPENAI_API_KEY`.
- If the secret/provider is unavailable, eligible runs remain `WAITING_FOR_PROVIDER`; no fake AI answer is generated.
- Staff internal instructions live in `internalNotes`; devices cannot read them, while the server-side agent context can.
- Takeover, newer public turns, or control changes supersede stale runs so late model responses cannot write.
- Browsers cannot create `ASSISTANT` messages. AI replies and order mutations are applied with the Admin SDK only after grounding and canonical transaction validation.

## Grounded provider architecture

The provider has strict server tools for canonical menu/order/operations/session retrieval plus advisory Knowledge Base retrieval. The model receives a lean context instead of the whole menu. Tool evidence is tracked as `CANONICAL`, `ADVISORY`, or `SESSION` and recorded on `agentRuns` for Manager debug.

Order mutations use immutable IDs and are re-read inside the Firestore transaction. The backend owns price, modifier deltas, totals, availability, order state, and confirmation transitions. Unsupported or unverified facts fail closed to clarification/human review.

See `../docs/PHASE2_AI_WAITER_HYBRID_RAG.md` for the complete trust model, seven anti-hallucination rules, RAG design, verification statuses, and pilot test matrix.

## Provider configuration

Deploying these 2nd-generation functions requires the Firebase Blaze plan. Bind
production keys through Firebase Secret Manager after explicitly selecting and
verifying the project:

```bash
export FIREBASE_PROJECT_ID=your-project-id
npx firebase functions:secrets:set OPENAI_API_KEY --project "$FIREBASE_PROJECT_ID"
npx firebase functions:secrets:set GEMINI_API_KEY --project "$FIREBASE_PROJECT_ID"
export CONFIRM_PRODUCTION_DEPLOY="$FIREBASE_PROJECT_ID"
npm run deploy:functions
```

For local emulator runs (`npm run emulators:conversation`), put the same secret names in `functions/.secret.local` (gitignored). Never put provider keys in `VITE_*` env vars.

Then enable AI per restaurant in Manager Console → **Knowledge Base / AI**. Never expose model credentials to the device, Manager browser, Vite configuration, or Firestore.

Use Node.js 22 for local checks and deployment packaging. Install Functions
dependencies separately with `npm install --prefix functions`, then run
`npm run test:functions` from the repository root.

## Multilingual voice/provider boundary

The server separates Agent, Realtime Voice, Transcription, TTS, and Translation provider responsibilities. Installed adapters in this release are OpenAI and Gemini. ElevenLabs, Deepgram, Anthropic, and Custom provider IDs fail closed until their adapters are implemented.

Guest live voice uses `createGuestLiveVoiceSecret` and `executeGuestLiveVoiceTool` in `europe-west1`. Those callables authorize the signed-in table participant, not a paired device. Long-lived provider API keys remain Firebase Function Secrets and never enter browser configuration.

Text mode sends typed guest messages through the guest menu assistant. Live voice is a separate phone mode: `createGuestLiveVoiceSecret` mints a Gemini Live token, and `executeGuestLiveVoiceTool` re-checks the participant before running an allowlisted tool. See `../docs/NATIVE_LIVE_VOICE_MODE.md`.

`onGuestConversationMessage` localizes each guest message before processing: original text is preserved, language may be detected, staff translation is stored separately, and the session can update `currentGuestLanguage` in `AUTO` mode. `onStaffOrAssistantConversationMessage` creates guest/staff translations without changing the original public message. Translation failures are explicit and do not fabricate content. Voice transcript retention is enforced from the restaurant document after the current turn is terminal; see `../docs/VOICE_TRANSCRIPT_PRIVACY.md`.

See `../docs/PHASE2_VOICE_MULTILINGUAL_PROVIDERS.md`.
