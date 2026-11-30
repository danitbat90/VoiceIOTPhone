# Phase 2 Conversation / AI Foundation

Date: 17 August 2026

This release adds the real conversation surfaces and the trusted server boundary required before connecting an AI model.

## Guest conversation — AI Waiter

The browser virtual-device simulator described in early drafts was removed. Guest conversations run in Guest Web. The original virtual device had two modes:

1. **AI Waiter** — the guest-facing text conversation UI.
2. **Service Request** — the existing structured service-request simulator.

The AI Waiter screen:

- opens/resumes the active conversation for the paired device;
- creates a `conversationSession` on the first guest message;
- writes immutable `GUEST` messages to `conversationSessions/{sessionId}/messages/{messageId}`;
- subscribes to the same message stream for future AI or staff replies;
- shows agent state (`IDLE`, `WAITING`, `RESPONDING`, `NEEDS_HUMAN`, `ERROR`);
- shows a linked order draft in real time;
- keeps the microphone button as a disabled preview so voice can later use the same conversation engine.

## Manager Console — Conversations

Platform Admins, Restaurant Owners, and Shift Managers now have a Conversations view. Shift Managers are branch-scoped.

The view includes:

- recent sessions and table identity;
- live guest/staff/assistant message stream;
- explicit `AI_ACTIVE` / `HUMAN_ACTIVE` control state;
- **Take over** and **Continue with AI** controls;
- public staff replies plus **Send & return to AI**;
- internal AI-only instructions plus **Save & continue with AI**;
- agent state and attention counter;
- structured session summary (including allergies/preferences when populated by the future model);
- linked order draft and totals;
- conversation close action.

Internal instructions are stored separately from the public message stream. They are readable by authorized restaurant staff and the trusted Agent Gateway, but not by the paired guest device.

## Firestore conversation contract

### `conversationSessions/{sessionId}`

Stores stable conversation metadata rather than an ever-growing transcript blob:

- restaurant / branch / table / device identity;
- `TEXT | VOICE` channel;
- session status and language;
- structured summary;
- linked `orderDraftId`;
- agent state;
- `lastMessageId`, role, preview, timestamp, and message count;
- created/updated/closed timestamps.

### `conversationSessions/{sessionId}/messages/{messageId}`

Immutable event stream with:

- role: `GUEST | ASSISTANT | STAFF | SYSTEM`;
- source: `DEVICE | AI | MANAGER | SYSTEM`;
- channel;
- content;
- idempotent `clientMessageId`;
- actor ID and server timestamp.

A paired device is allowed to create only `GUEST/DEVICE` messages. A normal browser cannot create an `ASSISTANT/AI` message.

Message creation and session metadata updates are atomic. Firestore Rules require the new message ID to become the session's `lastMessageId` in the same batch, preventing orphan messages and replaying an old guest message to manipulate counters/state.

## Server-side Agent Gateway

A 2nd-generation Cloud Function (`onGuestConversationMessage`) is triggered for each new guest message.

It:

1. claims an idempotent agent run anchored to the current public turn;
2. records the conversation `controlRevision` with that run;
3. rejects/supersedes stale turns when a newer guest/staff message, takeover, or internal instruction changes the anchor/revision;
4. loads canonical restaurant, branch, table, recent messages, internal staff instructions, menu, modifier, branch-availability, and current-order context;
5. calls the model-provider boundary;
6. validates the returned `AgentTurnResult`;
7. writes an `ASSISTANT` message and structured summary only from the trusted Admin SDK path;
8. applies order-draft mutations using canonical prices/modifiers rather than values supplied by the model.

### Human handoff and resume

A manager takeover moves the session to `HUMAN_ACTIVE` and increments `controlRevision`. Any AI run that started on an older revision becomes `SUPERSEDED`. Guest messages can continue to arrive and are preserved, but the AI does not answer while human control is active.

A manager can then:

- send a public reply and remain in human control;
- send a public reply and atomically return to AI;
- add an internal instruction hidden from the guest and remain in human control;
- add an internal instruction and atomically return to AI; or
- press **Continue with AI** without adding another message.

Returning control to AI creates a fresh `RESUME_AI` command whenever the session has a public anchor message. The command contains the current `anchorMessageId` and new `controlRevision`, and the session points `activeAgentRunId` at that command. This applies after a guest message, after a public staff reply, and after an internal manager instruction. The Functions trigger then starts a fresh `MANAGER_RESUME` run using the latest conversation, order draft, restaurant/menu context, and internal notes.

This means **Send & return to AI**, **Save & continue with AI**, and **Continue with AI** can all make the future provider continue immediately from the manager's latest contribution without resetting the session. If a brand-new session has no public message yet, returning to AI simply arms the session for the first guest turn.

Every in-flight run owns a specific `activeAgentRunId`, anchor message, and control revision. Takeover, a newer guest message, another manager action, or a changed revision makes the older run `SUPERSEDED`, so it cannot write a late reply.

> Historical foundation note: the provider described below was intentionally disabled at this milestone. The current implementation now includes the grounded OpenAI provider and Hybrid RAG described in `PHASE2_AI_WAITER_HYBRID_RAG.md`.

## AI provider status at this milestone

The provider is intentionally **disabled** in this release. `functions/agent/provider.js` is the single insertion point for the future OpenAI/provider adapter.

While disabled:

- guest messages still reach the Agent Gateway;
- the corresponding run becomes `WAITING_FOR_PROVIDER`;
- the session returns to `WAITING`;
- restaurant staff can answer through Human Fallback.

No fake AI response is generated.

## Agent result contract

The future provider returns a structured result with:

- user-facing `reply`;
- intent;
- clarification/human-review flags;
- optional structured `summaryPatch`;
- zero or more constrained actions such as add item, remove item, update quantity, set guest notes, or request human support.

The model does not supply authoritative price snapshots. The server reloads canonical menu data and computes order lines/totals itself.

## Safety / correctness boundaries

- Browser/device cannot create AI messages.
- AI provider credentials never belong in the browser, device, or Firestore.
- Tenant identity is revalidated server-side.
- Disabled restaurant/branch/table and paused/closed kitchen state block ordering actions.
- Unavailable items and invalid modifier selections are rejected.
- Quantity, special-instruction, summary, and action-count limits are enforced.
- A delayed AI turn cannot overwrite a newer guest message, staff reply, takeover, or internal instruction.
- Resume never revives an old run; it creates a fresh run over the latest context.
- Existing orders are editable by the Agent Gateway only while still `DRAFT`.
- Removing the final order line is intentionally rejected until a dedicated cancel/empty-order product flow is implemented.

## Next implementation step

Connect the real model provider in `functions/agent/provider.js`. The provider should receive the existing context object and return the existing `AgentTurnResult` contract. No Device or Manager UI redesign should be required for the text pilot.

After the text agent is stable, add speech-to-text / text-to-speech on top of the same `VOICE` conversation channel and message/agent pipeline.
