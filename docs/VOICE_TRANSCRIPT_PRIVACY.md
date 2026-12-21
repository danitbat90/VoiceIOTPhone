# Guest chat and voice transcript privacy

Restaurant settings `storeTranscripts` and `transcriptRetentionDays` are enforced by Cloud Functions and the Manager settings screens. The same retention window applies to phone guest chat and voice transcripts.

Owner Settings and Restaurant profile both write these restaurant fields. Accepted retention is **1–365** days. Missing or invalid retention becomes **30 days**.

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

Phone guest chat is stored in `tableSessions/{sessionId}/guestMenuThreads/{guestUid}`. Guests and other diners cannot read those documents. Staff read through the scoped Functions endpoint, which returns only messages inside the current window.

## storeTranscripts = true

- Voice `content` / `originalText` may stay on the guest message.
- Guest chat messages stay until they are older than `transcriptRetentionDays`.
- The server writes `expiresAt = createdAt + transcriptRetentionDays` for voice messages.
- `cleanupVoiceTranscriptPrivacy` (every 15 minutes) scrubs expired text and sweeps guest chat threads and leftover closed-visit draft carts / allergy disclosures. Deletion is not instantaneous.

Do **not** put a Firestore TTL policy on `conversationSessions/{id}/messages/{id}`. Deleting the message document would break voice-turn idempotency (the same `voiceTurnId` could create a new message later).

## storeTranscripts = false

- The transcript may exist long enough to localize language, run the agent, and commit the order/reply.
- After a safe terminal outcome (`COMPLETED`, `SUPERSEDED`, rejected identity, exhausted retries), the server scrubs voice text.
- The next guest or staff chat read returns no transcript. The scheduled sweep deletes empty or disabled guest threads.
- In-flight turns (`PROCESSING` / active lease) are not scrubbed.
- If immediate scrub fails, `privacyCleanupPending=true` and `privacyScrubEligibleAt` remain so the scheduled job retries.
- Staff translations are not persisted for these voice messages.

## Fields scrubbed

- `content`
- `originalText`
- guest chat `messages[].text`
- `staffTranslation`
- `guestTranslation`
- `translationError`
- matching `lastMessagePreview` when it still shows that guest utterance
- verbatim guest speech copied into `summary.summaryText` / `specialRequests`
- legacy conversation `agentRuns`, `internalNotes`, and unstamped historical copies
- leftover `draftCarts` and `allergyDisclosures` after the visit is closed
- any stored `audio` / `rawAudio` / `audioBase64` blobs if a legacy copy exists

## Fields retained

- message id / `clientMessageId`
- `channel`, `role`, `source`, timestamps
- `voice.provider`, `voice.voiceTurnId`, `voice.providerItemId`
- privacy snapshot (`storeTranscriptsApplied`, `transcriptRetentionDaysApplied`, `expiresAt`)
- canonical order draft, line items, prices, modifiers, authorization metadata
- operational summary facts such as allergy flags that are not a verbatim transcript
- financial order, payment, audit and idempotency records

## Setting changes

- New voice messages and guest chat reads use the restaurant document at request time. Clients cannot override it.
- `true → false` enqueues a bounded `transcriptPrivacyJobs` batch so existing retained voice text becomes eligible for scrub. This does not run an unbounded scan on the save request.
- `false → true` applies retention to **new** voice messages. Already-scrubbed messages stay scrubbed.

## Existing data

Use `scripts/apply-transcript-retention.mjs` with `--dry-run` first. It is restaurant-scoped, batched, and does not print transcript text. With `--apply` it scrubs VOICE and TEXT conversation copies and then runs `cleanGuestChatThreads`, which covers phone guest threads, leftover closed-visit private carts, and legacy conversation copies.

## Scheduled function

`cleanupVoiceTranscriptPrivacy` requires Cloud Scheduler (Blaze). Until it is deployed, in-request scrub after each voice turn still runs for `storeTranscripts=false`. Expired retained text waits for the scheduler or the admin script.

If a sweep page fails, the cursor stays put and the next run retries. Financial rows are never rewritten by this cleanup.

## Emulator

The Firestore emulator does not process production TTL. Privacy tests cover stamp/scrub/eligibility logic and security rules. The scheduled function can be invoked manually in the Functions emulator.

## Phone guest chat

The same restaurant retention settings apply to guest chat in an open table session. Phone guests and authorized staff receive only messages within the current window. Staff read through the scoped Functions endpoint so the browser cannot fetch raw transcript documents or bypass a shortened window.

Guest chat on one phone is private to that guest. A new visit on the same phone starts with an empty allergy hide list and no previous visit declarations.
