import test from "node:test";
import assert from "node:assert/strict";
import { legacyRetentionDue, legacyMessagePrivacyPatch, legacyRunPrivacyPatch, legacySessionPrivacyPatch } from "./legacyConversationPrivacy.js";
const now = 1_000_000_000;
test("retention policy covers unstamped historical and expired typed or voice rows", () => {
  const policy = { storeTranscripts: true, transcriptRetentionDays: 1 };
  assert.equal(legacyRetentionDue({ createdAt: now - 86400001, channel: "TEXT" }, policy, now), true);
  assert.equal(legacyRetentionDue({ channel: "VOICE" }, policy, now), true);
  assert.equal(legacyRetentionDue({ createdAt: now - 10000 }, policy, now), false);
  assert.equal(legacyRetentionDue({ createdAt: now - 10000 }, { ...policy, storeTranscripts: false }, now), true);
});
test("privacy cleanup preserves structural IDs and only scrubs text and derived model copies", () => {
  const msg = legacyMessagePrivacyPatch({ id: "m1", orderId: "o1", content: "private", staffTranslation: { text: "private" }, rawAudio: "private" });
  assert.equal(msg.content, "");
  assert.equal(msg.staffTranslation, null);
  assert.equal(msg.rawAudio, "");
  assert.equal(msg.orderId, undefined);
  const run = legacyRunPrivacyPatch({ status: "COMPLETED", toolTrace: [{ args: "private" }], reply: "private" });
  assert.deepEqual(run, { reply: "", toolTrace: [] });
  assert.deepEqual(legacySessionPrivacyPatch({ summary: "private", lastMessagePreview: "private" }), { summary: null, lastMessagePreview: "" });
});
