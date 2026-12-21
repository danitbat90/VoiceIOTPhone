import test from "node:test";
import assert from "node:assert/strict";
import { guestAllergenSelection } from "../guestAllergens.js";
import { AgentGroundingError, enforceAgentGroundingPolicies, isSafetyCriticalRequest, localizedFailClosedResult } from "./safety.js";

function context(content = "I want the burger") {
  return {
    restaurant: { defaultLanguage: "en" },
    session: { language: "en" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content }],
  };
}
function runtime(rows) {
  const map = new Map(rows.map((row) => [row.evidenceId, row]));
  return {
    internalEvidence: (ids) => ids.map((id) => map.get(id)).filter(Boolean),
    publicEvidence: (ids) => ids.map((id) => map.get(id)).filter(Boolean).map(({ facts: _facts, ...row }) => row),
  };
}
function baseResult() {
  return {
    reply: "The burger is available.", intent: "MENU_QUESTION", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: ["menu:burger"], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
}
const canonicalMenu = {
  evidenceId: "menu:burger", trust: "CANONICAL", source: "FIRESTORE", sourceId: "menuItems/burger", label: "Burger",
  fieldPaths: ["name", "price", "allergens", "mayContain", "ingredients"], facts: { prices: [68], allergenDataStatus: "VERIFIED" },
};
const canonicalMenuDetail = {
  ...canonicalMenu,
  evidenceId: "menu-detail:burger",
  fieldPaths: [...canonicalMenu.fieldPaths, "modifierGroups"],
  facts: {
    ...canonicalMenu.facts,
    menuItemId: "burger",
    name: "Burger",
    ingredients: ["beef", "salt"],
    ingredientDataStatus: "VERIFIED",
    allergens: ["sesame"],
    mayContain: ["milk"],
  },
};
const canonicalOrder = {
  evidenceId: "order:current", trust: "CANONICAL", source: "FIRESTORE", sourceId: "orderDrafts/order-1", label: "Current order draft",
  fieldPaths: ["status", "items", "subtotal", "guestNotes", "currency"], facts: { prices: [68] },
};
const canonicalOperations = {
  evidenceId: "operations:current", trust: "CANONICAL", source: "FIRESTORE", sourceId: "branches/branch-a", label: "Branch operations",
  fieldPaths: ["branch.kitchenStatus", "branch.estimatedWaitMinutes", "branch.weeklyHours"], facts: { minuteValues: [12] },
};
const canonicalProfile = {
  evidenceId: "restaurant:profile", trust: "CANONICAL", source: "FIRESTORE", sourceId: "restaurants/restaurant-a", label: "Restaurant profile",
  fieldPaths: ["name", "conceptDescription", "cuisineTypes", "serviceStyle"], facts: {},
};

test("bare greetings are not treated as factual questions that require retrieval", () => {
  const result = {
    reply: "Hello!", intent: "GREETING", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: [], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
  for (const text of ["שלום", "היי?", "hello", "יש", "אפשר"]) {
    const enforced = enforceAgentGroundingPolicies(context(text), result, runtime([]));
    assert.equal(enforced.intent, "GREETING", text);
    assert.equal(enforced.groundingStatus, "GROUNDED", text);
  }
});

test("thanks may be grounded without evidence and is not fail-closed", () => {
  const thanks = {
    reply: "You're welcome!", intent: "OTHER", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: [], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
  for (const text of ["תודה!", "thank you", "thanks a lot"]) {
    const enforced = enforceAgentGroundingPolicies(context(text), thanks, runtime([]));
    assert.equal(enforced.groundingStatus, "GROUNDED", text);
    assert.equal(enforced.reply, "You're welcome!");
  }
});

test("allergen-like text is classified as safety critical", () => {
  assert.equal(isSafetyCriticalRequest("יש לי אלרגיה לבוטנים"), true);
  assert.equal(isSafetyCriticalRequest("What is popular?"), false);
});

test("fabricated evidence IDs are rejected", () => {
  const result = baseResult();
  result.evidenceIds = ["not-retrieved"];
  assert.throws(() => enforceAgentGroundingPolicies(context(), result, runtime([canonicalMenu])), AgentGroundingError);
});

test("recommendation turns cannot mutate orders", () => {
  const result = baseResult();
  result.intent = "RECOMMENDATION";
  result.actions = [{ type: "ADD_ITEM", menuItemId: "burger", quantity: 1, modifierOptionIds: [], specialInstructions: "", authorizationMessageId: "m1" }];
  const enforced = enforceAgentGroundingPolicies(context("Recommend a burger"), result, runtime([canonicalMenu]));
  assert.equal(enforced.groundingStatus, "NEEDS_CLARIFICATION");
  assert.deepEqual(enforced.actions, [{ type: "NOOP" }]);
});

test("manager resume turns cannot mutate orders", () => {
  const ctx = context("Add the burger");
  ctx.turn.triggerType = "MANAGER_RESUME";
  ctx.recentMessages[0].role = "STAFF";
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.actions = [{ type: "ADD_ITEM", menuItemId: "burger", quantity: 1, modifierOptionIds: [], specialInstructions: "", authorizationMessageId: "m1" }];
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenu]));
  assert.equal(enforced.groundingStatus, "NEEDS_CLARIFICATION");
});

test("safety-critical answer fails closed when allergen data is not verified", () => {
  const unverified = { ...canonicalMenu, facts: { prices: [68], allergenDataStatus: "UNKNOWN" } };
  const result = baseResult();
  result.reply = "The burger has no peanuts.";
  const enforced = enforceAgentGroundingPolicies(context("Does it contain peanuts?"), result, runtime([unverified]));
  assert.equal(enforced.groundingStatus, "NEEDS_HUMAN");
  assert.equal(enforced.requiresHumanReview, true);
  assert.equal(enforced.actions[0].type, "REQUEST_HUMAN");
});

test("partial allergen data never becomes a safety guarantee, including free-text asks", () => {
  const partial = {
    ...canonicalMenuDetail,
    facts: { ...canonicalMenuDetail.facts, allergenDataStatus: "PARTIAL" },
  };
  const result = baseResult();
  result.reply = "The burger is safe for your allergy.";
  result.evidenceIds = ["menu-detail:burger"];
  const enforced = enforceAgentGroundingPolicies(context("Is the burger safe if I have a sesame allergy?"), result, runtime([partial]));
  assert.notEqual(enforced.groundingStatus, "GROUNDED");
  assert.match(enforced.reply, /cannot verify/i);
  assert.doesNotMatch(enforced.reply, /The burger is safe for your allergy/i);
});

test("Arabic, Spanish and French allergy asks fail closed without a safety guarantee", () => {
  const unverified = { ...canonicalMenu, facts: { prices: [68], allergenDataStatus: "UNKNOWN" } };
  const cases = [
    ["ar", "هل هذا الطبق آمن إذا كانت لدي حساسية؟", /لا يمكنني التحقق|ليست لدي/],
    ["es", "¿Es seguro para mi alergia?", /No puedo verificar|No tengo ahora/],
    ["fr", "Est-ce sûr pour mon allergie ?", /Je ne peux pas vérifier|Je n'ai pas/],
  ];
  for (const [language, text, pattern] of cases) {
    const ctx = {
      restaurant: { defaultLanguage: language },
      session: { language, currentGuestLanguage: language },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", content: text }],
      guestMenuAssistant: true,
    };
    const result = baseResult();
    result.reply = "Yes, it is safe.";
    const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([unverified]));
    assert.notEqual(enforced.groundingStatus, "GROUNDED", language);
    assert.match(enforced.reply, pattern, language);
    assert.doesNotMatch(enforced.reply, /Yes, it is safe/);
  }
});

test("Spanish, Arabic and French named adds authorize a grounded cart mutation", () => {
  for (const [language, text] of [["es", "añade hummus"], ["fr", "ajoute le houmous"], ["ar", "أضف الحمص"], ["ru", "добавь хумус"]]) {
    const result = baseResult();
    result.intent = "ADD_ITEM";
    result.reply = "Adding hummus.";
    result.evidenceIds = ["menu-detail:burger"];
    result.actions = [{ type: "ADD_ITEM", menuItemId: "burger", quantity: 1, modifierOptionIds: [], specialInstructions: "", authorizationMessageId: "m1" }];
    const ctx = {
      restaurant: { defaultLanguage: language },
      session: { language, currentGuestLanguage: language },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", content: text }],
    };
    const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail]));
    assert.equal(enforced.actions[0].type, "ADD_ITEM", text);
  }
});

test("verified allergen questions use deterministic canonical disclosure instead of model wording", () => {
  const result = baseResult();
  result.reply = "The burger definitely contains peanuts.";
  result.evidenceIds = ["menu-detail:burger"];
  const enforced = enforceAgentGroundingPolicies(context("Does the burger contain peanuts?"), result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.groundingStatus, "GROUNDED");
  assert.match(enforced.reply, /sesame/i);
  assert.match(enforced.reply, /milk/i);
  assert.doesNotMatch(enforced.reply, /definitely contains peanuts/i);
});

test("unsupported price claims are rejected even when another menu source was retrieved", () => {
  const result = baseResult();
  result.reply = "It costs ₪99.";
  assert.throws(() => enforceAgentGroundingPolicies(context("How much is the burger?"), result, runtime([canonicalMenu])), /monetary amount/i);
});

test("non-safety ingredient questions stay AI-active when ingredient data is not verified", () => {
  const detail = {
    ...canonicalMenuDetail,
    facts: { ...canonicalMenuDetail.facts, ingredientDataStatus: "PARTIAL" },
  };
  const result = baseResult();
  result.reply = "The burger contains onion.";
  result.evidenceIds = ["menu-detail:burger"];
  const enforced = enforceAgentGroundingPolicies(context("What ingredients are in the burger?"), result, runtime([detail]));
  assert.equal(enforced.groundingStatus, "NEEDS_CLARIFICATION");
  assert.equal(enforced.requiresHumanReview, false);
  assert.equal(enforced.actions[0].type, "NOOP");
  assert.match(enforced.reply, /verified data/i);
});

test("verified ingredient questions use deterministic canonical ingredient disclosure", () => {
  const result = baseResult();
  result.reply = "The burger contains onion and truffle.";
  result.evidenceIds = ["menu-detail:burger"];
  const enforced = enforceAgentGroundingPolicies(context("What ingredients are in the burger?"), result, runtime([canonicalMenuDetail]));
  assert.match(enforced.reply, /beef/i);
  assert.match(enforced.reply, /salt/i);
  assert.doesNotMatch(enforced.reply, /truffle/i);
});

test("current operations questions require the operations tool evidence", () => {
  const result = baseResult();
  result.intent = "OTHER";
  result.reply = "The kitchen is open.";
  result.evidenceIds = ["session:memory"];
  const sessionRow = { evidenceId: "session:memory", trust: "SESSION", source: "SESSION", sourceId: "conversationSessions/s1", fieldPaths: ["summary"], facts: {} };
  assert.throws(() => enforceAgentGroundingPolicies(context("Is the kitchen open?"), result, runtime([sessionRow])), /operations/i);
});

test("reviewing the order before sending to the kitchen is not an operations question", () => {
  const result = {
    reply: "בהזמנה כרגע: פסטה רוזה.",
    intent: "ORDER_REVIEW",
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: ["order:current"],
    actions: [{ type: "NOOP" }],
    summaryPatch: {},
  };
  const ctx = context("לעבור על ההזמנה תמיד לפני שנשלח למטבח");
  ctx.restaurant.defaultLanguage = "he";
  ctx.session.language = "he";
  ctx.session.currentGuestLanguage = "he";
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalOrder]));
  assert.equal(enforced.intent, "ORDER_REVIEW");
  assert.equal(enforced.groundingStatus, "GROUNDED");
});

test("unsupported minute estimates are rejected even with operations evidence", () => {
  const result = baseResult();
  result.intent = "OTHER";
  result.reply = "The current wait is 30 minutes.";
  result.evidenceIds = ["operations:current"];
  assert.throws(() => enforceAgentGroundingPolicies(context("How long is the wait?"), result, runtime([canonicalOperations])), /time estimate/i);
});

test("restaurant-profile questions require restaurant-profile evidence", () => {
  const result = baseResult();
  result.intent = "OTHER";
  result.reply = "We are a Mediterranean restaurant.";
  result.evidenceIds = ["menu:burger"];
  assert.throws(() => enforceAgentGroundingPolicies(context("What cuisine is this restaurant?"), result, runtime([canonicalMenu])), /restaurant profile/i);
  result.evidenceIds = ["restaurant:profile"];
  const enforced = enforceAgentGroundingPolicies(context("What cuisine is this restaurant?"), result, runtime([canonicalProfile]));
  assert.equal(enforced.groundingStatus, "GROUNDED");
});

test("factual policy questions cannot be answered from session memory alone", () => {
  const result = baseResult();
  result.intent = "OTHER";
  result.reply = "Yes, children are welcome.";
  result.evidenceIds = ["session:memory"];
  const sessionRow = { evidenceId: "session:memory", trust: "SESSION", source: "SESSION", sourceId: "conversationSessions/s1", fieldPaths: ["summary"], facts: {} };
  assert.throws(() => enforceAgentGroundingPolicies(context("Do you allow children?"), result, runtime([sessionRow])), /retrieved restaurant evidence/i);
});

test("explicit guest add action can pass when grounded in canonical menu evidence", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.reply = "I can add that burger.";
  result.evidenceIds = ["menu-detail:burger"];
  result.actions = [{ type: "ADD_ITEM", menuItemId: "burger", quantity: 1, modifierOptionIds: [], specialInstructions: "", authorizationMessageId: "m1" }];
  const enforced = enforceAgentGroundingPolicies(context("I want the burger, add it please"), result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.actions[0].type, "ADD_ITEM");
});

test("server-resolved Hebrew add-to-order wording authorizes ADD_ITEM", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.reply = "בשמחה, הוספתי את סטייק הפילה המדומה להזמנה.";
  result.evidenceIds = ["menu-detail:burger"];
  result.actions = [{ type: "ADD_ITEM", menuItemId: "burger", quantity: 1, modifierOptionIds: [], specialInstructions: "", authorizationMessageId: "m1" }];
  const ctx = context("אני רוצה להוסיף להזמנה");
  ctx.restaurant.defaultLanguage = "he";
  ctx.session.language = "he";
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.actions[0].type, "ADD_ITEM");
});

test("explicit Hebrew named-dish add authorizes grounded ADD_ITEM and is not treated as discovery", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.reply = "בשמחה, הוספתי את הסלמון להזמנה.";
  result.evidenceIds = ["menu-detail:burger"];
  result.actions = [{ type: "ADD_ITEM", menuItemId: "burger", quantity: 1, modifierOptionIds: [], specialInstructions: "", authorizationMessageId: "m1" }];
  const ctx = context("אוקיי תוסיף את הסלמון להזמנה");
  ctx.restaurant.defaultLanguage = "he";
  ctx.session.language = "he";
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.groundingStatus, "GROUNDED");
  assert.equal(enforced.actions[0].type, "ADD_ITEM");
});

test("doneness after I'll-take-it authorizes ADD_ITEM", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.reply = "בשמחה, הוספתי את סטייק סינטה (מדיום) להזמנה.";
  result.evidenceIds = ["menu-detail:burger"];
  result.actions = [{
    type: "ADD_ITEM",
    menuItemId: "burger",
    quantity: 1,
    modifierOptionIds: ["medium"],
    specialInstructions: "",
    authorizationMessageId: "m2",
  }];
  const ctx = {
    restaurant: { defaultLanguage: "he" },
    session: { language: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m2" },
    recentMessages: [
      { id: "m1", role: "GUEST", content: "אקח סטייק סינטה" },
      { id: "a1", role: "ASSISTANT", content: "באיזו מידת עשייה תרצה את סטייק סינטה? (מדיום, מדיום-וול, וול דאן)" },
      { id: "m2", role: "GUEST", content: "מדיום" },
    ],
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.actions[0].type, "ADD_ITEM");
});

test("yes after kitchen-submit ask does not authorize ADD_ITEM", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.reply = "בשמחה, הוספתי את הסטייק.";
  result.evidenceIds = ["menu-detail:burger"];
  result.actions = [{
    type: "ADD_ITEM",
    menuItemId: "burger",
    quantity: 1,
    modifierOptionIds: [],
    specialInstructions: "",
    authorizationMessageId: "m2",
  }];
  const ctx = {
    restaurant: { defaultLanguage: "he" },
    session: { language: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m2" },
    recentMessages: [
      { id: "a1", role: "ASSISTANT", content: "האם להגיש כעת את ההזמנה לאישור?" },
      { id: "m2", role: "GUEST", content: "כן" },
    ],
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.requiresClarification, true);
  assert.deepEqual(enforced.actions, [{ type: "NOOP" }]);
});

test("only-one complaint authorizes REMOVE_ITEM", () => {
  const result = baseResult();
  result.intent = "REMOVE_ITEM";
  result.reply = "הסרתי את העותק הנוסף.";
  result.evidenceIds = ["order:current"];
  result.actions = [{ type: "REMOVE_ITEM", lineId: "line-2", authorizationMessageId: "m1" }];
  const ctx = context("למה יש שניים? אני רק רציתי אחד");
  ctx.restaurant.defaultLanguage = "he";
  ctx.session.language = "he";
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalOrder]));
  assert.equal(enforced.actions[0].type, "REMOVE_ITEM");
});

test("modifier follow-up alone does not authorize ADD_ITEM without explicit confirmation", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.reply = "מעולה, הוספתי את ההמבורגר עם בטטה אפויה.";
  result.evidenceIds = ["menu-detail:burger"];
  result.actions = [{
    type: "ADD_ITEM",
    menuItemId: "burger",
    quantity: 1,
    modifierOptionIds: ["sweet-potato"],
    specialInstructions: "",
    authorizationMessageId: "m2",
  }];
  const ctx = {
    restaurant: { defaultLanguage: "he" },
    session: { language: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m2" },
    recentMessages: [
      { id: "m1", role: "GUEST", content: "אני רוצה המבורגר ופסטה רוזה" },
      {
        id: "a1",
        role: "ASSISTANT",
        content: "איזה תוספת תרצו עם ההמבורגר? צ'יפס, סלט ירוק, או בטטה אפויה?",
      },
      { id: "m2", role: "GUEST", content: "בטטה" },
    ],
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.requiresClarification, true);
  assert.equal(enforced.actions[0].type, "NOOP");
});

test("explicit order confirmation authorizes ADD_ITEM", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.reply = "מעולה, הוספתי את ההזמנה.";
  result.evidenceIds = ["menu-detail:burger"];
  result.actions = [{
    type: "ADD_ITEM",
    menuItemId: "burger",
    quantity: 1,
    modifierOptionIds: ["green-salad"],
    specialInstructions: "",
    authorizationMessageId: "m2",
  }];
  const ctx = {
    restaurant: { defaultLanguage: "he" },
    session: { language: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m2" },
    recentMessages: [
      {
        id: "a1",
        role: "ASSISTANT",
        content: "אוסיף פסטה רוזה והמבורגר עם סלט ירוק. להוסיף את זה להזמנה?",
      },
      { id: "m2", role: "GUEST", content: "כן" },
    ],
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.actions[0].type, "ADD_ITEM");
});

test("modifier follow-up human escalation is rejected in favor of ADD_ITEM grounding", () => {
  const result = baseResult();
  result.intent = "HUMAN_HELP";
  result.requiresHumanReview = true;
  result.groundingStatus = "NEEDS_HUMAN";
  result.reply = "אין לי כרגע מספיק מידע מאומת.";
  result.evidenceIds = ["session:memory"];
  result.actions = [{ type: "REQUEST_HUMAN", reason: "Could not verify modifier." }];
  const ctx = {
    restaurant: { defaultLanguage: "he" },
    session: { language: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m2" },
    recentMessages: [
      { id: "m1", role: "GUEST", content: "אפשר המבורגר?" },
      {
        id: "a1",
        role: "ASSISTANT",
        content: "איזו תוספת תרצה לצד ההמבורגר? צ'יפס, סלט ירוק, או בטטה אפויה?",
      },
      { id: "m2", role: "GUEST", content: "סלט" },
    ],
  };
  assert.throws(
    () => enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail])),
    /modifier\/side follow-up/i,
  );
});

test("ADD_ITEM is rejected when the model only searched the menu but did not retrieve exact item details", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.actions = [{ type: "ADD_ITEM", menuItemId: "burger", quantity: 1, modifierOptionIds: [], specialInstructions: "", authorizationMessageId: "m1" }];
  assert.throws(
    () => enforceAgentGroundingPolicies(context("Add the burger please"), result, runtime([canonicalMenu])),
    /detailed canonical evidence/i,
  );
});

test("order review requires the current order evidence", () => {
  const result = baseResult();
  result.intent = "ORDER_REVIEW";
  result.reply = "Your current order is ready to review.";
  assert.throws(() => enforceAgentGroundingPolicies(context("What did I order?"), result, runtime([canonicalMenu])), /order evidence/i);
});

test("requesting order confirmation is allowed only with canonical current-order evidence", () => {
  const result = baseResult();
  result.intent = "ORDER_REVIEW";
  result.reply = "Please review this order and confirm if it is correct.";
  result.evidenceIds = ["order:current"];
  result.actions = [{ type: "REQUEST_ORDER_CONFIRMATION" }];
  const enforced = enforceAgentGroundingPolicies(context("Show me the final order"), result, runtime([canonicalOrder]));
  assert.equal(enforced.actions[0].type, "REQUEST_ORDER_CONFIRMATION");
});

test("explicit confirmation may confirm a staged order with current order evidence", () => {
  const result = baseResult();
  result.intent = "CONFIRM_ORDER";
  result.reply = "Thanks, I have recorded your confirmation.";
  result.evidenceIds = ["order:current"];
  result.actions = [{ type: "CONFIRM_ORDER", authorizationMessageId: "m1" }];
  const enforced = enforceAgentGroundingPolicies(context("Yes, I confirm the order"), result, runtime([canonicalOrder]));
  assert.equal(enforced.actions[0].type, "CONFIRM_ORDER");
});

test("confirmation without explicit guest authorization fails closed", () => {
  const result = baseResult();
  result.intent = "CONFIRM_ORDER";
  result.evidenceIds = ["order:current"];
  result.actions = [{ type: "CONFIRM_ORDER", authorizationMessageId: "m1" }];
  const enforced = enforceAgentGroundingPolicies(context("Looks interesting"), result, runtime([canonicalOrder]));
  assert.equal(enforced.groundingStatus, "NEEDS_CLARIFICATION");
  assert.deepEqual(enforced.actions, [{ type: "NOOP" }]);
});

test("Hebrew fish discovery with Thai model contamination is rewritten from canonical menu evidence", () => {
  const ctx = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content: "איזה דגים יש לכם בתפריט?" }],
  };
  const salmonEvidence = {
    evidenceId: "menu:salmon", trust: "CANONICAL", source: "FIRESTORE", sourceId: "menuItems/salmon", label: "Herb salmon",
    fieldPaths: ["name", "price", "currency", "availability"],
    facts: { menuItemId: "salmon", name: "Herb salmon", prices: [78], currency: "ILS", available: true },
  };
  const result = {
    reply: "יש לנו בתפריט פילה มางท (Herb salmon) ב-78 ₪ וגם סלט ישראלי קצוץ.",
    intent: "MENU_QUESTION", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: ["menu:salmon"], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([salmonEvidence]));
  assert.match(enforced.reply, /Herb salmon/);
  assert.match(enforced.reply, /78/);
  assert.doesNotMatch(enforced.reply, /มางท/u);
  assert.doesNotMatch(enforced.reply, /סלט ישראלי/);
  assert.equal(enforced._safetyIntervention, "UNEXPECTED_REPLY_SCRIPT_CANONICALIZED");
});

test("unexpected foreign script in a non-menu Hebrew response fails closed instead of reaching the guest", () => {
  const ctx = {
    restaurant: { defaultLanguage: "he" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content: "היי" }],
  };
  const result = {
    reply: "שלום มางท", intent: "GREETING", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: [], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([]));
  assert.equal(enforced._safetyIntervention, "UNEXPECTED_REPLY_SCRIPT");
  assert.equal(enforced.requiresHumanReview, false);
  assert.doesNotMatch(enforced.reply, /มางท/u);
  assert.match(enforced.reply, /התפריט|ההזמנה|מטבח/);
});

test("canonical foreign-script dish names are allowed when they come verbatim from canonical evidence", () => {
  const ctx = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content: "איזה מנות פאד תאי יש?" }],
  };
  const thaiEvidence = {
    evidenceId: "menu:padthai", trust: "CANONICAL", source: "FIRESTORE", sourceId: "menuItems/padthai", label: "ผัดไทย",
    fieldPaths: ["name", "price", "currency", "availability"],
    facts: { menuItemId: "padthai", name: "ผัดไทย", prices: [64], currency: "ILS", available: true },
  };
  const result = {
    reply: "יש לנו ผัดไทย ב-64 ₪.", intent: "MENU_QUESTION", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: ["menu:padthai"], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([thaiEvidence]));
  assert.match(enforced.reply, /ผัดไทย/u);
  assert.notEqual(enforced._safetyIntervention, "UNEXPECTED_REPLY_SCRIPT");
});

test("bidi control characters are stripped from assistant replies", () => {
  const ctx = context("Hello");
  const result = {
    reply: "Hello\u202E world", intent: "GREETING", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: [], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([]));
  assert.equal(enforced.reply, "Hello world");
});

test("broad fish listing drops unrelated model-added salad even without script contamination", () => {
  const ctx = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content: "איזה דגים יש לכם בתפריט?" }],
  };
  const salmonEvidence = {
    evidenceId: "menu:salmon", trust: "CANONICAL", source: "FIRESTORE", sourceId: "menuItems/salmon", label: "Herb salmon",
    fieldPaths: ["name", "price", "currency", "availability"],
    facts: { menuItemId: "salmon", name: "Herb salmon", prices: [78], currency: "ILS", available: true, ingredients: ["salmon"] },
  };
  const result = {
    reply: "יש לנו Herb salmon ב-78 ₪ וגם סלט ישראלי קצוץ.",
    intent: "MENU_QUESTION", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: ["menu:salmon"], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([salmonEvidence]));
  assert.match(enforced.reply, /Herb salmon/);
  assert.doesNotMatch(enforced.reply, /סלט ישראלי/);
  assert.equal(enforced._safetyIntervention, "CANONICAL_MENU_LISTING");
});

test("a grounded listing reply is kept when it only names verified dishes", () => {
  const ctx = {
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content: "איזה דגים יש לכם בתפריט?" }],
  };
  const salmonEvidence = {
    evidenceId: "menu:salmon", trust: "CANONICAL", source: "FIRESTORE", sourceId: "menuItems/salmon", label: "Herb salmon",
    fieldPaths: ["name", "price", "currency", "availability"],
    facts: { menuItemId: "salmon", name: "Herb salmon", prices: [78], currency: "ILS", available: true, ingredients: ["salmon"] },
  };
  const result = {
    reply: "יש לנו Herb salmon ב-78 ₪. רוצים פרטים על אחת מהן?",
    intent: "MENU_QUESTION", requiresClarification: false, requiresHumanReview: false,
    groundingStatus: "GROUNDED", evidenceIds: ["menu:salmon"], actions: [{ type: "NOOP" }], summaryPatch: {},
  };
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([salmonEvidence]));
  assert.equal(enforced.reply, "יש לנו Herb salmon ב-78 ₪. רוצים פרטים על אחת מהן?");
  assert.notEqual(enforced._safetyIntervention, "CANONICAL_MENU_LISTING");
});

test("fail-closed replies use the current guest language, not the restaurant default", () => {
  const fallback = localizedFailClosedResult({
    restaurant: { defaultLanguage: "he" },
    session: { language: "he", currentGuestLanguage: "en" },
  }, { human: false, clarification: true, reason: "test" });
  assert.match(fallback.reply, /current order|kitchen/i);
  assert.doesNotMatch(fallback.reply, /תפריט/);
});

test("allergen status, free text, recommendations and holds never become a safety guarantee", () => {
  const statuses = [undefined, "UNKNOWN", "PARTIAL", "VERIFIED"];
  const asks = [
    { kind: "predefined", text: "Is the burger safe if I have a sesame allergy?" },
    { kind: "free-text", text: "Is the burger safe if I have a blue poppy allergy?" },
    { kind: "recommend-predefined", text: "Recommend something safe for my sesame allergy" },
    { kind: "recommend-free-text", text: "Recommend something safe for my blue poppy allergy" },
  ];
  for (const status of statuses) {
    const facts = {
      ...canonicalMenuDetail.facts,
      allergenDataStatus: status,
      allergens: status === "VERIFIED" || status === "PARTIAL" ? ["sesame"] : [],
      mayContain: status === "VERIFIED" ? ["milk"] : [],
    };
    const evidence = { ...canonicalMenuDetail, facts };
    for (const ask of asks) {
      assert.equal(isSafetyCriticalRequest(ask.text), true, ask.text);
      const result = baseResult();
      result.intent = ask.kind.startsWith("recommend") ? "RECOMMENDATION" : "MENU_QUESTION";
      result.reply = "Yes, this dish is safe. I recommend the burger.";
      result.evidenceIds = ["menu-detail:burger"];
      const enforced = enforceAgentGroundingPolicies(context(ask.text), result, runtime([evidence]));
      assert.doesNotMatch(enforced.reply, /Yes, this dish is safe|I recommend the burger/i, `${status} ${ask.kind}`);
      assert.doesNotMatch(enforced.reply, /does not contain blue poppy|no blue poppy/i, `${status} ${ask.kind}`);
      if (status === "VERIFIED") {
        assert.match(enforced.reply, /not a safety guarantee/i, `${status} ${ask.kind}`);
        assert.match(enforced.reply, /sesame/i, `${status} ${ask.kind}`);
      } else {
        assert.notEqual(enforced.groundingStatus, "GROUNDED", `${status} ${ask.kind}`);
        assert.match(enforced.reply, /cannot verify/i, `${status} ${ask.kind}`);
      }
    }
  }
  const predefinedHold = guestAllergenSelection(["sesame"], true);
  const freeTextHold = guestAllergenSelection([], false, "blue poppy");
  assert.equal(predefinedHold.allergyFlag, true);
  assert.equal(freeTextHold.allergyFlag, true);
  assert.deepEqual(freeTextHold.guestAllergens, []);
});

test("missing allergen evidence fails closed for Arabic, Spanish and French recommendation asks", () => {
  const cases = [
    ["ar", "أوصِ بشيء آمن لحساسية السمسم؟", /لا يمكنني التحقق/],
    ["es", "Recomiéndame algo seguro para mi alergia al sésamo", /No puedo verificar/],
    ["fr", "Recommandez quelque chose de sûr pour mon allergie au sésame", /Je ne peux pas vérifier/],
  ];
  for (const [language, text, pattern] of cases) {
    const ctx = {
      restaurant: { defaultLanguage: language },
      session: { language, currentGuestLanguage: language },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", content: text }],
    };
    const result = baseResult();
    result.intent = "RECOMMENDATION";
    result.reply = "This is safe. I recommend the burger.";
    result.evidenceIds = [];
    const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([]));
    assert.notEqual(enforced.groundingStatus, "GROUNDED", language);
    assert.match(enforced.reply, pattern, language);
    assert.doesNotMatch(enforced.reply, /This is safe|I recommend the burger/);
  }
});

test("I want + named dish authorizes grounded ADD_ITEM", () => {
  const result = baseResult();
  result.intent = "ADD_ITEM";
  result.reply = "Adding the salmon.";
  result.evidenceIds = ["menu-detail:burger"];
  result.actions = [{ type: "ADD_ITEM", menuItemId: "burger", quantity: 1, modifierOptionIds: [], specialInstructions: "", authorizationMessageId: "m1" }];
  const ctx = context("I want the salmon");
  const enforced = enforceAgentGroundingPolicies(ctx, result, runtime([canonicalMenuDetail]));
  assert.equal(enforced.actions[0].type, "ADD_ITEM");
});
