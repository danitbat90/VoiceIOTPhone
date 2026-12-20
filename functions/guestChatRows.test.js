import assert from "node:assert/strict";
import test from "node:test";
import { selectRetainedGuestChatRows } from "./guestChatRows.js";

const hour = 60 * 60 * 1000;
const now = 50 * hour;
const policy = { storeTranscripts: true, transcriptRetentionDays: 1 };
function snap(messages, updatedAt = now - hour) {
  return { exists: true, data: () => ({ messages, updatedAt: { toMillis: () => updatedAt } }) };
}

test("retention removes expired and malformed rows and keeps legacy rows under their original lifetime", () => {
  const outdated = { role: "GUEST", text: "old", createdAtMs: now - 24 * hour };
  const legacy = { role: "GUEST", text: "legacy" };
  const recent = { role: "ASSISTANT", text: "latest", createdAtMs: now - 2 * hour, eventId: "receipt" };
  const rows = snap([outdated, legacy, { role: "SYSTEM", text: "bad" }, recent]);
  assert.deepEqual(selectRetainedGuestChatRows(rows, policy, now), [
    { ...legacy, createdAtMs: now - hour },
    recent,
  ]);
  assert.deepEqual(selectRetainedGuestChatRows(snap([legacy], now - 25 * hour), policy, now), []);
  assert.deepEqual(selectRetainedGuestChatRows(rows, { ...policy, storeTranscripts: false }, now), []);
});

test("only the 20 most recent retained rows remain in context", () => {
  const rows = Array.from({ length: 22 }, (_, i) => ({ role: "GUEST", text: String(i), createdAtMs: now - hour + i }));
  assert.deepEqual(selectRetainedGuestChatRows(snap(rows), policy, now), rows.slice(2));
});
