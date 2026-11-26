import assert from "node:assert/strict";
import test from "node:test";
import {
  assistantAskedSideVsSeparateChoice,
  buildResolvedBothDishesResult,
  detectItemRoleAmbiguity,
  guestSideVsSeparateAnswer,
  guestWantsBothMainAndSeparate,
  isSideVsSeparateFollowUp,
} from "./orderDisambiguation.js";

const burger = {
  id: "burger-1",
  name: "המבורגר Demo Restaurant",
  aliases: [],
  description: "",
  categoryName: "עיקריות",
  menuName: "Main",
  ingredients: [],
  dietaryTags: [],
  flavorTags: [],
  recommendationTags: [],
  available: true,
  modifierGroups: [{
    id: "side",
    name: "בחרי תוספת",
    required: true,
    minSelections: 1,
    maxSelections: 1,
    options: [
      { id: "fries", name: "צ'יפס", priceDelta: 0 },
      { id: "green-salad", name: "סלט ירוק", priceDelta: 4 },
    ],
  }],
};

const israeliSalad = {
  id: "salad-1",
  name: "סלט ישראלי קצוץ",
  aliases: [],
  description: "",
  categoryName: "מנות פתיחה",
  menuName: "Main",
  ingredients: ["עגבנייה", "מלפפון"],
  dietaryTags: ["vegan"],
  flavorTags: [],
  recommendationTags: [],
  available: true,
  modifierGroups: [],
};

test("detectItemRoleAmbiguity flags salad with burger when both modifier and menu item exist", () => {
  const ambiguity = detectItemRoleAmbiguity("המבורגר וסלט", [burger, israeliSalad]);
  assert.ok(ambiguity);
  assert.equal(ambiguity.mainItem.id, "burger-1");
  assert.equal(ambiguity.ambiguousTerm, "סלט");
  assert.equal(ambiguity.modifierMatch.option.id, "green-salad");
  assert.equal(ambiguity.standaloneItems[0].id, "salad-1");
});

test("side vs separate follow-up understands guest answers", () => {
  assert.equal(guestSideVsSeparateAnswer("כמנה נפרדת"), "SEPARATE_DISH");
  assert.equal(guestSideVsSeparateAnswer("תוספת ליד ההמבורגר"), "SIDE_MODIFIER");
  const ctx = {
    recentMessages: [
      {
        id: "a1",
        role: "ASSISTANT",
        content: "הסלט — כתוספת ליד ההמבורגר, או כמנה נפרדת מהתפריט?",
      },
      { id: "m1", role: "GUEST", content: "נפרד" },
    ],
  };
  assert.equal(isSideVsSeparateFollowUp(ctx, "נפרד"), "SEPARATE_DISH");
  assert.equal(assistantAskedSideVsSeparateChoice(ctx.recentMessages[0].content), true);
});

test("גם וגם after a side-vs-separate ask means both dishes", () => {
  assert.equal(guestWantsBothMainAndSeparate("רוצה גם לברק וגם אורז"), true);
  assert.equal(guestSideVsSeparateAnswer("רוצה גם לברק וגם אורז"), "BOTH");
  const assistant = "האורז הוא מנה נפרדת מהתפריט. האם תרצו שאוסיף את המנה לברק בלימון ושום להזמנה, או שתרצו להוסיף גם אורז בצד כמנה נפרדת?";
  assert.equal(assistantAskedSideVsSeparateChoice(assistant), true);
  const context = {
    session: { language: "he", currentGuestLanguage: "he" },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g2" },
    recentMessages: [
      { id: "g1", role: "GUEST", content: "אפשר אורז?" },
      { id: "a1", role: "ASSISTANT", content: assistant },
      { id: "g2", role: "GUEST", content: "רוצה גם לברק וגם אורז" },
    ],
  };
  const result = buildResolvedBothDishesResult(context, {
    kind: "BOTH_DISHES_CHOSEN",
    unmatchedLabels: ["אורז"],
    details: [{
      menuItemId: "bream",
      name: "לברק בלימון ושום",
      available: true,
      evidenceId: "menu-detail:bream",
      item: { menuItemId: "bream", name: "לברק בלימון ושום", aliases: ["לברק"], available: true },
    }],
  });
  assert.equal(result.intent, "ADD_ITEM");
  assert.equal(result.actions[0].menuItemId, "bream");
  assert.match(result.reply, /לברק בלימון ושום/);
  assert.match(result.reply, /אורז/);
});
