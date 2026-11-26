# Phase 2 Human Handoff and AI Resume

## Goal

Allow restaurant staff to enter an AI conversation safely, answer or instruct the agent, and return control without losing conversation/order context or allowing an older AI turn to write late.

## Control state

`conversationSessions/{sessionId}` uses:

- `controlMode`: `AI_ACTIVE`, `HUMAN_ACTIVE`, or `PAUSED`
- `controlRevision`: monotonically increases on every human control action
- `humanOwnerId`: current human owner while `HUMAN_ACTIVE`
- `activeAgentRunId`: the only agent run currently permitted to write a result
- `lastMessageId` / `lastMessageRole`: public-turn anchor

An agent result is accepted only when its run id, anchor message and control revision still match the live session.

## Manager actions

### Take over

Moves the session to `HUMAN_ACTIVE`, increments `controlRevision`, clears `activeAgentRunId`, and marks the conversation for human attention. Any older AI run becomes stale.

### Send & stay

Writes a public `STAFF` message, keeps `HUMAN_ACTIVE`, increments the revision and keeps the AI suppressed.

### Send & return to AI

Writes a public `STAFF` message, increments the revision, returns to `AI_ACTIVE`, and creates a fresh `RESUME_AI` command anchored to that staff message. The AI provider can therefore continue directly from the manager's answer using the latest context.

### Internal AI instruction

Writes to `internalNotes`, which the device cannot read. Saving without resume takes human control and supersedes any in-flight AI work, ensuring the instruction cannot race with a reply already being generated.

### Save & continue with AI / Continue with AI

Creates an anchored `RESUME_AI` command and a fresh manager-resume run whenever a public anchor exists, regardless of whether the latest public message came from `GUEST`, `STAFF`, or `ASSISTANT`. Saving an internal instruction with resume first persists the hidden note, then the new run reloads the full context including that instruction.

## Context continuity

The resumed agent receives the same conversation session, current order draft, structured summary, recent public messages, internal manager notes, restaurant/branch operational state, menu, modifiers and branch availability. There is no new session and no conversation reset.

## Race-condition protection

A late result is rejected when any of these changed after the run started:

- `controlMode` is no longer `AI_ACTIVE`
- `controlRevision` changed
- `activeAgentRunId` no longer owns the session
- `lastMessageId` moved away from the run's anchor
- for guest-triggered runs, the anchor is no longer the current guest turn

The stale run is recorded as `SUPERSEDED` instead of writing a public assistant message or mutating the order.
