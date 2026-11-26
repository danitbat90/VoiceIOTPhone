# Native Live Voice Mode

The Device Simulator now exposes separate **Text mode** and **Live voice** experiences. Text mode remains on the existing Agent Gateway path. Live voice explicitly requests a native Gemini Live session and does not route Gemini input transcripts through the text Agent Gateway to generate a second answer.

## User experience

- The mode selector appears in the AI Waiter screen.
- Text mode shows the existing message history and text composer.
- Live voice shows a microphone/orb control and live connection/listening/speaking status. It does not show a text composer.
- Stop the active voice session before switching modes.

## Grounding and security

- The browser requests `createRealtimeClientSecret` with `mode: NATIVE_LIVE`.
- The callable authenticates the paired device and active conversation, checks that restaurant voice is enabled, and returns a short-lived Gemini Live token with a server-locked setup.
- Gemini Live can call grounding tools: `search_menu_with_details`, `search_menu`, `get_menu_item`, `get_restaurant_profile`, `get_restaurant_operations`, `get_order_draft`, and `search_knowledge`.
- It may also call `add_order_item`, `remove_order_item`, and `update_order_item_quantity` after explicit guest confirmation. The server requires `guestConfirmed=true`, a confirming `guestUtterance`, and canonical IDs (`menuItemId` / `lineId` / modifier option IDs), then applies the same canonical order resolver used by Text Mode.
- `executeRealtimeVoiceTool` revalidates device/session ownership and rejects any tool outside the allowlist.
- Live tool callables use a slim context loader (no message/note history), may run in parallel on the client, and warm the process-local menu catalog when a native Live session starts. Grounding still comes only from canonical Firestore menu/ops data.
- The permanent `GEMINI_API_KEY` remains server-side. The existing Text Mode implementation is not changed by this mode selection.
- Live Voice add writes an INTERNAL guest auth message (so the Text Agent Gateway trigger does not fire) and updates the conversation's `orderDraftId` / draft items for the device cart UI.
- Grounding is fail-closed in the locked Live system instruction: the model must not agree to add a named dish/drink unless a menu tool returned an exact match; if search finds nothing, it must say the item is not on the verified menu instead of promising to add it.

End-of-speech sensitivity is switched with one constant. See [Gemini Live end-of-speech profiles](GEMINI_LIVE_VAD.md).

## Configuration and validation

- Enable voice for the restaurant (`voiceEnabled: true`).
- Configure the `GEMINI_API_KEY` Firebase Functions secret.
- Deploy the updated Functions and Hosting code before testing in a deployed environment.
- Test menu grounding with real catalog data (including prices, ingredients, allergens, and availability), verify unknown facts are not guessed, and confirm the Text Mode flow still works.

The implementation has passed JavaScript syntax checks and TypeScript transpilation syntax checks in the available workspace. Full workspace typecheck, automated test suites, deployment, and a live Gemini session still need to be run in an environment with the project dependencies and Firebase/Gemini configuration available.
