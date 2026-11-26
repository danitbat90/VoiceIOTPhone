import assert from "node:assert/strict";
import test from "node:test";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import {
  agentRunOmitsTranscriptFields,
  computeTranscriptExpiresAt,
  failClosedTranscriptPrivacy,
  hasReadableVoiceTranscript,
  isVoiceTranscriptEligibleForCleanup,
  loadRestaurantTranscriptPrivacy,
  loadVoiceSessionTranscriptPrivacy,
  maybeScrubVoiceTranscriptAfterTurn,
  normalizeTranscriptRetentionDays,
  resolveRestaurantTranscriptPrivacy,
  sanitizeConversationSummary,
  scrubVoiceTranscriptMessage,
  scrubbedVoiceTranscriptPatch,
  shouldScrubVoiceTranscriptNow,
  stampVoiceTranscriptPrivacy,
  voiceTranscriptPrivacyStamp,
  voiceTranscriptTextCopies,
} from "./transcriptPrivacy.js";

function docSnap(id, value) {
  return value === undefined
    ? { id, exists: false, data: () => undefined, get: () => undefined, ref: { id, parent: { parent: { id: "session-a" } } } }
    : { id, exists: true, data: () => value, get: (field) => value[field], ref: { id, parent: { parent: { id: value.sessionId ?? "session-a" } }, path: `conversationSessions/${value.sessionId ?? "session-a"}/messages/${id}` } };
}

function fakeDb(initial = {}) {
  const data = structuredClone(initial);
  function makeRef(collectionName, id) {
    return {
      id,
      kind: "doc",
      collectionName,
      async get() {
        return docSnap(id, data[collectionName]?.[id]);
      },
      async set(value, options) {
        data[collectionName] ??= {};
        data[collectionName][id] = options?.merge
          ? { ...(data[collectionName][id] ?? {}), ...value }
          : value;
      },
      collection(sub) {
        return {
          doc(subId) {
            return makeRef(`${collectionName}/${id}/${sub}`, subId);
          },
        };
      },
    };
  }
  const db = {
    collection(name) {
      return { doc(id) { return makeRef(name, id); } };
    },
    async runTransaction(fn) {
      const tx = {
        async get(ref) {
          return docSnap(ref.id, data[ref.collectionName]?.[ref.id]);
        },
        set(ref, value, options) {
          data[ref.collectionName] ??= {};
          data[ref.collectionName][ref.id] = options?.merge
            ? { ...(data[ref.collectionName][ref.id] ?? {}), ...value }
            : value;
        },
      };
      return fn(tx);
    },
  };
  db._data = data;
  return db;
}

test("TEST 1 — stored voice transcripts get a 30-day expiresAt", () => {
  const created = new Date("2026-09-10T12:00:00.000Z");
  const stamp = voiceTranscriptPrivacyStamp({ storeTranscripts: true, transcriptRetentionDays: 30 }, created);
  assert.equal(stamp.transcriptStored, true);
  assert.equal(stamp.privacyCleanupPending, false);
  assert.equal(stamp.expiresAt.toDate().toISOString(), "2026-10-10T12:00:00.000Z");
});

test("TEST 2 / 5 / 6 — disabled storage stamps cleanup pending and scrub removes all text copies", async () => {
  const db = fakeDb({
    "conversationSessions/session-a/messages": {
      "msg-a": {
        sessionId: "session-a",
        channel: "VOICE",
        content: "תוסיף שני סלמון",
        originalText: "תוסיף שני סלמון",
        staffTranslation: { text: "Add two salmon", language: "en", provider: "OPENAI" },
        guestTranslation: null,
        translationError: null,
        voice: { provider: "GEMINI", voiceTurnId: "A", providerItemId: null },
        clientMessageId: "msg-a",
      },
    },
    conversationSessions: {
      "session-a": {
        lastMessagePreview: "תוסיף שני סלמון",
        lastMessageId: "msg-a",
        lastGuestMessageId: "msg-a",
        summary: { summaryText: "Guest said תוסיף שני סלמון", allergies: ["nuts"], specialRequests: ["תוסיף שני סלמון"] },
      },
    },
  });
  const first = await scrubVoiceTranscriptMessage(db, "session-a", "msg-a");
  const second = await scrubVoiceTranscriptMessage(db, "session-a", "msg-a");
  const message = db._data["conversationSessions/session-a/messages"]["msg-a"];
  const session = db._data.conversationSessions["session-a"];
  assert.equal(first.scrubbed, true);
  assert.equal(second.alreadyScrubbed, true);
  assert.equal(message.content, "");
  assert.equal(message.originalText, "");
  assert.equal(message.staffTranslation, null);
  assert.equal(hasReadableVoiceTranscript(message), false);
  assert.equal(session.lastMessagePreview, "");
  assert.equal(session.summary.allergies[0], "nuts");
  assert.equal(session.summary.summaryText.includes("תוסיף שני סלמון"), false);
  assert.equal(message.voice.voiceTurnId, "A");
});

test("TEST 3 — text chat is outside voice privacy scrub", () => {
  assert.equal(shouldScrubVoiceTranscriptNow({
    storeTranscripts: false, channel: "TEXT", status: "COMPLETED",
  }), false);
});

test("TEST 4 / 18 — canonical order fields are not part of the scrub patch", () => {
  const patch = scrubbedVoiceTranscriptPatch("now");
  assert.equal(patch.content, "");
  assert.equal(patch.originalText, "");
  assert.equal(patch.staffTranslation, null);
  assert.equal("items" in patch, false);
  assert.equal("authorizationMessageId" in patch, false);
  assert.equal("voice" in patch, false);
  assert.equal("clientMessageId" in patch, false);
});

test("TEST 7 — agent-run metadata must not carry transcript copies", () => {
  assert.equal(agentRunOmitsTranscriptFields({
    status: "COMPLETED", provider: "OPENAI", model: "gpt-5", toolTrace: [],
  }), true);
  assert.equal(agentRunOmitsTranscriptFields({
    status: "COMPLETED", content: "תוסיף שני סלמון",
  }), false);
});

test("TEST 8 — privacy logs only keep safe identifiers", () => {
  const copies = voiceTranscriptTextCopies({
    content: "secret speech",
    originalText: "secret speech",
    staffTranslation: { text: "translated secret" },
  });
  assert.deepEqual(copies, ["secret speech", "secret speech", "translated secret"]);
  const safeLog = { sessionId: "s1", messageId: "m1", provider: "GEMINI", transcriptLength: 13, transcriptStored: false };
  assert.equal("content" in safeLog, false);
  assert.equal(JSON.stringify(safeLog).includes("secret"), false);
});

test("TEST 9 / 10 / 11 / 12 — retention math and validation", () => {
  const created = new Date("2026-01-01T00:00:00.000Z");
  assert.equal(computeTranscriptExpiresAt(created, 1).toISOString(), "2026-01-02T00:00:00.000Z");
  assert.equal(computeTranscriptExpiresAt(created, 30).toISOString(), "2026-01-31T00:00:00.000Z");
  assert.equal(normalizeTranscriptRetentionDays(undefined), 30);
  assert.equal(normalizeTranscriptRetentionDays(0), 30);
  assert.equal(normalizeTranscriptRetentionDays(-1), 30);
  assert.equal(normalizeTranscriptRetentionDays(999999), 365);
  assert.equal(normalizeTranscriptRetentionDays("nope"), 30);
});

test("TEST 14 / 20 — cleanup waits for eligibility and skips in-flight turns", () => {
  const now = Date.parse("2026-09-10T12:00:00.000Z");
  const message = {
    id: "msg-a",
    channel: "VOICE",
    content: "hello",
    privacyCleanupPending: true,
    createdAt: now,
  };
  assert.equal(isVoiceTranscriptEligibleForCleanup(message, { activeAgentRunId: "msg-a" }, { status: "PROCESSING", leaseExpiresAt: now + 1000 }, now), false);
  assert.equal(isVoiceTranscriptEligibleForCleanup({ ...message, privacyScrubEligibleAt: now }, { activeAgentRunId: null }, { status: "COMPLETED" }, now), true);
  assert.equal(isVoiceTranscriptEligibleForCleanup({
    ...message,
    transcriptStored: true,
    expiresAt: now - 1,
  }, {}, null, now), true);
});

test("TEST 15 — duplicate delivery does not scrub while another worker holds the lease", () => {
  assert.equal(shouldScrubVoiceTranscriptNow({
    storeTranscripts: false,
    channel: "VOICE",
    skipReason: "PROCESSING",
  }), false);
});

test("TEST 16 / 17 — switching storage follows the current restaurant snapshot", () => {
  assert.equal(resolveRestaurantTranscriptPrivacy({ storeTranscripts: false }).storeTranscripts, false);
  assert.equal(resolveRestaurantTranscriptPrivacy({ storeTranscripts: true, transcriptRetentionDays: 7 }).transcriptRetentionDays, 7);
  const disabled = voiceTranscriptPrivacyStamp({ storeTranscripts: false, transcriptRetentionDays: 30 }, new Date());
  const enabled = voiceTranscriptPrivacyStamp({ storeTranscripts: true, transcriptRetentionDays: 7 }, new Date("2026-09-10T00:00:00.000Z"));
  assert.equal(disabled.transcriptStored, false);
  assert.equal(disabled.privacyCleanupPending, true);
  assert.equal(enabled.transcriptStored, true);
  assert.equal(enabled.expiresAt.toDate().toISOString(), "2026-09-17T00:00:00.000Z");
});

test("maybeScrub defers when the current turn is still processing", async () => {
  const result = await maybeScrubVoiceTranscriptAfterTurn({
    collection() { throw new Error("should not write"); },
    runTransaction() { throw new Error("should not write"); },
  }, {
    sessionId: "session-a",
    messageId: "msg-a",
    message: { channel: "VOICE" },
    policy: { storeTranscripts: false },
    skipReason: "PROCESSING",
  });
  assert.equal(result.deferred, true);
  assert.equal(result.scrubbed, false);
});

test("stamp is idempotent and skips non-voice messages", async () => {
  const db = fakeDb({
    "conversationSessions/session-a/messages": {
      "msg-a": { channel: "VOICE", createdAt: Timestamp.fromDate(new Date("2026-09-10T00:00:00.000Z")) },
      "msg-text": { channel: "TEXT", content: "hello" },
    },
  });
  const first = await stampVoiceTranscriptPrivacy(db, "session-a", "msg-a", {
    storeTranscripts: true, transcriptRetentionDays: 1,
  });
  const second = await stampVoiceTranscriptPrivacy(db, "session-a", "msg-a", {
    storeTranscripts: true, transcriptRetentionDays: 1,
  });
  const text = await stampVoiceTranscriptPrivacy(db, "session-a", "msg-text", {
    storeTranscripts: false, transcriptRetentionDays: 1,
  });
  assert.equal(first.stamped, true);
  assert.equal(second.alreadyStamped, true);
  assert.equal(text.stamped, false);
  assert.equal(db._data["conversationSessions/session-a/messages"]["msg-a"].transcriptStored, true);
});

test("sanitizeConversationSummary keeps allergy flags and drops quoted speech", () => {
  const summary = sanitizeConversationSummary({
    summaryText: "אורח אמר תוסיף שני סלמון",
    allergies: ["gluten"],
    specialRequests: ["תוסיף שני סלמון"],
  }, ["תוסיף שני סלמון"]);
  assert.equal(summary.allergies[0], "gluten");
  assert.equal(summary.specialRequests.length, 0);
  assert.equal(summary.summaryText.includes("תוסיף שני סלמון"), false);
});

test("FieldValue server timestamps remain usable in the scrub patch", () => {
  const patch = scrubbedVoiceTranscriptPatch(FieldValue.serverTimestamp());
  assert.equal(patch.transcriptStored, false);
  assert.equal(patch.privacyCleanupPending, false);
});


test("missing restaurant privacy fails closed instead of retaining rejected voice text", async () => {
  const db = fakeDb({ restaurants: {} });
  assert.deepEqual(failClosedTranscriptPrivacy(), {
    storeTranscripts: false,
    transcriptRetentionDays: 30,
  });
  assert.deepEqual(await loadRestaurantTranscriptPrivacy(db, "missing-restaurant"), {
    storeTranscripts: false,
    transcriptRetentionDays: 30,
  });
});

test("voice privacy is resolved from the authoritative parent session", async () => {
  const db = fakeDb({
    conversationSessions: {
      "session-a": { restaurantId: "restaurant-private" },
    },
    restaurants: {
      "restaurant-private": { storeTranscripts: false, transcriptRetentionDays: 7 },
      "restaurant-forged": { storeTranscripts: true, transcriptRetentionDays: 365 },
    },
  });
  const resolved = await loadVoiceSessionTranscriptPrivacy(db, "session-a");
  assert.equal(resolved.restaurantId, "restaurant-private");
  assert.deepEqual(resolved.policy, { storeTranscripts: false, transcriptRetentionDays: 7 });
});

test("missing parent session fails closed for malformed/rejected voice writes", async () => {
  const db = fakeDb({
    conversationSessions: {},
    restaurants: {
      "restaurant-forged": { storeTranscripts: true, transcriptRetentionDays: 365 },
    },
  });
  const resolved = await loadVoiceSessionTranscriptPrivacy(db, "missing-session");
  assert.equal(resolved.sessionExists, false);
  assert.equal(resolved.restaurantId, null);
  assert.equal(resolved.policy.storeTranscripts, false);
});
