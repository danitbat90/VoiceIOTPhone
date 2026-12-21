import test from "node:test";
import assert from "node:assert/strict";
import {
  buildResolvedDirectAddResult,
  buildSocialAcknowledgementResult,
  catalogItemsMentionedInText,
  deriveConversationFocus,
  detectConversationReferenceIntent,
  canonicalNamedTargetMatches,
  exactNamedTargetMatches,
  isBareGreeting,
  isSocialAcknowledgement,
  isSocialCheckIn,
  mapConversationFocus,
  prefetchConversationReference,
} from "./conversationReference.js";

function menuItem(id, name, extra = {}) {
  return {
    id,
    name,
    aliases: [],
    description: "",
    categoryName: "Main",
    menuName: "Dinner",
    ingredients: [],
    dietaryTags: [],
    flavorTags: [],
    recommendationTags: [],
    available: true,
    ...extra,
  };
}

function contextWithFocus(focus, guestText = "אני רוצה להוסיף להזמנה", messages = null) {
  return {
    turn: { anchorMessageId: "guest_2" },
    session: { conversationFocus: focus },
    recentMessages: messages ?? [
      { id: "guest_1", role: "GUEST", content: "מה זה סטייק פילה מדומה?" },
      { id: "assistant_1", role: "ASSISTANT", content: "סטייק פילה מדומה הוא נתח בקר רך." },
      { id: "guest_2", role: "GUEST", content: guestText },
    ],
  };
}

function fakeRuntime(catalog) {
  const calls = [];
  return {
    calls,
    getCatalog: async () => catalog,
    execute: async (name, args) => {
      calls.push({ name, args });
      assert.equal(name, "get_menu_item");
      const item = catalog.find((candidate) => candidate.id === args.menuItemId);
      if (!item) return { found: false, trust: "CANONICAL", menuItemId: args.menuItemId };
      return {
        found: true,
        trust: "CANONICAL",
        item: {
          menuItemId: item.id,
          name: item.name,
          description: item.description ?? "",
          price: item.price,
          currency: item.currency ?? "ILS",
          available: item.available !== false,
          modifierGroups: item.modifierGroups ?? [],
        },
        evidenceId: `menu-detail:${item.id}`,
      };
    },
  };
}

test("detectConversationReferenceIntent recognizes direct Hebrew and English add references", () => {
  assert.equal(detectConversationReferenceIntent("כן"), null);
  assert.deepEqual(detectConversationReferenceIntent("אני רוצה להוסיף להזמנה"), { directAdd: true });
  assert.deepEqual(detectConversationReferenceIntent("תוסיף לי את זה"), { directAdd: true });
  assert.deepEqual(detectConversationReferenceIntent("add it"), { directAdd: true });
  assert.deepEqual(detectConversationReferenceIntent("אני רוצה את זה"), { directAdd: false });
  assert.deepEqual(detectConversationReferenceIntent("אוקיי תוסיף את הסלמון להזמנה"), { directAdd: true, namedTarget: "הסלמון" });
  assert.deepEqual(detectConversationReferenceIntent("I'll have the salmon"), { directAdd: true, namedTarget: "salmon" });
  assert.deepEqual(detectConversationReferenceIntent("אני רוצה סלמון"), { directAdd: true, namedTarget: "סלמון" });
  assert.deepEqual(detectConversationReferenceIntent("I want the salmon"), { directAdd: true, namedTarget: "salmon" });
  assert.deepEqual(detectConversationReferenceIntent("הסלמון"), { directAdd: false, namedTarget: "הסלמון" });
});

test("deriveConversationFocus stores one canonical cited dish as the primary focus", () => {
  const focus = deriveConversationFocus({
    _grounding: [{ sourceId: "menuItems/mock-steak", label: "סטייק פילה מדומה" }],
    actions: [{ type: "NOOP" }],
  }, "assistant_1");
  assert.deepEqual(focus, {
    primaryMenuItemId: "mock-steak",
    primaryMenuItemName: "סטייק פילה מדומה",
    candidates: [{ menuItemId: "mock-steak", name: "סטייק פילה מדומה" }],
    sourceAssistantMessageId: "assistant_1",
  });
});

test("deriveConversationFocus keeps multiple cited dishes as ambiguous candidates", () => {
  const focus = deriveConversationFocus({
    _grounding: [
      { sourceId: "menuItems/salmon", label: "סלמון" },
      { sourceId: "menuItems/tuna", label: "טונה" },
    ],
    actions: [{ type: "NOOP" }],
  }, "assistant_1");
  assert.equal(focus.primaryMenuItemId, null);
  assert.deepEqual(focus.candidates.map((candidate) => candidate.menuItemId), ["salmon", "tuna"]);
});

test("single fresh dish focus resolves 'I want to add to the order' without another menu search", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "mock-steak",
    primaryMenuItemName: "סטייק פילה מדומה",
    candidates: [{ menuItemId: "mock-steak", name: "סטייק פילה מדומה" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("mock-steak", "סטייק פילה מדומה")]);
  const result = await prefetchConversationReference(contextWithFocus(focus), runtime);

  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.directAdd, true);
  assert.equal(result.menuItemId, "mock-steak");
  assert.equal(result.menuDetail.evidenceId, "menu-detail:mock-steak");
  assert.deepEqual(runtime.calls, [{ name: "get_menu_item", args: { menuItemId: "mock-steak" } }]);
});

test("ambiguous focus asks the provider to clarify instead of guessing", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: null,
    primaryMenuItemName: null,
    candidates: [
      { menuItemId: "salmon", name: "סלמון" },
      { menuItemId: "tuna", name: "טונה" },
    ],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("salmon", "סלמון"), menuItem("tuna", "טונה")]);
  const result = await prefetchConversationReference(contextWithFocus(focus, "תוסיף את זה"), runtime);

  assert.equal(result.kind, "CONVERSATION_REFERENCE_AMBIGUOUS");
  assert.deepEqual(result.candidates.map((candidate) => candidate.name), ["סלמון", "טונה"]);
});

test("stale focus is ignored when another public message intervened", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "salmon",
    primaryMenuItemName: "סלמון",
    candidates: [{ menuItemId: "salmon", name: "סלמון" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("salmon", "סלמון")]);
  const messages = [
    { id: "assistant_1", role: "ASSISTANT", content: "הסלמון..." },
    { id: "staff_1", role: "STAFF", content: "בתיאבון" },
    { id: "guest_2", role: "GUEST", content: "תוסיף" },
  ];
  const result = await prefetchConversationReference(contextWithFocus(focus, "תוסיף", messages), runtime);
  assert.equal(result, null);
  assert.equal(runtime.calls.length, 0);
});

test("named Hebrew salmon add resolves the immediately preceding Herb salmon with exact detail", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "salmon",
    primaryMenuItemName: "Herb salmon",
    candidates: [{ menuItemId: "salmon", name: "Herb salmon" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("salmon", "Herb salmon", {
    aliases: ["salmon"],
    modifierGroups: [{ id: "side", required: true, minSelections: 1, options: [{ id: "veg", name: "Vegetables" }] }],
  })]);
  const result = await prefetchConversationReference(contextWithFocus(
    focus,
    "אוקיי תוסיף את הסלמון להזמנה",
    [
      { id: "guest_1", role: "GUEST", content: "האם יש בו אגוזים?" },
      { id: "assistant_1", role: "ASSISTANT", content: "Herb salmon — אלרגנים רשומים: fish" },
      { id: "guest_2", role: "GUEST", content: "אוקיי תוסיף את הסלמון להזמנה" },
    ],
  ), runtime);

  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.directAdd, true);
  assert.equal(result.namedTarget, "הסלמון");
  assert.equal(result.menuItemId, "salmon");
  assert.equal(result.menuDetail.evidenceId, "menu-detail:salmon");
  assert.equal(result.menuDetail.item.modifierGroups[0].required, true);
  assert.deepEqual(runtime.calls, [{ name: "get_menu_item", args: { menuItemId: "salmon" } }]);
});

test("named dish can intentionally switch away from the previous focus", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "salmon",
    primaryMenuItemName: "Herb salmon",
    candidates: [{ menuItemId: "salmon", name: "Herb salmon" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([
    menuItem("salmon", "Herb salmon", { aliases: ["salmon"] }),
    menuItem("burger", "Classic burger", { aliases: ["burger", "המבורגר"] }),
  ]);
  const result = await prefetchConversationReference(contextWithFocus(focus, "תוסיף המבורגר"), runtime);
  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.menuItemId, "burger");
  assert.deepEqual(runtime.calls, [{ name: "get_menu_item", args: { menuItemId: "burger" } }]);
});

test("two matching salmon dishes remain ambiguous when the previous focus was also ambiguous", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: null,
    primaryMenuItemName: null,
    candidates: [
      { menuItemId: "herb-salmon", name: "Herb salmon" },
      { menuItemId: "grilled-salmon", name: "Grilled salmon" },
    ],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([
    menuItem("herb-salmon", "Herb salmon", { aliases: ["salmon"] }),
    menuItem("grilled-salmon", "Grilled salmon", { aliases: ["salmon"] }),
  ]);
  const result = await prefetchConversationReference(contextWithFocus(focus, "תוסיף את הסלמון"), runtime);
  assert.equal(result.kind, "CONVERSATION_REFERENCE_AMBIGUOUS");
  assert.deepEqual(result.candidates.map((candidate) => candidate.name), ["Herb salmon", "Grilled salmon"]);
});

test("named unavailable dish is resolved canonically so the provider can refuse it without guessing", async () => {
  const runtime = fakeRuntime([menuItem("salmon", "Herb salmon", { aliases: ["salmon"], available: false })]);
  const result = await prefetchConversationReference(contextWithFocus(null, "add the salmon", [
    { id: "assistant_1", role: "ASSISTANT", content: "What would you like?" },
    { id: "guest_2", role: "GUEST", content: "add the salmon" },
  ]), runtime);
  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.menuItemId, "salmon");
  assert.equal(result.menuDetail.item.available, false);
});

test("I want + named dish resolves like an explicit add", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "salmon",
    primaryMenuItemName: "Herb salmon",
    candidates: [{ menuItemId: "salmon", name: "Herb salmon" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("salmon", "Herb salmon", { aliases: ["salmon"] })]);
  const result = await prefetchConversationReference(contextWithFocus(focus, "אני רוצה סלמון"), runtime);
  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.directAdd, true);
  assert.equal(result.namedTarget, "סלמון");
  assert.equal(result.menuItemId, "salmon");
});

test("bare dish name selects the fresh focus without treating it as a direct add", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "salmon",
    primaryMenuItemName: "Herb salmon",
    candidates: [{ menuItemId: "salmon", name: "Herb salmon" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("salmon", "Herb salmon", { aliases: ["salmon"] })]);
  const result = await prefetchConversationReference(contextWithFocus(focus, "הסלמון"), runtime);
  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.directAdd, false);
  assert.equal(result.namedTarget, "הסלמון");
  assert.equal(result.menuItemId, "salmon");
});

test("yes after add-confirmation resolves the focused dish as a direct add", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "pasta-rosa",
    primaryMenuItemName: "פסטה רוזה",
    candidates: [{ menuItemId: "pasta-rosa", name: "פסטה רוזה" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("pasta-rosa", "פסטה רוזה", { aliases: ["pasta", "פסטה"] })]);
  const messages = [
    { id: "assistant_1", role: "ASSISTANT", content: "אפשר להמליץ על פסטה רוזה ב-67 ₪." },
    { id: "guest_1", role: "GUEST", content: "רוצה את הספטה" },
    { id: "assistant_2", role: "ASSISTANT", content: "התכוונת לפסטה רוזה? רוצים שאוסיף אותה להזמנה?" },
    { id: "guest_2", role: "GUEST", content: "כן" },
  ];
  const result = await prefetchConversationReference(contextWithFocus(focus, "כן", messages), runtime);
  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.directAdd, true);
  assert.equal(result.menuItemId, "pasta-rosa");
});

test("required modifiers block server-completed direct add", () => {
  const result = buildResolvedDirectAddResult(
    {
      turn: { anchorMessageId: "guest_2" },
      session: { language: "he", currentGuestLanguage: "he" },
    },
    {
      kind: "CONVERSATION_REFERENCE_RESOLVED",
      directAdd: true,
      menuItemId: "steak",
      menuItemName: "סטייק סינטה",
      menuDetail: {
        evidenceId: "menu-detail:steak",
        item: {
          menuItemId: "steak",
          name: "סטייק סינטה",
          available: true,
          modifierGroups: [{ id: "doneness", required: true, minSelections: 1, options: [{ id: "medium", name: "מדיום" }] }],
        },
      },
    },
  );
  assert.equal(result, null);
});

test("yes after kitchen-submit ask is not a dish-add reference", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "steak",
    primaryMenuItemName: "סטייק סינטה",
    candidates: [{ menuItemId: "steak", name: "סטייק סינטה" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("steak", "סטייק סינטה")]);
  const messages = [
    { id: "assistant_1", role: "ASSISTANT", content: "האם להגיש כעת את ההזמנה לאישור?" },
    { id: "guest_2", role: "GUEST", content: "כן" },
  ];
  const result = await prefetchConversationReference(contextWithFocus(focus, "כן", messages), runtime);
  assert.equal(result, null);
  assert.equal(runtime.calls.length, 0);
});

test("resolved yes/add-it completes ADD_ITEM without another model decision", () => {
  const result = buildResolvedDirectAddResult(
    {
      turn: { anchorMessageId: "guest_2" },
      session: { language: "he", currentGuestLanguage: "he" },
    },
    {
      kind: "CONVERSATION_REFERENCE_RESOLVED",
      directAdd: true,
      menuItemId: "pasta-rosa",
      menuItemName: "פסטה רוזה",
      menuDetail: {
        evidenceId: "menu-detail:pasta-rosa",
        item: { menuItemId: "pasta-rosa", name: "פסטה רוזה", available: true, modifierGroups: [] },
      },
    },
  );
  assert.equal(result.intent, "ADD_ITEM");
  assert.equal(result.actions[0].menuItemId, "pasta-rosa");
  assert.equal(result.actions[0].authorizationMessageId, "guest_2");
  assert.match(result.reply, /פסטה רוזה/);
});

test("bare yes without an add-confirmation does not invent a dish reference", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "pasta-rosa",
    primaryMenuItemName: "פסטה רוזה",
    candidates: [{ menuItemId: "pasta-rosa", name: "פסטה רוזה" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("pasta-rosa", "פסטה רוזה")]);
  const result = await prefetchConversationReference(contextWithFocus(focus, "כן"), runtime);
  assert.equal(result, null);
});

test("short guest filler does not stale the immediately preceding dish focus", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "salmon",
    primaryMenuItemName: "Herb salmon",
    candidates: [{ menuItemId: "salmon", name: "Herb salmon" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("salmon", "Herb salmon", { aliases: ["salmon"] })]);
  const messages = [
    { id: "assistant_1", role: "ASSISTANT", content: "Herb salmon — דג עדין." },
    { id: "guest_wait", role: "GUEST", content: "רגע" },
    { id: "guest_2", role: "GUEST", content: "תוסיף את זה" },
  ];
  const result = await prefetchConversationReference(contextWithFocus(focus, "תוסיף את זה", messages), runtime);
  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.menuItemId, "salmon");
});

test("thanks is a social acknowledgement and never a dish or add command", async () => {
  for (const text of ["תודה", "תודה!", "תודה רבה", "thanks", "thank you", "thanks a lot", "спасибо"]) {
    assert.equal(isSocialAcknowledgement(text), true, text);
    assert.equal(detectConversationReferenceIntent(text), null, text);
  }
  assert.equal(isSocialAcknowledgement("תודה תוסיף פסטה"), false);
  assert.equal(isSocialAcknowledgement("thank you, add the pasta"), false);
  assert.equal(isSocialAcknowledgement("תודה רבה תוסיף"), false);
  assert.deepEqual(detectConversationReferenceIntent("תודה רבה תוסיף"), { directAdd: true });

  const focus = mapConversationFocus({
    primaryMenuItemId: "pasta-rosa",
    primaryMenuItemName: "פסטה רוזה",
    candidates: [{ menuItemId: "pasta-rosa", name: "פסטה רוזה" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("pasta-rosa", "פסטה רוזה")]);
  const prefetch = await prefetchConversationReference(contextWithFocus(focus, "תודה!"), runtime);
  assert.equal(prefetch, null);
  assert.equal(runtime.calls.length, 0);

  const result = buildSocialAcknowledgementResult(contextWithFocus(focus, "תודה!"));
  assert.equal(result.intent, "GREETING");
  assert.deepEqual(result.actions, [{ type: "NOOP" }]);
  assert.match(result.reply, /בשמחה/);
});

test("bare greetings short-circuit without becoming an add or menu search", async () => {
  for (const text of ["היי", "היי!", "היי?", "שלום", "hi", "Hi.", "hello", "hey there", "привет"]) {
    assert.equal(isBareGreeting(text), true, text);
    assert.equal(isSocialAcknowledgement(text), false, text);
    assert.equal(detectConversationReferenceIntent(text), null, text);
  }
  for (const text of ["היי אני רוצה המלצה", "hi add salmon", "שלום תוסיף סלמון", "אתם"]) {
    assert.equal(isBareGreeting(text), false, text);
  }

  const runtime = fakeRuntime([menuItem("salmon", "Herb salmon", { aliases: ["salmon"] })]);
  const prefetch = await prefetchConversationReference(contextWithFocus(null, "היי"), runtime);
  assert.equal(prefetch, null);
  assert.equal(runtime.calls.length, 0);

  const hebrew = buildSocialAcknowledgementResult(contextWithFocus(null, "היי"));
  assert.equal(hebrew.intent, "GREETING");
  assert.deepEqual(hebrew.actions, [{ type: "NOOP" }]);
  assert.match(hebrew.reply, /ברוכים הבאים/);

  const english = buildSocialAcknowledgementResult(contextWithFocus(null, "hi"));
  assert.match(english.reply, /welcome/i);
});

test("social check-ins short-circuit with a local how-can-I-help reply", async () => {
  for (const text of ["מה נשמע", "מה נשמע ?", "מה נשמע?", "מה שלומך", "how are you", "how's it going?", "what's up", "как дела"]) {
    assert.equal(isSocialCheckIn(text), true, text);
    assert.equal(isBareGreeting(text), false, text);
    assert.equal(detectConversationReferenceIntent(text), null, text);
  }
  for (const text of ["מה נשמע על הסלמון", "how are you with the salmon", "מה נשמע בתפריט"]) {
    assert.equal(isSocialCheckIn(text), false, text);
  }

  const runtime = fakeRuntime([menuItem("salmon", "Herb salmon", { aliases: ["salmon"] })]);
  const prefetch = await prefetchConversationReference(contextWithFocus(null, "מה נשמע ?"), runtime);
  assert.equal(prefetch, null);
  assert.equal(runtime.calls.length, 0);

  const hebrew = buildSocialAcknowledgementResult(contextWithFocus(null, "מה נשמע ?"));
  assert.equal(hebrew.intent, "GREETING");
  assert.deepEqual(hebrew.actions, [{ type: "NOOP" }]);
  assert.match(hebrew.reply, /הכל טוב/);
  assert.match(hebrew.reply, /לעזור/);

  const english = buildSocialAcknowledgementResult(contextWithFocus(null, "how are you"));
  assert.match(english.reply, /All good/i);
  assert.match(english.reply, /help you today/i);
});

test("thanks-plus-add after a KB signature reply resolves the named menu dish without stored focus", async () => {
  const runtime = fakeRuntime([
    menuItem("hummus-house", "חומוס הבית"),
    menuItem("salmon", "סלמון עשבי תיבול", { aliases: ["סלמון", "salmon"] }),
  ]);
  const messages = [
    { id: "guest_1", role: "GUEST", content: "המלצה למנת הדגל" },
    {
      id: "assistant_1",
      role: "ASSISTANT",
      content: "מנת הדגל שלנו היא חומוס הבית — פתיח וותיק. רוצים לשמוע גם על מנה עיקרית פופולרית?",
    },
    { id: "guest_2", role: "GUEST", content: "תודה רבה תוסיף" },
  ];
  const result = await prefetchConversationReference(
    contextWithFocus(null, "תודה רבה תוסיף", messages),
    runtime,
  );
  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.directAdd, true);
  assert.equal(result.menuItemId, "hummus-house");
  assert.equal(result.sourceAssistantMessageId, "assistant_1");
});

test("deictic add after assistant names two dishes stays ambiguous", async () => {
  const runtime = fakeRuntime([
    menuItem("hummus-house", "חומוס הבית"),
    menuItem("salmon", "סלמון עשבי תיבול", { aliases: ["סלמון"] }),
  ]);
  const messages = [
    { id: "guest_1", role: "GUEST", content: "מה הכי טוב?" },
    {
      id: "assistant_1",
      role: "ASSISTANT",
      content: "אם שואלים מה הכי טוב — חומוס הבית. למנה עיקרית הרבה אורחים אוהבים את סלמון עשבי תיבול.",
    },
    { id: "guest_2", role: "GUEST", content: "תוסיף" },
  ];
  const result = await prefetchConversationReference(
    contextWithFocus(null, "תוסיף", messages),
    runtime,
  );
  assert.equal(result.kind, "CONVERSATION_REFERENCE_AMBIGUOUS");
  assert.equal(result.candidates.length, 2);
});

test("unknown named dish does not resolve to stale focus or a different menu item", async () => {
  const focus = mapConversationFocus({
    primaryMenuItemId: "salmon",
    primaryMenuItemName: "Herb salmon",
    candidates: [{ menuItemId: "salmon", name: "Herb salmon" }],
    sourceAssistantMessageId: "assistant_1",
  });
  const runtime = fakeRuntime([menuItem("salmon", "Herb salmon", { aliases: ["salmon"] })]);
  const result = await prefetchConversationReference(contextWithFocus(focus, "תוסיף את הפיצה"), runtime);
  assert.equal(result, null);
  assert.equal(runtime.calls.length, 0);
});

test("tell me about a named dish resolves the canonical item, including a Hebrew alias", async () => {
  const description = "נתחי דג, בצל סגול וירוק, צנונית וקרם פרש";
  assert.deepEqual(detectConversationReferenceIntent("כן ספר לי על הטרטר"), {
    directAdd: false,
    namedTarget: "טרטר",
    detail: true,
  });
  assert.deepEqual(detectConversationReferenceIntent("tell me about the tartare"), {
    directAdd: false,
    namedTarget: "tartare",
    detail: true,
  });
  assert.notEqual(detectConversationReferenceIntent("ספר לי על המסעדה")?.detail, true);
  assert.notEqual(detectConversationReferenceIntent("ספר על המסעדה")?.detail, true);

  const runtime = fakeRuntime([
    menuItem("demo-item-fish-tartare", "טרטר דג ים", {
      aliases: ["fish tartare", "tartare", "טרטר", "טרטר דג"],
      description,
      price: 78,
    }),
    menuItem("demo-item-salmon", "פילה סלמון רוסטיקו", { aliases: ["סלמון"], price: 129 }),
  ]);
  const result = await prefetchConversationReference(contextWithFocus(null, "כן ספר לי על הטרטר"), runtime);
  assert.equal(result.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(result.detail, true);
  assert.equal(result.directAdd, false);
  assert.equal(result.menuItemId, "demo-item-fish-tartare");
  assert.equal(result.menuDetail.item.description, description);
  assert.equal(result.menuDetail.item.price, 78);

  const missing = await prefetchConversationReference(contextWithFocus(null, "ספר לי על הפיצה"), runtime);
  assert.equal(missing, null);
});

test("Hebrew article and short yes-name follow-ups resolve fillet from the previous listing", async () => {
  assert.deepEqual(detectConversationReferenceIntent("כן פילה"), {
    directAdd: true,
    namedTarget: "פילה",
  });
  assert.deepEqual(detectConversationReferenceIntent("אני רוצה להוסיף את הפילה להזמנה"), {
    directAdd: true,
    namedTarget: "הפילה",
  });

  const runtime = fakeRuntime([
    menuItem("veal-fillet", "ניוקי פילה עגל", { dietaryTags: ["meat"], price: 98 }),
    menuItem("tuna", "פילה טונה צרוב", { dietaryTags: ["fish"], price: 110 }),
    menuItem("asado", "אסאדו ודבש הדרים", { dietaryTags: ["meat"], price: 89 }),
  ]);
  const listing = "אלה המנות שמצאתי בתפריט המאומת:\n• אסאדו ודבש הדרים — 89 ₪\n• ניוקי פילה עגל — 98 ₪";
  const messages = [
    { id: "guest_1", role: "GUEST", content: "יש לכם מנות בשר?" },
    { id: "assistant_1", role: "ASSISTANT", content: listing },
    { id: "guest_2", role: "GUEST", content: "אני רוצה להוסיף את הפילה להזמנה" },
  ];
  const add = await prefetchConversationReference(contextWithFocus(null, "אני רוצה להוסיף את הפילה להזמנה", messages), runtime);
  assert.equal(add.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(add.directAdd, true);
  assert.equal(add.menuItemId, "veal-fillet");

  const confirm = await prefetchConversationReference(contextWithFocus(null, "כן פילה", [
    { id: "guest_1", role: "GUEST", content: "יש לכם מנות בשר?" },
    { id: "assistant_1", role: "ASSISTANT", content: listing },
    { id: "guest_2", role: "GUEST", content: "כן פילה" },
  ]), runtime);
  assert.equal(confirm.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(confirm.menuItemId, "veal-fillet");
});

test("explicit Pepsi add after a Pepsi or Pepsi Max offer selects Pepsi and not the longer name", async () => {
  const pepsi = menuItem("demo-item-pepsi", "פפסי", { aliases: ["pepsi", "פפסי", "cola", "קולה"], price: 15 });
  const pepsiMax = menuItem("demo-item-pepsi-max", "פפסי מקס", { aliases: ["pepsi max", "פפסי מקס", "max"], price: 15 });
  const offer = "יש לנו פפסי ופפסי מקס. האם תרצה פפסי רגיל או פפסי מקס? אם תרצו שאוסיף את זה להזמנה, תגידו כן או כתבו תוסיף.";
  assert.deepEqual(
    catalogItemsMentionedInText(offer, [pepsi, pepsiMax]).map((item) => item.id),
    ["demo-item-pepsi", "demo-item-pepsi-max"],
  );
  assert.deepEqual(
    catalogItemsMentionedInText("פפסי מקס", [pepsi, pepsiMax]).map((item) => item.id),
    ["demo-item-pepsi-max"],
  );

  assert.deepEqual(detectConversationReferenceIntent("תוסיפי פפסי אחד להזמנה"), {
    directAdd: true,
    namedTarget: "פפסי",
  });
  assert.equal(detectConversationReferenceIntent("כן"), null);
  const can = await prefetchConversationReference(
    contextWithFocus(null, "can", [
      { id: "guest_1", role: "GUEST", content: "אני רוצה קולה" },
      { id: "assistant_1", role: "ASSISTANT", content: offer },
      { id: "guest_2", role: "GUEST", content: "can" },
    ]),
    fakeRuntime([pepsi, pepsiMax]),
  );
  assert.equal(can, null);

  const runtime = fakeRuntime([pepsi, pepsiMax]);
  const messages = [
    { id: "guest_1", role: "GUEST", content: "אני רוצה קולה" },
    { id: "assistant_1", role: "ASSISTANT", content: offer },
    { id: "guest_2", role: "GUEST", content: "תוסיפי פפסי אחד להזמנה" },
  ];
  const selected = await prefetchConversationReference(
    contextWithFocus(null, "תוסיפי פפסי אחד להזמנה", messages),
    runtime,
  );
  assert.equal(selected.kind, "CONVERSATION_REFERENCE_RESOLVED");
  assert.equal(selected.directAdd, true);
  assert.equal(selected.menuItemId, "demo-item-pepsi");
  const added = buildResolvedDirectAddResult(contextWithFocus(null, "תוסיפי פפסי אחד להזמנה", messages), selected);
  assert.equal(added.actions[0].type, "ADD_ITEM");
  assert.equal(added.actions[0].menuItemId, "demo-item-pepsi");
  assert.equal(added.actions[0].quantity, 1);

  const max = await prefetchConversationReference(
    contextWithFocus(null, "תוסיפי פפסי מקס להזמנה", [
      { id: "guest_1", role: "GUEST", content: "אני רוצה קולה" },
      { id: "assistant_1", role: "ASSISTANT", content: offer },
      { id: "guest_2", role: "GUEST", content: "תוסיפי פפסי מקס להזמנה" },
    ]),
    runtime,
  );
  assert.equal(max.menuItemId, "demo-item-pepsi-max");

  const unresolved = await prefetchConversationReference(
    contextWithFocus(null, "תוסיפי", [
      { id: "guest_1", role: "GUEST", content: "אני רוצה קולה" },
      { id: "assistant_1", role: "ASSISTANT", content: offer },
      { id: "guest_2", role: "GUEST", content: "תוסיפי" },
    ]),
    runtime,
  );
  assert.equal(unresolved.kind, "CONVERSATION_REFERENCE_AMBIGUOUS");
  assert.equal(buildResolvedDirectAddResult(contextWithFocus(null, "תוסיפי"), unresolved), null);
});

test("spoken add names canonicalize exactly, or uniquely, and stay fail-closed when ambiguous", () => {
  const catalog = [
    menuItem("pepsi", "פפסי"),
    menuItem("pepsi-max", "פפסי מקס"),
    menuItem("tartare", "טרטר דג ים"),
    menuItem("hummus", "חומוס", { localizedNames: { en: "Hummus" } }),
  ];
  assert.deepEqual(exactNamedTargetMatches("פפסי", catalog).map((item) => item.id), ["pepsi"]);
  assert.deepEqual(canonicalNamedTargetMatches("פפסי", catalog).map((item) => item.id), ["pepsi"]);
  assert.deepEqual(canonicalNamedTargetMatches("טרטר", catalog).map((item) => item.id), ["tartare"]);
  assert.deepEqual(canonicalNamedTargetMatches("hummus", catalog).map((item) => item.id), ["hummus"]);
  assert.equal(canonicalNamedTargetMatches("פפסי מקס לימון", catalog).length, 0);
  const twoTartares = [...catalog, menuItem("beef-tartare", "טרטר בקר")];
  assert.equal(canonicalNamedTargetMatches("טרטר", twoTartares).length, 2);
});
