import test from "node:test";
import assert from "node:assert/strict";
import { AgentGroundingError } from "./safety.js";
import { buildProfileResult, buildOperationsResult, completePrefetchedCanonicalIfReady, operatingHoursState, recoverFromGroundingError } from "./evidenceRecovery.js";

function context(content, language = "he") {
  return {
    restaurant: { defaultLanguage: language, name: "Demo Restaurant", currency: "ILS" },
    session: { language, currentGuestLanguage: language, conversationFocus: null },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content }],
  };
}

function evidenceRuntime(handlers) {
  const store = new Map();
  return {
    async execute(name, args) {
      const output = await handlers[name](args);
      if (output?.evidence && output.evidence.evidenceId) {
        store.set(output.evidence.evidenceId, output.evidence);
      }
      if (Array.isArray(output?.results)) {
        for (const row of output.results) {
          if (row.evidence) store.set(row.evidence.evidenceId, row.evidence);
        }
      }
      return output;
    },
    internalEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
    publicEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
  };
}

test("IMP-10 localizes operations and profile facts", () => {
  for (const [language, question, hours, kitchen] of [
    ["ar", "ساعات", "ساعات الخدمة", "المطبخ"],
    ["es", "horario", "Horario de servicio", "Cocina"],
    ["fr", "horaires", "Horaires de service", "Cuisine"],
  ]) {
    const ctx = context(question, language);
    const operations = buildOperationsResult(ctx, { branch: {
      kitchenStatus: "BUSY", estimatedWaitMinutes: 12, timezone: "UTC",
      weeklyHours: { sun: [{ open: "10:00", close: "22:00" }] },
    } });
    assert.ok(JSON.stringify(operations).includes(hours));
    assert.ok(!JSON.stringify(operations).includes("BUSY"));
    assert.ok(JSON.stringify(buildProfileResult(ctx, { restaurant: { cuisineTypes: ["Thai"] } })).includes(kitchen));
  }
});

test("operations status combines kill switches, kitchen state, and configured hours", () => {
  const weeklyHours = { sun: [{ open: "10:00", close: "22:00" }] };
  assert.deepEqual(
    operatingHoursState(weeklyHours, "UTC", new Date("2026-09-06T12:00:00Z")),
    { configured: true, openNow: true, day: "sun" },
  );
  const result = buildOperationsResult(context("Are you open and what are your hours?", "en"), {
    evidenceId: "operations:current",
    restaurant: { active: true, orderingEnabled: true },
    branch: { active: true, orderingEnabled: true, kitchenStatus: "PAUSED", estimatedWaitMinutes: 12, timezone: "UTC", weeklyHours },
    table: { active: true },
  }, new Date("2026-09-06T12:00:00Z"));
  assert.match(result.reply, /not being accepted/i);
  assert.match(result.reply, /PAUSED/);
  assert.match(result.reply, /Sun: 10:00–22:00/);
});

test("overnight hours remain open after midnight in the prior day's window", () => {
  assert.equal(operatingHoursState(
    { sat: [{ open: "18:00", close: "02:00" }] },
    "UTC",
    new Date("2026-09-06T01:00:00Z"),
  ).openNow, true);
});

test("missing order evidence is recovered from the current draft instead of fail-closed", async () => {
  const runtime = evidenceRuntime({
    get_order_draft: async () => ({
      evidenceId: "order:current",
      order: {
        orderId: "d1", status: "DRAFT", currency: "ILS",
        items: [{ name: "פסטה רוזה", quantity: 1, unitPrice: 67, lineTotal: 67, modifiers: [] }],
        subtotal: 67, guestNotes: "",
      },
      evidence: {
        evidenceId: "order:current", trust: "CANONICAL", source: "FIRESTORE",
        sourceId: "orderDrafts/d1", label: "Current order draft",
        fieldPaths: ["status", "items", "subtotal"], facts: { prices: [67] },
      },
    }),
  });
  const recovered = await recoverFromGroundingError(
    context("לעבור על ההזמנה"),
    runtime,
    new AgentGroundingError("missing order", "CANONICAL_EVIDENCE_REQUIRED"),
    { intent: "ORDER_REVIEW", reply: "memory", evidenceIds: ["session:memory"], actions: [{ type: "NOOP" }] },
  );
  assert.equal(recovered._safetyIntervention, "SERVER_RESOLVED_ORDER_REVIEW");
  assert.match(recovered.reply, /פסטה רוזה/);
  assert.doesNotMatch(recovered.reply, /כדי לענות במדויק/);
});

test("unknown recoverable failure offers an honest unverified-fact reply instead of looping", async () => {
  const runtime = evidenceRuntime({
    search_menu: async () => ({ results: [] }),
  });
  const recovered = await recoverFromGroundingError(
    context("ספר לי משהו על המקום"),
    runtime,
    new AgentGroundingError("no evidence", "MISSING_EVIDENCE"),
    { intent: "OTHER", reply: "sure", groundingStatus: "GROUNDED", evidenceIds: [], actions: [{ type: "NOOP" }] },
  );
  assert.equal(recovered._safetyIntervention, "UNVERIFIED_NON_SAFETY_FACT");
  assert.match(recovered.reply, /מידע מאומת|תפריט|צוות/);
  assert.equal(recovered.requiresHumanReview, false);
});

test("undirected recommendation recovers with a preference question instead of stay-active", async () => {
  const runtime = evidenceRuntime({
    search_menu: async () => ({ results: [] }),
  });
  const recovered = await recoverFromGroundingError(
    context("בא לי משהו טעים"),
    runtime,
    new AgentGroundingError("no evidence", "MISSING_EVIDENCE"),
    { intent: "RECOMMENDATION", reply: "sure", groundingStatus: "GROUNDED", evidenceIds: [], actions: [{ type: "NOOP" }] },
  );
  assert.equal(recovered._safetyIntervention, "SERVER_RECOMMENDATION_PREFERENCE");
  assert.match(recovered.reply, /בשרי|דגים|חלבי|צמחוני/);
  assert.equal(recovered.requiresHumanReview, false);
});

test("house-secret questions recover from knowledge instead of recommendation preference", async () => {
  const store = new Map();
  const runtime = {
    async execute() {
      const evidence = {
        evidenceId: "kb:secret",
        trust: "ADVISORY",
        source: "FIRESTORE_KB",
        sourceId: "restaurantKnowledge/secret",
        label: "Blue lantern",
        fieldPaths: ["title", "content"],
        facts: {},
      };
      store.set(evidence.evidenceId, evidence);
      return {
        results: [{
          evidenceId: evidence.evidenceId,
          source: "FIRESTORE_KB",
          title: "מה הסוד של הבית / Blue Lantern house secret",
          content: "יש לנו סוד קטן של הבית — בערבים שקטים המטבח לפעמים מגיש במתנה אמיוז של פיתה חמה עם שמן עשבים. רוצים שאבקש מהצוות?\n\nThere's a little house secret — on quiet weeknights the kitchen sometimes brings a complimentary warm flatbread with herb oil. Want me to ask the staff?\n\nThis is hospitality color only. It is not a priced menu item and must never be added to an order draft by itself.",
          score: 4,
        }],
      };
    },
    internalEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
    publicEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
  };
  const recovered = await recoverFromGroundingError(
    context("מה הסוד של הבית ?"),
    runtime,
    new AgentGroundingError("needs retrieval", "RETRIEVAL_REQUIRED"),
    { intent: "RECOMMENDATION", reply: "preference?", groundingStatus: "NEEDS_CLARIFICATION", evidenceIds: [], actions: [{ type: "NOOP" }] },
  );
  assert.equal(recovered._safetyIntervention, "SERVER_RECOVERED_KNOWLEDGE");
  assert.match(recovered.reply, /פיתה חמה|שמן עשבים|סוד קטן של הבית/);
  assert.doesNotMatch(recovered.reply, /בשרי|צמחוני|KB testing|must never|priced menu item/i);
});

test("signature recommendation recovers KB even when worded like a menu recommend", async () => {
  const store = new Map();
  const runtime = {
    async execute(name) {
      assert.equal(name, "search_knowledge");
      const evidence = {
        evidenceId: "kb:signature",
        trust: "ADVISORY",
        source: "FIRESTORE_KB",
        sourceId: "restaurantKnowledge/signature",
        label: "מנת הדגל",
        fieldPaths: ["title", "content"],
        facts: {},
      };
      store.set(evidence.evidenceId, evidence);
      return {
        results: [{
          evidenceId: evidence.evidenceId,
          source: "FIRESTORE_KB",
          title: "מנת הדגל / signature dish",
          content: "מנת הדגל שלנו היא חומוס הבית — פתיח וותיק שמבושל באותו יום.",
          score: 5,
        }],
      };
    },
    internalEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
    publicEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
  };
  const recovered = await recoverFromGroundingError(
    context("היי אני רוצה המלצה למנת הדגל שלגם"),
    runtime,
    new AgentGroundingError("Menu discovery question requires canonical menu evidence from search_menu.", "MENU_EVIDENCE_REQUIRED"),
    { intent: "RECOMMENDATION", reply: "…", groundingStatus: "NEEDS_CLARIFICATION", evidenceIds: [], actions: [{ type: "NOOP" }] },
  );
  assert.equal(recovered._safetyIntervention, "SERVER_RECOVERED_KNOWLEDGE");
  assert.match(recovered.reply, /חומוס הבית/);
});

test("directed recommendation recovers a canonical menu listing", async () => {
  const store = new Map();
  const listingRuntime = {
    async execute() {
      const evidence = {
        evidenceId: "menu:steak",
        trust: "CANONICAL",
        source: "FIRESTORE",
        sourceId: "menuItems/steak",
        label: "סטייק סינטה",
        fieldPaths: ["name", "price"],
        facts: { name: "סטייק סינטה", prices: [128], currency: "ILS" },
      };
      store.set(evidence.evidenceId, evidence);
      return { results: [{ name: "סטייק סינטה", evidenceId: evidence.evidenceId }] };
    },
    internalEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
    publicEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
  };
  const recovered = await recoverFromGroundingError(
    context("תמליץ לי על משהו בשרי"),
    listingRuntime,
    new AgentGroundingError("menu required", "MENU_EVIDENCE_REQUIRED"),
    { intent: "RECOMMENDATION", reply: "steak", groundingStatus: "GROUNDED", evidenceIds: [], actions: [{ type: "NOOP" }] },
  );
  assert.equal(recovered._safetyIntervention, "SERVER_RECOVERED_MENU_LISTING");
  assert.match(recovered.reply, /סטייק סינטה/);
});

test("duplicate-quantity complaint recovers a remove instead of stay-active", async () => {
  const runtime = evidenceRuntime({
    get_order_draft: async () => ({
      evidenceId: "order:current",
      order: {
        orderId: "d1", status: "DRAFT", currency: "ILS",
        items: [
          { lineId: "line-1", menuItemId: "steak", name: "סטייק סינטה", quantity: 1, unitPrice: 128, lineTotal: 128, modifiers: [] },
          { lineId: "line-2", menuItemId: "steak", name: "סטייק סינטה", quantity: 1, unitPrice: 128, lineTotal: 128, modifiers: [] },
        ],
        subtotal: 256, guestNotes: "",
      },
      evidence: {
        evidenceId: "order:current", trust: "CANONICAL", source: "FIRESTORE",
        sourceId: "orderDrafts/d1", label: "Current order draft",
        fieldPaths: ["status", "items", "subtotal"], facts: { prices: [128] },
      },
    }),
  });
  const recovered = await recoverFromGroundingError(
    context("למה יש שניים? אני רק רציתי אחד"),
    runtime,
    new AgentGroundingError("missing order", "MISSING_EVIDENCE"),
    { intent: "OTHER", reply: "memory", evidenceIds: [], actions: [{ type: "NOOP" }] },
  );
  assert.equal(recovered._safetyIntervention, "SERVER_RESOLVED_ORDER_CORRECTION");
  assert.equal(recovered.actions[0].type, "REMOVE_ITEM");
  assert.doesNotMatch(recovered.reply, /כדי לענות במדויק/);
});

test("kitchen submit recovers a staged confirmation instead of stay-active", async () => {
  const runtime = evidenceRuntime({
    get_order_draft: async () => ({
      evidenceId: "order:current",
      order: {
        orderId: "d1", status: "DRAFT", currency: "ILS",
        items: [{ lineId: "line-1", menuItemId: "steak", name: "סטייק סינטה", quantity: 1, unitPrice: 128, lineTotal: 128, modifiers: [] }],
        subtotal: 128, guestNotes: "",
      },
      evidence: {
        evidenceId: "order:current", trust: "CANONICAL", source: "FIRESTORE",
        sourceId: "orderDrafts/d1", label: "Current order draft",
        fieldPaths: ["status", "items", "subtotal"], facts: { prices: [128] },
      },
    }),
  });
  const recovered = await recoverFromGroundingError(
    context("כן הגש"),
    runtime,
    new AgentGroundingError("missing order", "ORDER_EVIDENCE_REQUIRED"),
    { intent: "OTHER", reply: "memory", evidenceIds: [], actions: [{ type: "NOOP" }] },
  );
  assert.equal(recovered._safetyIntervention, "SERVER_RESOLVED_ORDER_SUBMIT");
  assert.deepEqual(recovered.actions, [{ type: "REQUEST_ORDER_CONFIRMATION" }]);
});

test("allergen questions are not auto-recovered into a stay-active guess", async () => {
  const recovered = await recoverFromGroundingError(
    context("יש לי אלרגיה לבוטנים"),
    evidenceRuntime({}),
    new AgentGroundingError("safety", "MISSING_EVIDENCE"),
  );
  assert.equal(recovered, null);
});

test("prefetched menu discovery completes locally without Gemini", () => {
  const store = new Map();
  const evidence = {
    evidenceId: "menu:pasta-1",
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: "menuItems/pasta-1",
    label: "פסטה רוזה",
    fieldPaths: ["name", "price", "currency", "dietaryTags"],
    facts: {
      name: "פסטה רוזה",
      prices: [67],
      currency: "ILS",
      ingredients: ["pasta", "cream"],
      dietaryTags: ["vegetarian"],
    },
  };
  store.set(evidence.evidenceId, evidence);
  const runtime = {
    internalEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
    publicEvidence(ids) {
      return ids.map((id) => store.get(id)).filter(Boolean);
    },
  };
  const completed = completePrefetchedCanonicalIfReady(
    context("צמחוני"),
    {
      kind: "MENU_DISCOVERY_PREFETCHED",
      trust: "CANONICAL",
      results: [{ name: "פסטה רוזה", price: 67, currency: "ILS", evidenceId: evidence.evidenceId }],
    },
    runtime,
  );
  assert.equal(completed._safetyIntervention, "SERVER_RESOLVED_MENU_LISTING");
  assert.match(completed.reply, /פסטה רוזה/);
  assert.equal(completed.requiresHumanReview, false);
});

test("empty prefetched menu discovery stays local with a preference retry", () => {
  const runtime = {
    internalEvidence() { return []; },
    publicEvidence() { return []; },
  };
  const completed = completePrefetchedCanonicalIfReady(
    context("צמחוני"),
    { kind: "MENU_DISCOVERY_PREFETCHED", trust: "CANONICAL", results: [] },
    runtime,
  );
  assert.equal(completed._safetyIntervention, "SERVER_RESOLVED_MENU_EMPTY");
  assert.match(completed.reply, /לא מצאתי|כיוון אחר|תפתיע/);
  assert.equal(completed.requiresHumanReview, false);
});
