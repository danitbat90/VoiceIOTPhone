# Phase 2 - Conversation Menu Focus

## Goal

Make short natural follow-ups such as `תוסיף`, `אני רוצה להוסיף להזמנה`, `add it`, and `I'll have that` refer to the dish the assistant was just discussing, without asking the guest to repeat the dish name.

## Server-side design

The assistant result already contains canonical menu grounding. After every assistant turn the Functions backend derives a small `conversationFocus` object and stores it on the conversation session:

- one cited canonical menu item -> `primaryMenuItemId` is set;
- several cited items -> they are stored as candidates and no primary item is guessed;
- no cited menu item -> focus is cleared so an old dish cannot be reused accidentally.

The focus is only eligible for deterministic reference resolution when its `sourceAssistantMessageId` is the public message immediately before the current guest message. An intervening guest/staff message makes the focus stale.

## Reference resolution

Before generic menu discovery, the server recognizes conservative deictic follow-ups in Hebrew, English, and Russian. If the focus contains one item, `get_menu_item` is executed against the existing menu catalog cache and a `SERVER_RESOLVED_CONVERSATION_REFERENCE` block is supplied to the model.

The model is instructed not to ask which dish the guest means and not to repeat menu search/detail retrieval for that same item. If the guest phrase is a direct add command and required modifiers are already satisfied, the model may emit `ADD_ITEM` immediately using the current guest message as authorization.

If several canonical candidates are in focus, the server emits `SERVER_AMBIGUOUS_CONVERSATION_REFERENCE` and the model asks one concise clarification rather than guessing or escalating to staff.

## Safety

- Focus is derived only from canonical menu evidence cited in the immediately preceding assistant result.
- Stale focus is deliberately ignored.
- The server never bypasses canonical order mutation validation.
- `ADD_ITEM` still re-reads Firestore transactionally, so a dish that became sold out after being discussed cannot be added from stale cache state.
- Required modifier validation remains unchanged.
- A direct add reference still needs the current guest anchor message as `authorizationMessageId`.

## Regression tests

`functions/agent/conversationReference.test.js` covers:

- Hebrew and English reference detection;
- one-item focus resolution;
- multi-item ambiguity;
- stale-focus rejection;
- explicit new dish names not being treated as references;
- focus derivation from one or several canonical menu citations.

After implementation the Functions suite passes 62 tests.
