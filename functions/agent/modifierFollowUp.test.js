import assert from "node:assert/strict";
import test from "node:test";
import {
  assistantAskedToSubmitOrder,
  buildResolvedModifierAddResult,
  buildResolvedModifierClarifyResult,
  buildResolvedModifierConfirmResult,
  guestAnswersModifierChoice,
  isModifierFollowUpAfterExplicitAdd,
  isModifierFollowUpSelection,
  isPendingOrderConfirmation,
  isPendingOrderSubmit,
  matchModifierOption,
  pendingMenuItemSearchQueries,
} from "./modifierFollowUp.js";

const modifierGroups = [{
  id: "side",
  name: "בחרי תוספת",
  required: true,
  minSelections: 1,
  maxSelections: 1,
  options: [
    { id: "fries", name: "צ'יפס", priceDelta: 0 },
    { id: "green-salad", name: "סלט ירוק", priceDelta: 4 },
    { id: "sweet-potato", name: "בטטה אפויה", priceDelta: 6 },
  ],
}];

test("guestAnswersModifierChoice accepts short answers tied to listed options", () => {
  const assistant = "תרצi לבחור תוספת (צ'יפס, סלט ירוק או בטטה אפויה)?";
  assert.equal(guestAnswersModifierChoice("סלט", assistant), true);
  assert.equal(guestAnswersModifierChoice("סלט להמבורגר", assistant), true);
});

test("isModifierFollowUpSelection detects natural side answers", () => {
  const ctx = {
    recentMessages: [
      { id: "m1", role: "GUEST", content: "אני רוצה פסטה והמבורגר" },
      { id: "a1", role: "ASSISTANT", content: "תרצi לבחור תוספת (צ'יפס, סלט ירוק או בטטה אפויה)?" },
      { id: "m2", role: "GUEST", content: "סלט להמבורגר" },
    ],
  };
  assert.equal(isModifierFollowUpSelection(ctx, "סלט להמבורגר"), true);
});

test("isPendingOrderConfirmation accepts yes after guided add confirmation", () => {
  const ctx = {
    recentMessages: [
      {
        id: "a1",
        role: "ASSISTANT",
        content: "אוסיף פסטה רוזה והמבורגר עם סלט ירוק. אם תרצו שאוסיף את זה להזמנה, תגידו כן או כתבו תוסיף.",
      },
      { id: "m1", role: "GUEST", content: "כן" },
    ],
  };
  assert.equal(isPendingOrderConfirmation(ctx, "כן"), true);
  assert.equal(isPendingOrderConfirmation({ recentMessages: [...ctx.recentMessages.slice(0, 1), { id: "m2", role: "GUEST", content: "תוסיף" }] }, "תוסיף"), true);
  assert.equal(isPendingOrderConfirmation({
    recentMessages: [
      { id: "a1", role: "ASSISTANT", content: "פסטה רוזה היא פסטה ברוטב עגבניות ושמנת. תרצו שאוסיף אותה להזמנה?" },
      { id: "m1", role: "GUEST", content: "כן" },
    ],
  }, "כן"), true);
  assert.equal(isPendingOrderConfirmation({
    recentMessages: [
      { id: "a1", role: "ASSISTANT", content: "יש לנו בתפריט פסטה רוזה ב-67 ₪. תרצו להוסיף אותה להזמנה?" },
      { id: "m1", role: "GUEST", content: "כן" },
    ],
  }, "כן"), true);
});

test("yes after submit-the-order is not treated as add-this-dish", () => {
  const ctx = {
    recentMessages: [
      { id: "a1", role: "ASSISTANT", content: "האם תרצי להגיש כעת את ההזמנה לאישור?" },
      { id: "m1", role: "GUEST", content: "כן" },
    ],
  };
  assert.equal(assistantAskedToSubmitOrder(ctx.recentMessages[0].content), true);
  assert.equal(isPendingOrderConfirmation(ctx, "כן"), false);
  assert.equal(isPendingOrderSubmit(ctx, "כן"), true);
});

test("doneness answers after I'll-take-it are modifier follow-ups", () => {
  const ctx = {
    recentMessages: [
      { id: "g1", role: "GUEST", content: "אקח סטייק סינטה" },
      { id: "a1", role: "ASSISTANT", content: "באיזו מידת עשייה תרצה את סטייק סינטה? (מדיום, מדיום-וול, וול דאן)" },
      { id: "g2", role: "GUEST", content: "מדיום" },
    ],
    turn: { anchorMessageId: "g2" },
  };
  assert.equal(isModifierFollowUpSelection(ctx, "מדיום"), true);
  assert.equal(isModifierFollowUpAfterExplicitAdd(ctx, "מדיום"), true);
});

test("doneness after I'll-take-it completes ADD_ITEM with the canonical modifier", () => {
  const context = {
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g2" },
    recentMessages: [
      { id: "g1", role: "GUEST", content: "אקח סטייק סינטה" },
      { id: "a1", role: "ASSISTANT", content: "באיזו מידת עשייה תרצה את סטייק סינטה? (מדיום, מדיום-וול, וול דאן)" },
      { id: "g2", role: "GUEST", content: "מדיום" },
    ],
  };
  const prefetch = {
    kind: "MODIFIER_FOLLOW_UP",
    pendingMenuItemId: "steak",
    pendingMenuItemName: "סטייק סינטה",
    matchedModifierOptionId: "medium",
    matchedModifierOptionName: "מדיום",
    menuDetail: {
      evidenceId: "menu-detail:steak",
      item: {
        menuItemId: "steak",
        name: "סטייק סינטה",
        available: true,
        modifierGroups: [{
          id: "doneness",
          required: true,
          minSelections: 1,
          options: [
            { id: "medium", name: "מדיום" },
            { id: "medium-well", name: "מדיום-וול" },
          ],
        }],
      },
    },
  };
  const result = buildResolvedModifierAddResult(context, prefetch);
  assert.equal(result.intent, "ADD_ITEM");
  assert.deepEqual(result.actions[0].modifierOptionIds, ["medium"]);
  assert.equal(result.actions[0].authorizationMessageId, "g2");
  for (const request of ["Add two steaks", "אקח שני סטייק סינטה"]) {
    context.recentMessages[0].content = request;
    assert.equal(buildResolvedModifierAddResult(context, prefetch).actions[0].quantity, 2);
  }
  context.recentMessages[0].content = "Don't add the steaks";
  assert.equal(buildResolvedModifierAddResult(context, prefetch), null);
});

test("want-to-order then a dish pick then a side is ready to add", () => {
  const ctx = {
    recentMessages: [
      { id: "g0", role: "GUEST", content: "רוצה להזמין מנת בשר משביעה" },
      { id: "a0", role: "ASSISTANT", content: "יש לנו סטייק והמבורגר Demo Restaurant. איזו מהן תרצו?" },
      { id: "g1", role: "GUEST", content: "המבוגר" },
      { id: "a1", role: "ASSISTANT", content: "בטח, המבורגר Demo Restaurant מגיע עם תוספת לבחירה: צ׳יפס, סלט ירוק או בטטה אפויה. איזו תוספת תרצו לידו?" },
      { id: "g2", role: "GUEST", content: "סלט ירוק" },
    ],
    turn: { anchorMessageId: "g2" },
  };
  assert.equal(isModifierFollowUpSelection(ctx, "סלט ירוק"), true);
  assert.equal(isModifierFollowUpAfterExplicitAdd(ctx, "סלט ירוק"), true);
});

test("side answer without an order verb keeps a confirmation instead of stay-active", () => {
  const context = {
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g2" },
    recentMessages: [
      { id: "g1", role: "GUEST", content: "מה יש בהמבורגר?" },
      { id: "a1", role: "ASSISTANT", content: "המבורגר Demo Restaurant מגיע עם תוספת לבחירה: צ׳יפס, סלט ירוק או בטטה אפויה. איזו תוספת תרצו לידו?" },
      { id: "g2", role: "GUEST", content: "סלט ירוק" },
    ],
  };
  const prefetch = {
    kind: "MODIFIER_FOLLOW_UP",
    pendingMenuItemId: "burger",
    pendingMenuItemName: "המבורגר Demo Restaurant",
    matchedModifierOptionId: "green-salad",
    matchedModifierOptionName: "סלט ירוק",
    menuDetail: {
      evidenceId: "menu-detail:burger",
      item: {
        menuItemId: "burger",
        name: "המבורגר Demo Restaurant",
        available: true,
        modifierGroups,
      },
    },
  };
  assert.equal(buildResolvedModifierAddResult(context, prefetch), null);
  const confirmed = buildResolvedModifierConfirmResult(context, prefetch);
  assert.match(confirmed.reply, /סלט ירוק/);
  assert.deepEqual(confirmed.actions, [{ type: "NOOP" }]);
});

test("matchModifierOption resolves short Hebrew answers to canonical options", () => {
  assert.equal(matchModifierOption("סלט", modifierGroups)?.option.id, "green-salad");
  assert.equal(matchModifierOption("בטטה", modifierGroups)?.option.id, "sweet-potato");
  assert.equal(matchModifierOption("צ'יפס", modifierGroups)?.option.id, "fries");
});

test("pendingMenuItemSearchQueries uses guest request and assistant side prompt", () => {
  const queries = pendingMenuItemSearchQueries({
    recentMessages: [
      { id: "m1", role: "GUEST", content: "אפשר המבורגר?" },
      {
        id: "a1",
        role: "ASSISTANT",
        content: "בשמחה! איזו תוספת תרצה לצד ההמבורגר Demo Restaurant (79 ₪)?\nהאפשרויות לבחירה הן:\n* צ'יפס\n* סלט ירוק",
      },
      { id: "m2", role: "GUEST", content: "סלט" },
    ],
  });
  assert.ok(queries.some((query) => query.includes("המבורגר")));
});

test("pendingMenuItemSearchQueries prefers conversation focus name", () => {
  const queries = pendingMenuItemSearchQueries({
    session: {
      conversationFocus: {
        primaryMenuItemId: "burger",
        primaryMenuItemName: "המבורגר Demo Restaurant",
      },
    },
    recentMessages: [
      { id: "a1", role: "ASSISTANT", content: "איזו תוספת תרצו ליד המנה?" },
      { id: "g2", role: "GUEST", content: "סלט ירוק" },
    ],
  });
  assert.equal(queries[0], "המבורגר Demo Restaurant");
});

test("unmatched side answer re-asks canonical options locally", () => {
  const context = {
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g2" },
    recentMessages: [
      { id: "a1", role: "ASSISTANT", content: "המבורגר Demo Restaurant מגיע עם תוספת לבחירה: צ׳יפס, סלט ירוק או בטטה אפויה. איזו תוספת תרצו לידו?" },
      { id: "g2", role: "GUEST", content: "בטטה" },
    ],
  };
  const prefetch = {
    kind: "MODIFIER_FOLLOW_UP",
    pendingMenuItemId: "burger",
    pendingMenuItemName: "המבורגר Demo Restaurant",
    matchedModifierOptionId: null,
    matchedModifierOptionName: null,
    menuDetail: {
      evidenceId: "menu-detail:burger",
      item: {
        menuItemId: "burger",
        name: "המבורגר Demo Restaurant",
        available: true,
        modifierGroups: [{
          id: "side",
          required: true,
          minSelections: 1,
          options: [
            { id: "fries", name: "צ׳יפס", available: true },
            { id: "green-salad", name: "סלט ירוק", available: true },
            { id: "potato", name: "בטטה אפויה", available: true },
          ],
        }],
      },
    },
  };
  // Force clarify: guest text appears in the assistant prompt but is not a real option.
  const nonsense = {
    ...context,
    recentMessages: [
      context.recentMessages[0],
      { id: "g2", role: "GUEST", content: "תוספת" },
    ],
  };
  const clarified = buildResolvedModifierClarifyResult(nonsense, prefetch);
  assert.equal(clarified._safetyIntervention, "SERVER_RESOLVED_MODIFIER_CLARIFY");
  assert.match(clarified.reply, /צ׳יפס|סלט ירוק|בטטה/);
  assert.equal(clarified.requiresHumanReview, false);
});
