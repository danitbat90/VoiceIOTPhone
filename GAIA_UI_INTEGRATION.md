# GAIA tabletop UI integration

## Scope

This change adapts the guest-facing `apps/device-simulator` UI to the visual language of [UnKami/gaia-ui](https://github.com/UnKami/gaia-ui). It does not replace the platform, manager console, Firebase data layer, Cloud Functions Agent Gateway, AI providers, or voice transport.

## What changed

- Added a circular, cream-and-gold tabletop presentation with ambient halo, central leaf/microphone/thinking/speaking states, and a compact guest conversation area.
- Connected the central GAIA orb to the existing `toggleVoice()` flow. It continues to use the existing configured voice provider and the same trusted Agent Gateway path.
- Kept text messaging and the existing conversation transcript. The text composer remains available at the bottom of the circular interface.
- Added an order button that opens the existing live Firestore-backed order draft in an overlay; it does not calculate or mutate order data in the UI.
- Changed the existing session-end action to a confirmed “Reset for next guest” action. It uses the existing `endConversation()` lifecycle to stop voice and close the current session; it does not delete conversation history or order records.
- Preserved the existing language switcher and simulator-only service-request screen.
- Added styling only; no new runtime npm dependencies were introduced.

## Architectural boundaries retained

- Firestore and backend validation remain authoritative for menu, modifiers, prices, order state, and session data.
- Text and voice continue to use the existing Agent Gateway; this UI does not add direct AI tools or direct authoritative order writes.
- Device-to-table assignment is unchanged.
- The manager console is unchanged.

## Verification status

The project archive did not contain a complete installed dependency tree. `npm run typecheck` was attempted but could not complete because the workspace dependencies/types (including `vitest` and `vitest/globals`) are not installed in this environment. The device build and test suites therefore remain **not verified here**. Install dependencies in a normal development environment, then run:

```bash
npm run install:all
npm run typecheck
npm run build:hosting
npm run test:frontend
npm run test:contracts
```

Before production, test the circular layout on the actual device dimensions and verify microphone permission, voice start/stop, interrupted speech, the order overlay, Hebrew/English layout, and the waiter reset flow.

## Packaging note

The supplied archive included a root `.env` file. It was intentionally excluded from this deliverable; `.env.example` is retained. If any real credentials were present in the original archive, rotate them before further use.
