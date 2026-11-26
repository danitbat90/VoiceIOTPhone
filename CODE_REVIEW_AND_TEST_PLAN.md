# Voice IoT Waiter — Agent Reliability and Latency Review

Reviewed project: `voice_IOT_waiter_firebase_control_platform.zip`

## Executive summary

The repeated human takeover is not primarily caused by the UI. The project log contains a concrete backend failure pattern: Gemini invents order-mutation tool names such as `add_item`, `add_item_to_order`, and `add_item_to_order_draft`. The server exposes retrieval tools only, so `functions/agent/tools.js` throws `Unknown agent tool`. The generic catch block in `functions/index.js` converts that exception into a fail-closed result with `REQUEST_HUMAN`, which pauses AI control.

The latency is also real. From 12 non-trivial `onGuestConversationMessage` executions in the supplied Firebase log:

- Minimum: 8.89 seconds
- Median: 11.99 seconds
- Average: 14.61 seconds
- Maximum: 27.02 seconds

The current path can make a translation call, one or more tool-calling Gemini calls, a mandatory final structured-JSON Gemini call, and then retries/model fallback. Those calls are sequential.

## Main defects found

### 1. Hallucinated mutation tools become automatic human handoff

The log contains these failures:

- `Unknown agent tool: add_item_to_order_draft`
- `Unknown agent tool: add_item_to_order`
- `Unknown agent tool: add_item`

The model is told to produce order mutations in `AgentTurnResult.actions`, but only retrieval functions are actually callable. The prompt did not make that boundary strong enough. The runtime then threw an exception instead of returning a correction that the model could recover from.

### 2. Generic technical errors are treated as business reasons for staff takeover

The top-level agent catch block handles provider errors, invalid tool names, response-format errors, and other backend failures with the same human fallback. A temporary Gemini or formatting problem should normally produce a retry/rephrase message while leaving AI active. It should not summon staff automatically.

### 3. Ordinary ingredient-data gaps are escalated like allergen emergencies

When canonical ingredient data is not marked `VERIFIED`, even a non-safety question can trigger human takeover. Allergen and dietary-safety questions should stay strict; ordinary questions such as “What is in this burger?” can instead say that the exact ingredient information is not verified and offer staff help only if the guest asks.

### 4. Translation can add an unnecessary Gemini round trip

The localization path can call the LLM before the main agent even when the message is clearly Hebrew and the staff language is already Hebrew. The same applies to other unambiguous scripts.

### 5. A separate final JSON request is always made

After the tool loop, the original implementation always makes another Gemini request solely to create the final structured `AgentTurnResult`. This adds a full network/model round trip to normal turns.

### 6. Retry behavior can amplify slow requests

The generic Gemini HTTP helper originally allows a long timeout and same-model retries, while the agent also falls back across model candidates. Under overload, this can multiply the total delay.

## Changes included in the improved version

### Reliability

- Clarified in the system instructions that the only callable tools are retrieval tools.
- Explicitly prohibited invented mutation tools such as `add_item` and `add_item_to_order`.
- Clarified that order mutations belong only in `AgentTurnResult.actions`.
- Changed unknown-tool handling from `throw` to a structured tool error. Gemini can now correct itself during the next tool round instead of forcing human takeover.
- Changed generic transient agent/provider failures to a brief retry/rephrase response with AI still active.
- Kept strict human escalation for:
  - explicit guest requests for a person;
  - safety-critical allergen/dietary questions without verified data;
  - genuine service/kitchen actions that cannot be represented safely.
- Changed non-safety missing ingredient information to an honest “not verified” response without automatic takeover.

### Latency

- Added local script detection for Hebrew, Cyrillic, and Arabic, avoiding the translation-provider call when the language is already clear and matches the target language.
- Reduced interactive Gemini request timeout to 20 seconds and removed same-model retry sleeps for agent turns; transient errors move to the next configured model instead.
- Added a guarded Gemini 3 optimization that attempts tool calling and structured output in one request. If the account/model/API path rejects or ignores the combination, the code remembers that and falls back to the existing two-request path.
- Added per-run measurements:
  - provider call count;
  - total provider latency;
  - recovery attempts;
  - combined-structured-output usage;
  - compatibility fallback count.
- Displayed these measurements in the Manager Console Agent Debug panel.

## Validation completed

- JavaScript syntax checks passed for all modified backend files.
- Function test suite: **53 passed, 0 failed**.
- Added regression coverage for the exact failure seen in the supplied log: an invented mutation tool name now recovers instead of throwing.
- Added coverage for same-language script detection and non-safety ingredient questions.

I could not complete the root frontend TypeScript check in this environment because the ZIP's bundled `node_modules/vitest` directory was incomplete. This is a dependency snapshot problem, not a confirmed source-code error. Run `npm ci` and `npm run typecheck` locally before accepting the UI changes.

A live Gemini end-to-end test was not performed because the API key was intentionally not present in the uploaded ZIP. The latency improvement therefore still needs to be measured on your local emulator.

## Safest way to try the changes

1. Back up the current project.
2. Preserve these local files; they are intentionally not included in the improved ZIP:
   - `.env`
   - `functions/.secret.local`
3. Either use the improved source ZIP as a comparison/replacement, or apply the supplied patch to the existing project.
4. Run:

```bash
npm ci
npm run test:functions
npm run typecheck
```

5. Restart the emulators and both Vite apps.
6. Seed emulator Firestore again if it starts empty.

## Manual acceptance tests

1. Ask a normal menu question, for example: `What burgers do you have?`
   - Expected: grounded answer, no staff takeover.
2. Say: `I want a hamburger.`
   - Expected: collect required modifier choices and ask for confirmation; no unknown-tool crash.
3. Confirm the summarized item.
   - Expected: final `ADD_ITEM` action, not a call to an invented `add_item` tool.
4. Ask an ordinary ingredient question where data is incomplete.
   - Expected: honest unverified-data message; AI remains active.
5. Ask an allergen question where safety data is incomplete.
   - Expected: human escalation remains enabled.
6. Explicitly ask for a waiter.
   - Expected: human escalation.
7. In Manager Console → Agent Debug, compare `calls` and `provider` latency across runs.

## Files changed

- `functions/agent/provider.js`
- `functions/agent/tools.js`
- `functions/agent/safety.js`
- `functions/agent/safety.test.js`
- `functions/index.js`
- `functions/providers/agent/gemini.js`
- `functions/providers/geminiHttp.js`
- `functions/providers/providers.test.js`
- `functions/providers/translation/index.js`
- `functions/agent/result.js`
- `packages/firebase-data/src/conversations.ts`
- `packages/firebase-data/src/types.ts`
- `apps/manager-console/src/ConversationsPanel.tsx`
