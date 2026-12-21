import test from "node:test";
import assert from "node:assert/strict";
import {
  buildLiveVoiceRequiredModifierResult,
  isLiveVoiceAddAuthorized,
  isLiveVoiceCartSubmitAuthorized,
  isLiveVoiceRemoveAuthorized,
  isLiveVoiceUpdateQuantityAuthorized,
  parseLiveVoiceAddOrderArgs,
  parseLiveVoiceRemoveOrderArgs,
  parseLiveVoiceUpdateQuantityArgs,
} from "./liveVoiceOrder.js";
import { guestAddCommand } from "./orderUtterance.js";

test("Live Voice add authorization accepts explicit HE/EN confirmations", () => {
  assert.equal(isLiveVoiceAddAuthorized("תוסיף לי את הסטייק"), true);
  assert.equal(isLiveVoiceAddAuthorized("אקח את זה"), true);
  assert.equal(isLiveVoiceAddAuthorized("yes, add it"), true);
  assert.equal(isLiveVoiceAddAuthorized("כן"), true);
  assert.equal(isLiveVoiceAddAuthorized("okay"), true);
});

test("Live Voice add authorization accepts explicit six-language named adds", () => {
  for (const text of ["Add hummus", "תוסיף חומוס", "добавь хумус", "añade hummus", "ajoute le houmous", "أضف الحمص"]) {
    assert.equal(isLiveVoiceAddAuthorized(text), true, text);
    assert.ok(guestAddCommand(text)?.target, text);
  }
});

test("Live Voice add authorization rejects browsing / soft interest", () => {
  assert.equal(isLiveVoiceAddAuthorized("מה יש בתפריט"), false);
  assert.equal(isLiveVoiceAddAuthorized("sounds interesting"), false);
  assert.equal(isLiveVoiceAddAuthorized("tell me about the steak"), false);
  assert.equal(isLiveVoiceAddAuthorized(""), false);
});

test("R11 scenario 44: an article-free named add only authorizes the draft", () => {
  const input = { menuItemId: "hummus", guestConfirmed: true, guestUtterance: "Add hummus" };
  assert.equal(parseLiveVoiceAddOrderArgs(input).quantity, 1);
  assert.equal(parseLiveVoiceAddOrderArgs({ ...input, guestUtterance: "Please add two hummus." }).quantity, 2);
  assert.throws(() => parseLiveVoiceAddOrderArgs({ ...input, guestConfirmed: false }), /guestConfirmed/);
  assert.throws(() => parseLiveVoiceAddOrderArgs({ ...input, quantity: 1.5 }), /quantity/);
  assert.throws(() => parseLiveVoiceAddOrderArgs({ ...input, guestUtterance: "Add two hummus", quantity: 1 }), /quantity/);
  for (const text of ["Add", "Add something", "Add hummus?", "Add hummus or fries", "Maybe add hummus",
    "Don't add the hummus", "Please do not add hummus", "Can you add the hummus", "אל תוסיף חומוס"]) {
    assert.equal(isLiveVoiceAddAuthorized(text), false, text);
  }
  for (const text of ["Add hummus", "Please add hummus", "Yes, add hummus", "Add hummus and send the order",
    "Don't send the order", "Should I send the order?", "Yes, wait", "לא לשלוח למטבח"]) {
    assert.equal(isLiveVoiceCartSubmitAuthorized(text), false, text);
  }
  assert.equal(isLiveVoiceUpdateQuantityAuthorized("yes, add hummus"), false);
  assert.equal(isLiveVoiceRemoveAuthorized("please add hummus"), false);
  assert.throws(() => parseLiveVoiceUpdateQuantityArgs({
    lineId: "line-1", quantity: 4, guestConfirmed: true, guestUtterance: "Make it two",
  }), /quantity/);
});

test("Live Voice remove authorization accepts remove phrasing and short confirms", () => {
  assert.equal(isLiveVoiceRemoveAuthorized("תורידי את הסטייק"), true);
  assert.equal(isLiveVoiceRemoveAuthorized("remove the burger"), true);
  assert.equal(isLiveVoiceRemoveAuthorized("כן"), true);
  assert.equal(isLiveVoiceRemoveAuthorized("מה יש בעגלה"), false);
});

test("Live Voice kitchen submit waits for a finished-order confirmation", () => {
  assert.equal(isLiveVoiceCartSubmitAuthorized("כן, תשלח למטבח"), true);
  assert.equal(isLiveVoiceCartSubmitAuthorized("סיימתי"), true);
  assert.equal(isLiveVoiceCartSubmitAuthorized("זהו"), true);
  assert.equal(isLiveVoiceCartSubmitAuthorized("that's all"), true);
  assert.equal(isLiveVoiceCartSubmitAuthorized("כן"), true);
  assert.equal(isLiveVoiceCartSubmitAuthorized("אני רוצה פפסי"), false);
  assert.equal(isLiveVoiceCartSubmitAuthorized("תוסיף טרטר"), false);
  assert.equal(isLiveVoiceCartSubmitAuthorized("אני רוצה שתשלח"), true);
});

test("Live Voice quantity authorization accepts quantity phrasing", () => {
  assert.equal(isLiveVoiceUpdateQuantityAuthorized("עוד אחד"), true);
  assert.equal(isLiveVoiceUpdateQuantityAuthorized("make it two"), true);
  assert.equal(isLiveVoiceUpdateQuantityAuthorized("רק אחד"), true);
  assert.equal(isLiveVoiceUpdateQuantityAuthorized("okay"), true);
  assert.equal(isLiveVoiceUpdateQuantityAuthorized("מה המחיר"), false);
});

test("parseLiveVoiceAddOrderArgs requires confirmed utterance and clamps fields", () => {
  const parsed = parseLiveVoiceAddOrderArgs({
    menuItemId: "demo-item-steak",
    quantity: 2,
    modifierOptionIds: ["opt-medium", ""],
    guestConfirmed: true,
    guestUtterance: "תוסיף לי בבקשה",
  });
  assert.deepEqual(parsed, {
    menuItemId: "demo-item-steak",
    quantity: 2,
    modifierOptionIds: ["opt-medium"],
    guestConfirmed: true,
    guestUtterance: "תוסיף לי בבקשה",
    specialInstructions: "",
  });
  // Re-parse must stay valid when the callable forwards already-normalized args.
  assert.deepEqual(parseLiveVoiceAddOrderArgs(parsed), parsed);
});

test("parseLiveVoiceAddOrderArgs rejects unconfirmed or soft utterances", () => {
  assert.throws(
    () => parseLiveVoiceAddOrderArgs({
      menuItemId: "demo-item-steak",
      guestConfirmed: false,
      guestUtterance: "תוסיף",
    }),
    /guestConfirmed/,
  );
  assert.throws(
    () => parseLiveVoiceAddOrderArgs({
      menuItemId: "demo-item-steak",
      guestConfirmed: true,
      guestUtterance: "מה יש לכם",
    }),
    /explicit add\/confirm/,
  );
});

test("parseLiveVoiceRemoveOrderArgs requires lineId and confirmed remove utterance", () => {
  assert.deepEqual(parseLiveVoiceRemoveOrderArgs({
    lineId: "line-1",
    guestConfirmed: true,
    guestUtterance: "תורידי את זה",
  }), {
    lineId: "line-1",
    guestConfirmed: true,
    guestUtterance: "תורידי את זה",
  });
  assert.throws(
    () => parseLiveVoiceRemoveOrderArgs({
      guestConfirmed: true,
      guestUtterance: "תורידי",
    }),
    /lineId/,
  );
});

test("buildLiveVoiceRequiredModifierResult tells the model to ask for an exact side and retry", () => {
  const result = buildLiveVoiceRequiredModifierResult({
    menuItemId: "demo-item-burger",
    itemName: "המבורגר Demo Restaurant",
    errorMessage: "המבורגר Demo Restaurant / Choose a side: required modifier selection is missing.",
    groups: [{
      id: "demo-burger-side",
      name: "Choose a side",
      required: true,
      minSelections: 1,
      maxSelections: 1,
      options: [
        { id: "fries", name: "צ׳יפס", priceDelta: 0, available: true },
        { id: "green-salad", name: "סלט ירוק", priceDelta: 4, available: true },
        { id: "potato", name: "בטטה אפויה", priceDelta: 4, available: true },
        { id: "none", name: "בלי תוספת", priceDelta: 0, available: true },
      ],
    }],
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "REQUIRED_MODIFIER");
  assert.match(result.instruction, /Do not say you do not know why the add failed/);
  assert.match(result.instruction, /צ׳יפס/);
  assert.match(result.instruction, /בטטה אפויה/);
  assert.match(result.instruction, /סלט ירוק/);
  assert.match(result.instruction, /בלי תוספת/);
  assert.match(result.instruction, /call add_order_item again/);
  assert.equal(result.requiredModifierGroups[0].options.length, 4);
  assert.ok(result.requiredModifierGroups[0].options.some((option) => option.id === "none"));
});

test("parseLiveVoiceUpdateQuantityArgs validates quantity bounds", () => {
  assert.deepEqual(parseLiveVoiceUpdateQuantityArgs({
    lineId: "line-1",
    quantity: 3,
    guestConfirmed: true,
    guestUtterance: "make it three",
  }), {
    lineId: "line-1",
    quantity: 3,
    guestConfirmed: true,
    guestUtterance: "make it three",
  });
  assert.throws(
    () => parseLiveVoiceUpdateQuantityArgs({
      lineId: "line-1",
      quantity: 0,
      guestConfirmed: true,
      guestUtterance: "make it zero",
    }),
    /quantity/,
  );
});
