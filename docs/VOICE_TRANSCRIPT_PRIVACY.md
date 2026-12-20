# Voice transcript privacy

Restaurant settings `storeTranscripts` and `transcriptRetentionDays` are enforced by Cloud Functions, not by the Manager UI.

The voice-processing policy below applies to **voice guest transcripts** (`channel: "VOICE"`). Phone guest chat has the separate cleanup flow described below.

Raw microphone audio is streamed to the voice provider and is **not** stored in Firestore or Cloud Storage by VOICE IOT.

## Lifecycle

```
VOICE AUDIO  (not persisted)
    ↓
Voice Provider (Gemini Live / OpenAI Realtime)
    ↓
Final transcript
    ↓
Canonical guest message (needed for the current agent turn)
    ↓
Agent Gateway + safe tools + order mutation
    ↓
Restaurant privacy policy (loaded from restaurants/{id})
       ├── storeTranscripts=true  → keep text until expiresAt
       └── storeTranscripts=false → scrub textual copies after the turn is terminal
    ↓
Message shell + order/audit metadata remain
```

## storeTranscripts = true

- Voice `content` / `originalText` may stay on the guest message.
- The server writes `expiresAt = createdAt + transcriptRetentionDays`.
- Missing or invalid retention becomes **30 days**. Accepted range is **1–365**.
- `cleanupVoiceTranscriptPrivacy` (every 15 minutes) scrubs expired text. Deletion is not instantaneous.

Do **not** put a Firestore TTL policy on `conversationSessions/{id}/messages/{id}`. Deleting the message document would break voice-turn idempotency (the same `voiceTurnId` could create a new message later).

## storeTranscripts = false

- The transcript may exist long enough to localize language, run the agent, and commit the order/reply.
- After a safe terminal outcome (`COMPLETED`, `SUPERSEDED`, rejected identity, exhausted retries), the server scrubs text.
- In-flight turns (`PROCESSING` / active lease) are not scrubbed.
- If immediate scrub fails, `privacyCleanupPending=true` and `privacyScrubEligibleAt` remain so the scheduled job retries.
- Staff translations are not persisted for these voice messages.

## Fields scrubbed

- `content`
- `originalText`
- `staffTranslation`
- `guestTranslation`
- `translationError`
- matching `lastMessagePreview` when it still shows that guest utterance
- verbatim guest speech copied into `summary.summaryText` / `specialRequests`

## Fields retained

- message id / `clientMessageId`
- `channel`, `role`, `source`, timestamps
- `voice.provider`, `voice.voiceTurnId`, `voice.providerItemId`
- privacy snapshot (`storeTranscriptsApplied`, `transcriptRetentionDaysApplied`, `expiresAt`)
- canonical order draft, line items, prices, modifiers, authorization metadata
- operational summary facts such as allergy flags that are not a verbatim transcript

## Setting changes

- New voice messages use the restaurant document at turn time. Clients cannot override it.
- `true → false` enqueues a bounded `transcriptPrivacyJobs` batch so existing retained voice text becomes eligible for scrub. This does not run an unbounded scan on the save request.
- `false → true` applies retention to **new** voice messages. Already-scrubbed messages stay scrubbed.

## Existing data

Use `scripts/apply-transcript-retention.mjs` with `--dry-run` first. It is restaurant-scoped, batched, and does not print transcript text.

## Scheduled function

`cleanupVoiceTranscriptPrivacy` requires Cloud Scheduler (Blaze). Until it is deployed, in-request scrub after each voice turn still runs for `storeTranscripts=false`. Expired retained text waits for the scheduler or the admin script.

## Emulator

The Firestore emulator does not process production TTL. Privacy tests cover stamp/scrub/eligibility logic and security rules. The scheduled function can be invoked manually in the Functions emulator.

## Phone guest chat

The same restaurant retention settings apply to guest chat in an open table
session. Phone guests and authorized staff receive only messages within the
current window. Staff read through the scoped Functions endpoint so the browser
cannot fetch raw transcript documents or bypass a shortened window.

The existing scheduled privacy cleanup also sweeps guest chat documents.
It removes expired rows, deletes empty or disabled threads, and uses the
parent table session to verify tenant scope. It uses a bounded resumable scan
so idle or legacy threads are cleaned even when they have no expiration field.
Order, payment, audit and idempotency records are unaffected by this cleanup.
