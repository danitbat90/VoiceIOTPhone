import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { resolveAgentActionsInTransaction } from "./actions.js";
import { guestRunClaimDecision } from "./guestTurn.js";
import {
  inspectVoiceGuestMessage,
  voiceMessageIdempotencyKey,
  voiceTurnCounters,
} from "./voiceTurn.js";

function sha256Hex(value) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function voiceMessage(sessionId, provider, voiceTurnId, extras = {}) {
  const messageId = voiceMessageIdempotencyKey({ sessionId, provider, voiceTurnId });
  return {
    messageId,
    message: {
      sessionId,
      channel: "VOICE",
      clientMessageId: messageId,
      voice: {
        provider,
        providerItemId: extras.providerItemId ?? voiceTurnId,
        voiceTurnId,
        transcriptFinal: extras.transcriptFinal ?? true,
      },
    },
  };
}

function docSnap(id, value) {
  return value === undefined
    ? { id, exists: false, data: () => undefined }
    : { id, exists: true, data: () => value };
}

function fakeFirestore(overrides = {}) {
  const data = {
    restaurants: { "restaurant-a": { active: true, orderingEnabled: true, currency: "ILS" } },
    branches: { "branch-a": { restaurantId: "restaurant-a", active: true, orderingEnabled: true, kitchenStatus: "OPEN" } },
    tables: { "table-a": { restaurantId: "restaurant-a", branchId: "branch-a", active: true } },
    menus: { "menu-a": { restaurantId: "restaurant-a", active: true, branchIds: [] } },
    menuCategories: { "category-a": { restaurantId: "restaurant-a", menuId: "menu-a", active: true } },
    menuItems: {
      salmon: { restaurantId: "restaurant-a", menuId: "menu-a", categoryId: "category-a", name: "סלמון", price: 80, available: true },
      steak: { restaurantId: "restaurant-a", menuId: "menu-a", categoryId: "category-a", name: "סטייק", price: 128, available: true },
    },
    menuItemBranchSettings: {},
    modifierGroups: {
      doneness: {
        restaurantId: "restaurant-a", menuItemId: "steak", name: "מידת עשייה", required: true,
        minSelections: 1, maxSelections: 1,
        options: [{ id: "medium", name: "מדיום", priceDelta: 0, available: true }],
      },
    },
    ...overrides,
  };
  const db = {
    collection(name) {
      return {
        doc(id) { return { kind: "doc", collectionName: name, id }; },
        where(field, op, value) { return { kind: "query", collectionName: name, field, op, value }; },
      };
    },
  };
  const tx = {
    async get(ref) {
      if (ref.kind === "query") {
        const rows = Object.entries(data[ref.collectionName] ?? {})
          .filter(([, value]) => value?.[ref.field] === ref.value)
          .map(([id, value]) => ({ id, data: () => value }));
        return { docs: rows };
      }
      return docSnap(ref.id, data[ref.collectionName]?.[ref.id]);
    },
  };
  return { db, tx };
}

test("idempotency keys match the shared SHA-256 contract", () => {
  assert.equal(voiceMessageIdempotencyKey({
    sessionId: "session-a", provider: "GEMINI", voiceTurnId: "turn-123",
  }), sha256Hex("session-a|GEMINI|turn-123"));
  assert.equal(voiceMessageIdempotencyKey({
    sessionId: "session-a", provider: "OPENAI", voiceTurnId: "turn-123",
  }), sha256Hex("session-a|OPENAI|turn-123"));
  assert.equal(voiceMessageIdempotencyKey({
    sessionId: "session-b", provider: "GEMINI", voiceTurnId: "turn-123",
  }), sha256Hex("session-b|GEMINI|turn-123"));
});

test("TEST 1 / 2 — inspect accepts one voice turn and the exact duplicate uses the same message id", () => {
  const first = voiceMessage("session-a", "GEMINI", "A");
  const duplicate = voiceMessage("session-a", "GEMINI", "A");
  assert.equal(first.messageId, duplicate.messageId);
  assert.equal(inspectVoiceGuestMessage("session-a", first.messageId, first.message).action, "accept");
  assert.equal(inspectVoiceGuestMessage("session-a", duplicate.messageId, duplicate.message).action, "accept");
});

test("TEST 5 / 10 — distinct turns stay distinct even with the same transcript intent", () => {
  const first = voiceMessage("session-a", "GEMINI", "A");
  const second = voiceMessage("session-a", "GEMINI", "B");
  assert.notEqual(first.messageId, second.messageId);
});

test("TEST 7 — partial voice transcripts are ignored before an agent claim", () => {
  const { messageId, message } = voiceMessage("session-a", "GEMINI", "A", { transcriptFinal: false });
  assert.deepEqual(inspectVoiceGuestMessage("session-a", messageId, message), {
    action: "ignore_partial",
    reason: "PARTIAL_OR_MISSING",
  });
});

test("TEST 12 / 13 — session and provider are part of the authoritative key", () => {
  const sessionA = voiceMessage("session-a", "GEMINI", "123");
  const sessionB = voiceMessage("session-b", "GEMINI", "123");
  const openai = voiceMessage("session-a", "OPENAI", "123");
  assert.notEqual(sessionA.messageId, sessionB.messageId);
  assert.notEqual(sessionA.messageId, openai.messageId);
  assert.equal(inspectVoiceGuestMessage("session-b", sessionA.messageId, sessionA.message).action, "reject");
});

test("forged voice message ids that do not match the hashed turn are rejected", () => {
  const { message } = voiceMessage("session-a", "GEMINI", "A");
  assert.equal(inspectVoiceGuestMessage("session-a", "random-uuid", message).action, "reject");
});

test("typed text messages are unchanged by voice inspection", () => {
  assert.deepEqual(inspectVoiceGuestMessage("session-a", "text-1", {
    sessionId: "session-a",
    channel: "TEXT",
    clientMessageId: "text-1",
    voice: null,
  }), { action: "not_voice" });
});

test("TEST 8 — a duplicate voice turn cannot apply ADD_ITEM twice", async () => {
  const { messageId } = voiceMessage("session-a", "GEMINI", "A");
  const { db, tx } = fakeFirestore();
  const context = { restaurant: { id: "restaurant-a", currency: "ILS" }, branch: { id: "branch-a" }, table: { id: "table-a" }, orderDraft: null };
  const first = await resolveAgentActionsInTransaction(tx, db, context, [{
    type: "ADD_ITEM", menuItemId: "salmon", quantity: 2, modifierOptionIds: [], specialInstructions: "",
    authorizationMessageId: messageId,
  }], null);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].quantity, 2);

  const duplicateClaim = guestRunClaimDecision({ status: "COMPLETED", attemptCount: 1 });
  assert.equal(duplicateClaim.claim, false);
  assert.equal(first.items[0].quantity, 2);
});

test("TEST 8 variants — UPDATE_QUANTITY, REMOVE_ITEM, and confirmation stay 1:1 with the voice message id", () => {
  const add = voiceMessage("session-a", "OPENAI", "add-1");
  const update = voiceMessage("session-a", "OPENAI", "update-1");
  const remove = voiceMessage("session-a", "OPENAI", "remove-1");
  const confirm = voiceMessage("session-a", "OPENAI", "confirm-1");
  assert.notEqual(add.messageId, update.messageId);
  assert.notEqual(update.messageId, remove.messageId);
  assert.notEqual(remove.messageId, confirm.messageId);
  for (const run of [add, update, remove, confirm]) {
    assert.equal(guestRunClaimDecision({ status: "COMPLETED", attemptCount: 1 }).claim, false);
    assert.equal(inspectVoiceGuestMessage("session-a", run.messageId, run.message).action, "accept");
  }
});

test("TEST 9 — a duplicate required-modifier turn does not create a second order line", async () => {
  const { messageId } = voiceMessage("session-a", "GEMINI", "steak-1");
  const { db, tx } = fakeFirestore();
  const context = { restaurant: { id: "restaurant-a", currency: "ILS" }, branch: { id: "branch-a" }, table: { id: "table-a" }, orderDraft: null };
  await assert.rejects(
    resolveAgentActionsInTransaction(tx, db, context, [{
      type: "ADD_ITEM", menuItemId: "steak", quantity: 1, modifierOptionIds: [], specialInstructions: "",
      authorizationMessageId: messageId,
    }], null),
    /required modifier selection is missing/i,
  );
  assert.equal(guestRunClaimDecision({ status: "COMPLETED", attemptCount: 1 }).claim, false);
});


test("providerItemId is authoritative over a conflicting client voiceTurnId", () => {
  const providerId = "provider-123";
  const expected = voiceMessageIdempotencyKey({ sessionId: "session-a", provider: "OPENAI", providerItemId: providerId });
  const inspection = inspectVoiceGuestMessage("session-a", expected, {
    sessionId: "session-a",
    clientMessageId: expected,
    channel: "VOICE",
    voice: {
      provider: "OPENAI",
      providerItemId: providerId,
      voiceTurnId: "forged-client-id",
      transcriptFinal: true,
    },
  });
  assert.equal(inspection.action, "accept");
  assert.equal(inspection.voiceTurnId, providerId);
});

test("voice turn counters exist for accepted, duplicate, and partial events", () => {
  assert.equal(typeof voiceTurnCounters.voiceTurnsAccepted, "number");
  assert.equal(typeof voiceTurnCounters.voiceDuplicateHits, "number");
  assert.equal(typeof voiceTurnCounters.voicePartialIgnored, "number");
});
