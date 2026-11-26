# Phase 2 AI Waiter — Release Validation

## Completed in this workspace

- **35/35 server-side Node tests pass** (`npm test --prefix functions`). This includes the original 28 transaction/grounding/handoff tests plus Gemini/OpenAI provider checks for fail-closed configuration, structured translation, Gemini grounded-agent REST tool schema, and Realtime/Live ephemeral credential constraints.
- Transaction tests cover canonical price/modifier snapshots, malformed price fail-closed behavior, free-form kitchen-instruction rejection, and re-review after editing a pending confirmation.
- Grounding tests cover fabricated evidence, recommendation-vs-transaction separation, explicit guest authorization, allergen/ingredient verification, deterministic safety disclosures, unsupported price/time claims, restaurant-profile/operations retrieval, order confirmation, and human-handoff race protection.
- Provider contracts are implemented independently for Agent, Voice, Transcription, TTS, and Translation. Unsupported configured providers fail closed instead of silently falling back to OpenAI.
- `packages/ai-providers` passes a real TypeScript `tsc` check with TypeScript 5.8.3.
- **52 TypeScript/TSX source files** pass TypeScript syntax parsing.
- All Functions/scripts JavaScript passes `node --check`.
- Root/package/Firebase/index JSON files parse successfully, and the root lockfile includes the new `packages/ai-providers` workspace/link.
- Firestore Rules delimiters are balanced and rule-unit tests include Knowledge Base tenant isolation, advisory-only trust, AI config/vector metadata ownership, sync requests, verification-status enums, and multilingual message-field restrictions.
- Realtime client-secret creation re-checks authenticated device ownership plus current device/restaurant/branch/table active assignment before returning an ephemeral secret.
- Realtime remains presentation-only: semantic VAD uses `create_response=false`, no restaurant/order tools are exposed, and approved backend text is the only content requested for speech output.
- Seed remains non-destructive: `RESET_FIRESTORE_DATA=true` aborts before Auth/Firestore mutations; there are no recursive collection-delete calls.
- Credential scan found no OpenAI/Gemini/private-key secrets in release sources; provider keys remain Firebase Secrets.
- Stale generated hosting/build artifacts were intentionally removed from the release (`dist`, `firebase-hosting`, `*.tsbuildinfo`, debug logs). Rebuild hosting locally after dependency installation so deployed assets match the Gemini-enabled sources.

## Must still run before production deployment

The execution container repeatedly failed internally while installing the complete npm dependency tree, so the full browser TypeScript build, Vitest frontend suites, and Firestore Emulator rule suite were not executable here. Run after a clean local install:

```bash
npm ci
npm install --prefix functions
npm run typecheck
npm run test:frontend
npm run test:functions
npm run test:security
npm run build:hosting
```

Then set the secret for the provider you are deploying (`GEMINI_API_KEY` for the free Gemini pilot, optionally `OPENAI_API_KEY` for OpenAI) and deploy Functions/Firestore/Hosting through the normal release process.

## Pilot safety expectation

This architecture minimizes model authority; it does not make a language model mathematically incapable of every hallucination. Operational truth and transaction writes are constrained server-side, safety-critical menu disclosures are deterministic when verified, Realtime voice cannot call business tools, and uncertainty/provider/validation failures fail closed to clarification or human review. Keep AI disabled until the restaurant's menu verification statuses and pilot test matrix in `PHASE2_AI_WAITER_HYBRID_RAG.md` have been reviewed.


## Gemini provider validation (2026-08-19)

- Gemini agent adapter installed behind the same Agent Gateway and Safe Tool runtime.
- Gemini translation uses structured JSON output and fails closed without `GEMINI_API_KEY`.
- Gemini Live credentials use short-lived, one-use ephemeral tokens constrained to the configured audio model.
- The Device Simulator selects OpenAI Realtime or Gemini Live from the server-issued provider credential; no long-lived provider key is exposed client-side.
- Gemini Live has no restaurant/order business tools and is presentation-only.
- Manager Console includes a Gemini free-pilot preset using Firestore-only Knowledge retrieval.
- Backend/provider suite: **35/35 passing** after Gemini integration, including a mocked Gemini `generateContent` agent turn that validates REST function declarations use `parameters` and the final result is structured.
