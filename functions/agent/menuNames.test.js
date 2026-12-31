import assert from "node:assert/strict";
import test from "node:test";
import { formatOrderDraftListing } from "./orderReview.js";
import { canonicalMenuListingReply } from "./safety.js";
import { languageFromGuestText, menuDisplayName, sanitizeLocalizedNames } from "./menuNames.js";

test("guest dish names fall back to the Hebrew kitchen name", () => {
  assert.equal(menuDisplayName("מרגריטה", { en: "Margherita", he: "לא זה" }, "he"), "מרגריטה");
  assert.equal(menuDisplayName("מרגריטה", { en: "Margherita" }, "en-US"), "Margherita");
  assert.equal(menuDisplayName("מרגריטה", { en: "  " }, "en"), "מרגריטה");
  assert.deepEqual(sanitizeLocalizedNames({ en: "Margherita", he: "עברית", nope: "x", ru: "" }), { en: "Margherita" });
});

test("a menu listing uses the selected guest language and leaves the kitchen name untouched", () => {
  const evidence = [{
    evidenceId: "menu:pizza",
    trust: "CANONICAL",
    label: "מרגריטה",
    facts: {
      name: "מרגריטה",
      localizedNames: { en: "Margherita" },
      prices: [62],
      currency: "ILS",
      dietaryTags: ["vegetarian"],
      categoryName: "פיצות",
      courseType: "pizza",
      ingredients: [],
    },
  }];
  const english = canonicalMenuListingReply({
    session: { currentGuestLanguage: "en", language: "he" },
    restaurant: { defaultLanguage: "he", currency: "ILS" },
  }, evidence, "מנות צמחוניות");
  assert.match(english, /Margherita/);
  assert.equal(english.includes("מרגריטה"), false);
  const hebrew = canonicalMenuListingReply({
    session: { currentGuestLanguage: "he" },
    restaurant: { defaultLanguage: "he", currency: "ILS" },
  }, evidence, "מנות צמחוניות");
  assert.match(hebrew, /מרגריטה/);
});

test("an English question lists in English even when the session language is Hebrew", () => {
  const evidence = [{
    evidenceId: "menu:ribs",
    trust: "CANONICAL",
    label: "פפרדלה שורט ריבס",
    facts: {
      name: "פפרדלה שורט ריבס",
      localizedNames: { en: "Pappardelle short ribs" },
      prices: [99],
      currency: "ILS",
      dietaryTags: ["meat"],
      categoryName: "פסטות",
      ingredients: ["שורט ריב"],
    },
  }];
  const reply = canonicalMenuListingReply({
    session: { currentGuestLanguage: "he", language: "he", languageMode: "AUTO" },
    restaurant: { defaultLanguage: "he", currency: "ILS" },
    turn: { anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content: "What Meat you have?" }],
  }, evidence, "What Meat you have?");
  assert.match(reply, /Here are the matching items from the verified menu/);
  assert.match(reply, /Pappardelle short ribs/);
  assert.match(reply, /₪99/);
  assert.equal(reply.includes("אלה המנות"), false);
  assert.equal(reply.includes("פפרדלה"), false);
  assert.equal(languageFromGuestText("What Meat you have?"), "en");
  assert.equal(languageFromGuestText("היי"), "he");
});

test("IMP-11 follows the sentence around a foreign dish name and switches full sentences", () => {
  for (const [text, preferred, expected] of [
    ["I want חומוס", "en", "en"], ["Je voudrais חומוס", "en", "fr"],
    ["Quiero una ensalada", "fr", "es"], ["I would like a salad", "es", "en"],
    ["אני רוצה hummus", "en", "he"], ["Я хочу חומוס", "en", "ru"],
    ["أريد طلب hummus", "en", "ar"], ["Hummus", "fr", "fr"],
  ]) assert.equal(languageFromGuestText(text, preferred), expected, text);
  const reply = canonicalMenuListingReply({
    session: { language: "en", currentGuestLanguage: "en" },
    turn: { anchorMessageId: "m1" },
    recentMessages: [{ id: "m1", role: "GUEST", content: "I want חומוס" }],
  }, [{ evidenceId: "menu:hummus", trust: "CANONICAL", label: "חומוס",
    facts: { name: "חומוס", localizedNames: { en: "Hummus" }, prices: [32], currency: "ILS" } }], "I want חומוס");
  assert.match(reply, /Here are the matching items.*Hummus/s);
});

test("Spanish, French and Arabic listings do not fall back to the English intro", () => {
  const evidence = [{
    evidenceId: "menu:hummus",
    trust: "CANONICAL",
    label: "חומוס",
    facts: {
      name: "חומוס",
      localizedNames: { en: "Hummus", es: "Hummus", fr: "Houmous", ar: "حمص" },
      prices: [32],
      currency: "ILS",
      dietaryTags: ["vegetarian"],
      categoryName: "Starters",
      ingredients: [],
    },
  }];
  const cases = [
    ["es", "Estos son los platos que encontré en el menú verificado"],
    ["fr", "Voici les plats trouvés dans le menu vérifié"],
    ["ar", "هذه الأطباق التي وجدتها في القائمة المؤكدة"],
  ];
  for (const [language, intro] of cases) {
    const reply = canonicalMenuListingReply({
      session: { currentGuestLanguage: language, language },
      restaurant: { defaultLanguage: "he", currency: "ILS" },
    }, evidence, "vegetarian");
    assert.match(reply, new RegExp(intro.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.equal(reply.includes("Here are the matching items from the verified menu"), false);
  }
});

test("order read-back can show the guest name while the stored line stays Hebrew", () => {
  const reply = formatOrderDraftListing("en", {
    currency: "ILS",
    subtotal: 62,
    items: [{ name: "מרגריטה", guestName: "Margherita", quantity: 1, lineTotal: 62, modifiers: [] }],
  }, { askKitchenConfirm: false });
  assert.match(reply, /Margherita/);
  assert.equal(reply.includes("מרגריטה"), false);
});
