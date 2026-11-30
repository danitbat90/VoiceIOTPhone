# Phase 2 — Gemini free-tier pilot

This build installs Gemini as a real provider behind the existing provider abstraction. It preserves the same server-side Agent Gateway, canonical Firestore tools, order validation, anti-hallucination rules, conversation memory, human handoff, and multilingual message model.

## Installed Gemini adapters

- **AgentProvider:** `GEMINI` using the stable `gemini-3.5-flash-lite` model by default.
- **TranslationProvider:** `GEMINI` using `gemini-3.5-flash-lite` by default.
- **VoiceProvider / TranscriptionProvider / TTSProvider:** `GEMINI` using `gemini-3.1-flash-live-preview` and the `Aoede` voice by default.
- **Knowledge mode for the free preset:** `FIRESTORE`. This keeps the advisory Knowledge Base working without requiring an OpenAI Vector Store or `OPENAI_API_KEY`.

The Gemini Live adapter is deliberately **presentation-only**. It receives no menu/order tools. Guest speech is transcribed into the normal conversation stream; the trusted Agent Gateway performs the business turn; only the already-approved server response is sent back to Gemini Live for speech output.

## Configure the secret

Create a Gemini API key in Google AI Studio, then store it only in Firebase Secret Manager:

```bash
npx firebase functions:secrets:set GEMINI_API_KEY --project voiceiotwaiter
```

Do not put `GEMINI_API_KEY` in a Vite environment variable, Firestore, source code, or the browser. The client receives a short-lived Gemini Live ephemeral token only after the Firebase callable re-validates the authenticated paired device, restaurant, branch, table, active conversation, and `voiceEnabled` status.

Deploy Functions after setting the secret:

```bash
npm run deploy:functions
```

## Enable the free-pilot configuration

1. Open **Manager Console → Knowledge Base / AI**.
2. Click **Use Gemini free defaults**.
3. Confirm AI is enabled.
4. Keep **Knowledge retrieval = Firestore only** during the free test.
5. In the restaurant profile, enable **Voice** if you want to test Live audio.
6. Open Guest Web for a table and start a conversation.

The preset saves:

```text
AgentProvider        GEMINI
Agent model          gemini-3.5-flash-lite
Temperature          0.1
VoiceProvider        GEMINI
Realtime model       gemini-3.1-flash-live-preview
Realtime voice       Aoede
Transcription        GEMINI
TTS                  GEMINI
Translation          GEMINI
Translation model    gemini-3.5-flash-lite
Knowledge retrieval  FIRESTORE
```

## Safety properties preserved

Gemini cannot bypass the business safety layer. The existing rules remain in force:

1. Never invent menu data.
2. Business actions use canonical IDs rather than names.
3. The model never owns canonical prices or totals.
4. Retrieve before answering factual restaurant questions.
5. Recommendations are not transactions.
6. Validate every business action server-side.
7. Fail closed when evidence is missing, especially for allergens/ingredients.

The backend still owns prices, availability, modifiers, order state, verified allergen/ingredient facts, and the final write to Firestore.

## Free-tier caveat

The free Gemini Developer API tier is suitable for development/demo traffic subject to Google's current quotas and model availability. Google states that content sent on the free tier may be used to improve its products. Use synthetic/demo restaurant conversations for this phase rather than real sensitive customer data. Gemini Live is a Preview API, so production rollout should be re-evaluated before a real restaurant pilot.

## OpenAI remains optional

The existing OpenAI Agent/Realtime/Translation adapters are preserved. `OPENAI_API_KEY` is not required for the Gemini + Firestore-only pilot. OpenAI Vector RAG remains an optional later path and still requires its own OpenAI secret when enabled.
