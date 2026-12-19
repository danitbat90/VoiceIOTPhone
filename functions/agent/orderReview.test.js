import test from "node:test";
import assert from "node:assert/strict";
import {
  buildResolvedOrderCorrectionResult,
  buildResolvedOrderReviewResult,
  buildResolvedOrderSubmitResult,
  formatOrderDraftListing,
  isDuplicateQuantityComplaint,
  isKitchenSendRequest,
  isOrderReviewRequest,
  orderDestinationPhrase,
} from "./orderReview.js";
import { completeResolvedOrderReviewIfReady } from "./provider.js";
import { enforceAgentGroundingPolicies } from "./safety.js";

test("review reads back the selected line timing and quantity in each guest language", () => {
  const cart = { items: [{ name: "Soda", quantity: 4, drinkTiming: "WITH_MAINS", lineTotal: 48 }], subtotal: 48 };
  for (const [language, timing] of Object.entries({ en: "With mains", he: "עם העיקריות", ru: "С основными блюдами",
    es: "Con los platos principales", fr: "Avec les plats principaux", ar: "مع الأطباق الرئيسية" })) {
    const listing = formatOrderDraftListing(language, cart);
    assert.match(listing, /Soda × 4/);
    assert.ok(listing.includes(timing), listing);
  }
});

test("a drink is sent to the bar station and food to the kitchen station", () => {
  assert.equal(orderDestinationPhrase("he", [{ stationName: "בר" }]), "לבר");
  assert.equal(orderDestinationPhrase("he", [{ stationName: "בר" }, { stationName: "מטבח" }]), "לבר ולמטבח");
  assert.equal(isKitchenSendRequest("שלח לבר"), true);
  const context = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content: "סיימתי" }],
  };
  const result = buildResolvedOrderSubmitResult(context, {
    kind: "ORDER_DRAFT_PREFETCHED",
    evidenceId: "order:current",
    order: {
      orderId: "draft-bar",
      status: "DRAFT",
      currency: "ILS",
      items: [{ lineId: "wine", menuItemId: "wine", name: "יין", quantity: 1, unitPrice: 40, lineTotal: 40, modifiers: [], stationName: "בר" }],
      subtotal: 40,
    },
  });
  assert.match(result.reply, /לבר/);
  assert.doesNotMatch(result.reply, /מטבח/);
});

test("order review phrases include Hebrew go-over-the-order wording", () => {
  assert.equal(isOrderReviewRequest("לעבור על ההזמנה תמיד לפני שנשלח למטבח"), true);
  assert.equal(isOrderReviewRequest("what did I order?"), true);
  assert.equal(isOrderReviewRequest("איזה פסטות יש לכם?"), false);
  assert.equal(isKitchenSendRequest("לעבור על ההזמנה תמיד לפני שנשלח למטבח"), false);
  assert.equal(isKitchenSendRequest("שלח למטבח"), true);
  assert.equal(isKitchenSendRequest("כן הגש"), true);
  assert.equal(isKitchenSendRequest("סיימתי"), true);
  assert.equal(isKitchenSendRequest("זה הכל"), true);
  assert.equal(isKitchenSendRequest("that's all"), true);
  assert.equal(isKitchenSendRequest("איפה כתובה מידת העשייה?"), false);
  assert.equal(isDuplicateQuantityComplaint("למה יש שניים בהזמנה? אני רק רציתי אחד"), true);
  assert.equal(isOrderReviewRequest("למה יש שניים בהזמנה? אני רק רציתי אחד"), false);
  assert.equal(isOrderReviewRequest("איפה כתובה מידת העשייה?"), false);
});

test("resolved order review lists canonical lines without a model hop", () => {
  const context = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content: "לעבור על ההזמנה תמיד לפני שנשלח למטבח" }],
  };
  const prefetch = {
    kind: "ORDER_DRAFT_PREFETCHED",
    evidenceId: "order:current",
    order: {
      orderId: "draft-1",
      status: "DRAFT",
      currency: "ILS",
      items: [{
        lineId: "line-1", menuItemId: "pasta", name: "פסטה רוזה",
        quantity: 1, unitPrice: 67, lineTotal: 67, modifiers: [],
      }],
      subtotal: 67,
      guestNotes: "",
    },
  };
  const result = buildResolvedOrderReviewResult(context, prefetch);
  assert.equal(result.intent, "ORDER_REVIEW");
  assert.deepEqual(result.actions, [{ type: "REQUEST_ORDER_CONFIRMATION" }]);
  assert.match(result.reply, /פסטה רוזה/);
  assert.match(result.reply, /67/);
  assert.doesNotMatch(result.reply, /כדי לענות במדויק/);

  const runtime = {
    internalEvidence: () => [{
      evidenceId: "order:current",
      trust: "CANONICAL",
      source: "FIRESTORE",
      sourceId: "orderDrafts/draft-1",
      label: "Current order draft",
      fieldPaths: ["status", "items", "subtotal", "guestNotes", "currency"],
      facts: { prices: [67] },
    }],
    publicEvidence: () => [],
  };
  const enforced = completeResolvedOrderReviewIfReady(context, prefetch, runtime);
  assert.equal(enforced._safetyIntervention, "SERVER_RESOLVED_ORDER_REVIEW");
  assert.equal(enforced.groundingStatus, "GROUNDED");
  assert.doesNotThrow(() => enforceAgentGroundingPolicies(context, result, runtime));
});

const draftPrefetch = {
  kind: "ORDER_DRAFT_PREFETCHED",
  evidenceId: "order:current",
  order: {
    orderId: "draft-1",
    status: "DRAFT",
    currency: "ILS",
    items: [
      { lineId: "line-1", menuItemId: "steak", name: "סטייק סינטה", quantity: 1, unitPrice: 128, lineTotal: 128, modifiers: [] },
      { lineId: "line-2", menuItemId: "steak", name: "סטייק סינטה", quantity: 1, unitPrice: 128, lineTotal: 128, modifiers: [] },
    ],
    subtotal: 256,
    guestNotes: "",
  },
};

test("duplicate-quantity complaint removes the extra line", () => {
  const context = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content: "למה יש שניים? אני רק רציתי אחד" }],
  };
  const result = buildResolvedOrderCorrectionResult(context, draftPrefetch);
  assert.equal(result.intent, "REMOVE_ITEM");
  assert.deepEqual(result.actions, [{ type: "REMOVE_ITEM", lineId: "line-2", authorizationMessageId: "g1" }]);
});

test("named duplicate correction selects that canonical dish", () => {
  const context = {
    restaurant: { defaultLanguage: "en", currency: "ILS" },
    session: { language: "en", currentGuestLanguage: "en" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content: "I only want one salmon" }],
  };
  const result = buildResolvedOrderCorrectionResult(context, {
    ...draftPrefetch,
    order: {
      ...draftPrefetch.order,
      items: [
        { lineId: "s1", menuItemId: "salmon", name: "Herb salmon", quantity: 2, unitPrice: 80, lineTotal: 160, modifiers: [] },
        { lineId: "p1", menuItemId: "pasta", name: "Pasta rosa", quantity: 2, unitPrice: 60, lineTotal: 120, modifiers: [] },
      ],
    },
  });
  assert.deepEqual(result.actions, [{ type: "UPDATE_QUANTITY", lineId: "s1", quantity: 1, authorizationMessageId: "g1" }]);
});

test("unnamed duplicate correction asks when multiple lines are ambiguous", () => {
  const context = {
    restaurant: { defaultLanguage: "en", currency: "ILS" },
    session: { language: "en", currentGuestLanguage: "en" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content: "Why are there two?" }],
  };
  const result = buildResolvedOrderCorrectionResult(context, {
    ...draftPrefetch,
    order: {
      ...draftPrefetch.order,
      items: [
        { lineId: "s1", menuItemId: "salmon", name: "Herb salmon", quantity: 2, unitPrice: 80, lineTotal: 160, modifiers: [] },
        { lineId: "p1", menuItemId: "pasta", name: "Pasta rosa", quantity: 2, unitPrice: 60, lineTotal: 120, modifiers: [] },
      ],
    },
  });
  assert.equal(result.requiresClarification, true);
  assert.deepEqual(result.actions, [{ type: "NOOP" }]);
  assert.match(result.reply, /Herb salmon/);
  assert.match(result.reply, /Pasta rosa/);
});

test("kitchen submit on a draft stages confirmation instead of adding dishes", () => {
  const context = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content: "כן הגש" }],
  };
  const result = buildResolvedOrderSubmitResult(context, {
    ...draftPrefetch,
    order: { ...draftPrefetch.order, items: [draftPrefetch.order.items[0]], subtotal: 128 },
  });
  assert.equal(result.intent, "ORDER_REVIEW");
  assert.deepEqual(result.actions, [{ type: "REQUEST_ORDER_CONFIRMATION" }]);
  assert.match(result.reply, /סטייק סינטה/);
  assert.match(result.reply, /תגידו כן/);
});

test("סיימתי reads every cart line back before asking to confirm", () => {
  const context = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content: "סיימתי" }],
  };
  const result = buildResolvedOrderSubmitResult(context, {
    ...draftPrefetch,
    order: {
      ...draftPrefetch.order,
      items: [
        { lineId: "l1", menuItemId: "veal", name: "ניוקי פילה עגל", quantity: 1, unitPrice: 98, lineTotal: 98, modifiers: [] },
        { lineId: "l2", menuItemId: "miranda", name: "מירנדה", quantity: 1, unitPrice: 15, lineTotal: 15, modifiers: [] },
      ],
      subtotal: 113,
    },
  });
  assert.equal(result.intent, "ORDER_REVIEW");
  assert.deepEqual(result.actions, [{ type: "REQUEST_ORDER_CONFIRMATION" }]);
  assert.match(result.reply, /ניוקי פילה עגל/);
  assert.match(result.reply, /מירנדה/);
  assert.match(result.reply, /113/);
  assert.match(result.reply, /תגידו כן/);
  assert.equal(result.reply.includes("אלה הפריטים בהזמנה. אם זה מדויק"), false);
});

test("yes after a staged kitchen submit confirms the order", () => {
  const context = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content: "כן" }],
  };
  const result = buildResolvedOrderSubmitResult(context, {
    ...draftPrefetch,
    order: {
      ...draftPrefetch.order,
      status: "PENDING_CONFIRMATION",
      items: [draftPrefetch.order.items[0]],
      subtotal: 128,
    },
  }, { pendingSubmit: true });
  assert.equal(result.intent, "CONFIRM_ORDER");
  assert.deepEqual(result.actions, [{ type: "CONFIRM_ORDER", authorizationMessageId: "g1" }]);
});

test("מאשרת after order-review kitchen invite confirms even while still DRAFT", () => {
  const context = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [
      {
        id: "a0",
        role: "ASSISTANT",
        content: "בהזמנה כרגע:\n• שניצל ירקות × 1 — 59 ₪\nסה״כ 59 ₪. אפשר להוסיף או לשנות מנות. כשתרצו לשלוח למטבח — תגידו לשלוח או לאשר.",
      },
      { id: "g1", role: "GUEST", content: "מאשרת" },
    ],
  };
  const result = buildResolvedOrderSubmitResult(context, {
    ...draftPrefetch,
    order: {
      ...draftPrefetch.order,
      status: "DRAFT",
      items: [{ lineId: "v1", menuItemId: "veg", name: "שניצל ירקות", quantity: 1, unitPrice: 59, lineTotal: 59, modifiers: [] }],
      subtotal: 59,
    },
  }, { pendingSubmit: true });
  assert.equal(result.intent, "CONFIRM_ORDER");
  assert.match(result.reply, /שולח/);
  assert.doesNotMatch(result.reply, /תגידו כן/);
  assert.deepEqual(result.actions, [
    { type: "REQUEST_ORDER_CONFIRMATION" },
    { type: "CONFIRM_ORDER", authorizationMessageId: "g1" },
  ]);
});
