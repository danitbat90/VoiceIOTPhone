# Pilot hardening 02 - named dish order reference

This patch fixes a real conversation defect discovered during manual pilot testing:

- Assistant discusses a canonical dish such as `Herb salmon`.
- Guest says `אוקיי תוסיף את הסלמון להזמנה`.
- Previously the phrase could be misclassified as menu discovery and end in a generic grounding fallback.

## Changes

- Explicit order commands are excluded from `isMenuDiscoveryQuestion()`.
- Named add commands are detected in Hebrew, English, and Russian command forms.
- Named targets are resolved deterministically against canonical menu identity fields (`name` and `aliases`) rather than descriptions/categories.
- A fresh immediately preceding conversation focus is preferred when it matches the named target.
- A different explicitly named dish can intentionally switch away from the prior focus.
- Multiple canonical matches remain ambiguous and require clarification; the server never guesses.
- Unavailable items still resolve to canonical detail so the provider can explain they are unavailable.
- Exact item detail is prefetched, preserving the existing requirement that `ADD_ITEM` needs detailed canonical evidence and required modifiers.
- Firebase Emulator UI is enabled on port 4000 to make per-turn latency inspection easier during local pilot testing.

## Regression coverage

Added/updated coverage for:

- `אוקיי תוסיף את הסלמון להזמנה`
- `תוסיף לי את הסלמון`
- `אקח את הסלמון`
- `ניקח סלמון`
- `add the salmon to my order`
- `I'll have the salmon`
- switching from a salmon focus to a named burger
- two matching salmon dishes -> clarification
- unavailable named dish
- unknown named dish -> no stale-focus substitution
- explicit named add remains authorized by the safety layer when exact canonical detail is present
- normal menu discovery questions remain discovery questions

The runnable dependency-independent Functions regression suite passes 67/67. Two existing suites (`menuCatalogCache.test.js` and `providers.test.js`) require `firebase-admin`; this execution environment could not finish `npm ci`, so those suites remain environment-blocked rather than assertion-failed.

## Local latency inspection

Run the normal local stack, then open the Emulator UI at `http://127.0.0.1:4000` and navigate:

`Firestore -> conversationSessions -> <sessionId> -> agentRuns -> <runId> -> latency`

Capture several `latency` objects plus the Agent Debug row/provider metrics for comparison.
