/**
 * Offline conversation evaluation matrix.
 *
 * These cases replace expensive live Gemini turns for common guest phrasing.
 * Keep gemini-3.5-flash-lite for free-tier; use this suite to catch regressions
 * before burning API quota on the emulator.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildSocialAcknowledgementResult, isBareGreeting, isSocialCheckIn, prefetchConversationReference } from "./conversationReference.js";
import { aiIdentityAnswer, canonicalMenuListingReply } from "./safety.js";
import { geminiLockedLiveSetup } from "../providers/realtime/gemini.js";
import { guestMenuUnverifiedReply } from "./guestMenuMode.js";
import {
  completeOpenOrderPromptIfReady,
  completePrefetchedCanonicalIfReady,
  completeRecommendationPreferenceIfReady,
  resolveConversationalFallback,
} from "./evidenceRecovery.js";
import {
  completeResolvedDirectAddForGuestIfReady,
} from "./provider.js";
import {
  hasRecommendationDirection,
  isExplicitMenuOrderRequest,
  isMenuDiscoveryQuestion,
  isUndirectedOrderStart,
  isUndirectedRecommendationRequest,
} from "./menuSearch.js";

const FREE_TIER_AGENT_MODEL = "gemini-3.5-flash-lite";

function guestContext(content, language = "he") {
  return {
    restaurant: { defaultLanguage: language, name: "Demo Restaurant", currency: "ILS" },
    session: { language, currentGuestLanguage: language, conversationFocus: null },
    turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "g1" },
    recentMessages: [{ id: "g1", role: "GUEST", content }],
  };
}

test("IMP-18 identifies Gaia in text and configures the same voice identity", () => {
  assert.match(aiIdentityAnswer("Are you human?", "en").reply, /AI assistant/);
  assert.match(aiIdentityAnswer("את בן אדם?", "he").reply, /בינה מלאכותית/);
  assert.equal(aiIdentityAnswer("Can I speak to a human?", "en"), null);
  const instructions = geminiLockedLiveSetup().systemInstruction.parts[0].text;
  assert.match(instructions, /AI assistant/);
  assert.match(instructions, /verified menu facts/);
});

test("IMP-18 grounds each recommendation and omits unsupported reasons", () => {
  const question = "Can you recommend something tasty?";
  const evidence = [
    { name: "Soup", ingredients: ["lentils"] },
    { name: "Salad", ingredients: ["tomatoes"] },
    { name: "Special" },
  ].map((facts, index) => ({ trust: "CANONICAL", evidenceId: `menu:${index}`, facts }));
  const reply = canonicalMenuListingReply(guestContext(question, "en"), evidence, question);
  assert.match(reply, /Soup · Includes lentils/);
  assert.match(reply, /Salad · Includes tomatoes/);
  assert.match(reply, /^• Special$/m);
});

function classifyLocalRoute(text) {
  if (isBareGreeting(text) || isSocialCheckIn(text)) return "SOCIAL";
  if (isUndirectedOrderStart(text)) return "OPEN_ORDER";
  if (isUndirectedRecommendationRequest(text)) return "RECOMMENDATION_PREFERENCE";
  if (isMenuDiscoveryQuestion(text) && hasRecommendationDirection(text)) return "MENU_DISCOVERY";
  if (isExplicitMenuOrderRequest(text)) return "EXPLICIT_ORDER";
  return "MODEL_OR_RECOVERY";
}

const MATRIX = [
  // Social — must never call Gemini.
  { text: "היי", route: "SOCIAL" },
  { text: "היי!", route: "SOCIAL" },
  { text: "שלום", route: "SOCIAL" },
  { text: "hi", route: "SOCIAL" },
  { text: "hello", route: "SOCIAL" },
  { text: "מה נשמע?", route: "SOCIAL" },
  { text: "מה נשמע ?", route: "SOCIAL" },
  { text: "מה שלומך", route: "SOCIAL" },
  { text: "how are you?", route: "SOCIAL" },

  // Open order starts.
  { text: "נרצה להזמין אוכל", route: "OPEN_ORDER" },
  { text: "אני רוצה להזמין אוכל", route: "OPEN_ORDER" },
  { text: "רוצים להזמין", route: "OPEN_ORDER" },
  { text: "בא לי להזמין אוכל", route: "OPEN_ORDER" },
  { text: "We want to order food", route: "OPEN_ORDER" },
  { text: "I'd like to order", route: "OPEN_ORDER" },

  // Soft tasty / undirected recommend — preference ask, not Gemini invent.
  { text: "בא לי משהו טעים", route: "RECOMMENDATION_PREFERENCE" },
  { text: "אני רוצה להזמין משהו טעים", route: "RECOMMENDATION_PREFERENCE" },
  { text: "תמליץ לי על משהו", route: "RECOMMENDATION_PREFERENCE" },
  { text: "תמליץ לי על מנה", route: "RECOMMENDATION_PREFERENCE" },
  { text: "can you recommend?", route: "RECOMMENDATION_PREFERENCE" },
  { text: "Can you recommend something tasty?", route: "RECOMMENDATION_PREFERENCE" },
  { text: "I want something tasty", route: "RECOMMENDATION_PREFERENCE" },
  { text: "посоветуй что-нибудь", route: "RECOMMENDATION_PREFERENCE" },
  { text: "¿me recomiendas algo?", route: "RECOMMENDATION_PREFERENCE" },
  { text: "quiero algo rico", route: "RECOMMENDATION_PREFERENCE" },
  { text: "tu peux me recommander quelque chose ?", route: "RECOMMENDATION_PREFERENCE" },
  { text: "je veux quelque chose de bon", route: "RECOMMENDATION_PREFERENCE" },
  { text: "هل توصي بشيء؟", route: "RECOMMENDATION_PREFERENCE" },
  { text: "أريد شيئا لذيذا", route: "RECOMMENDATION_PREFERENCE" },

  // Directed preference / browse lanes — local menu completion path.
  { text: "צמחוני", route: "MENU_DISCOVERY" },
  { text: "משהו צמחוני", route: "MENU_DISCOVERY" },
  { text: "אילו מנות צמחוניות יש לכם?", route: "MENU_DISCOVERY" },
  { text: "בשרי", route: "MENU_DISCOVERY" },
  { text: "דגים", route: "MENU_DISCOVERY" },
  { text: "what fish dishes can you recommend?", route: "MENU_DISCOVERY" },
  { text: "рыба", route: "MENU_DISCOVERY" },
  { text: "посоветуй рыбу", route: "MENU_DISCOVERY" },
  { text: "Какие рыбные блюда есть?", route: "MENU_DISCOVERY" },
  { text: "חלבי", route: "MENU_DISCOVERY" },
  { text: "תפתיע אותי", route: "MENU_DISCOVERY" },
  { text: "תמליץ לי על משהו בשרי", route: "MENU_DISCOVERY" },
  { text: "שרימפס הוא לא בשרי", route: "MENU_DISCOVERY" },
  { text: "something vegetarian", route: "MENU_DISCOVERY" },
  { text: "What Meat you have?", route: "MENU_DISCOVERY" },

  // Named dish orders — not social / not undirected recommend.
  { text: "אני רוצה סלמון", route: "EXPLICIT_ORDER" },
  { text: "אני רוצה פולנטה", route: "EXPLICIT_ORDER" },
  { text: "תוסיף את הסלמון", route: "EXPLICIT_ORDER" },
  { text: "I'll have the salmon", route: "EXPLICIT_ORDER" },
  { text: "add the burger", route: "EXPLICIT_ORDER" },
  { text: "Add hummus", route: "EXPLICIT_ORDER" },
  { text: "добавь хумус", route: "EXPLICIT_ORDER" },
  { text: "añade hummus", route: "EXPLICIT_ORDER" },
  { text: "ajoute le houmous", route: "EXPLICIT_ORDER" },
  { text: "أضف الحمص", route: "EXPLICIT_ORDER" },
];

test("free-tier agent model stays gemini-3.5-flash-lite", () => {
  assert.equal(FREE_TIER_AGENT_MODEL, "gemini-3.5-flash-lite");
});

test("conversation eval matrix classifies guest phrasing offline", () => {
  for (const row of MATRIX) {
    assert.equal(classifyLocalRoute(row.text), row.route, row.text);
  }
});

test("social / open-order / soft-recommend short-circuits resolve without a model", () => {
  for (const row of MATRIX.filter((entry) => entry.route === "SOCIAL")) {
    const social = buildSocialAcknowledgementResult(guestContext(row.text));
    assert.ok(social, row.text);
    assert.equal(social.intent, "GREETING", row.text);
    assert.deepEqual(social.actions, [{ type: "NOOP" }], row.text);
  }

  for (const row of MATRIX.filter((entry) => entry.route === "OPEN_ORDER")) {
    const drafted = completeOpenOrderPromptIfReady(guestContext(row.text));
    assert.ok(drafted, row.text);
    assert.equal(drafted._safetyIntervention, "SERVER_OPEN_ORDER_PROMPT", row.text);
  }

  for (const row of MATRIX.filter((entry) => entry.route === "RECOMMENDATION_PREFERENCE")) {
    const drafted = completeRecommendationPreferenceIfReady(guestContext(row.text));
    assert.ok(drafted, row.text);
    assert.equal(drafted._safetyIntervention, "SERVER_RECOMMENDATION_PREFERENCE", row.text);
  }

  const languages = [
    ["he", "תמליץ לי על משהו", /בשמחה/],
    ["en", "can you recommend?", /Happy to help/],
    ["ru", "посоветуй что-нибудь", /С удовольствием/],
    ["es", "¿me recomiendas algo?", /Con gusto/],
    ["fr", "tu peux me recommander quelque chose ?", /Avec plaisir/],
    ["ar", "هل توصي بشيء؟", /بكل سرور/],
  ];
  for (const [language, text, pattern] of languages) {
    const drafted = completeRecommendationPreferenceIfReady(guestContext(text, language));
    assert.ok(drafted, text);
    assert.match(drafted.reply, pattern, text);
    assert.equal(drafted.reply.includes("Here are the matching items"), false, text);
  }
});

test("directed preference lanes complete from menu prefetch without Gemini", () => {
  const evidence = {
    evidenceId: "menu:veg-1",
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: "menuItems/veg-1",
    label: "פסטה ירקות",
    fieldPaths: ["name", "price", "currency", "dietaryTags"],
    facts: {
      name: "פסטה ירקות",
      prices: [59],
      currency: "ILS",
      ingredients: ["pasta", "vegetables"],
      dietaryTags: ["vegetarian"],
    },
  };
  const runtime = {
    internalEvidence(ids) {
      return ids.map((id) => (id === evidence.evidenceId ? evidence : null)).filter(Boolean);
    },
    publicEvidence(ids) {
      return this.internalEvidence(ids);
    },
  };

  for (const text of ["צמחוני", "משהו צמחוני"]) {
    const completed = completePrefetchedCanonicalIfReady(
      guestContext(text),
      {
        kind: "MENU_DISCOVERY_PREFETCHED",
        trust: "CANONICAL",
        results: [{ name: evidence.label, price: 59, currency: "ILS", evidenceId: evidence.evidenceId }],
      },
      runtime,
    );
    assert.equal(completed?._safetyIntervention, "SERVER_RESOLVED_MENU_LISTING", text);
    assert.match(completed.reply, /פסטה ירקות/);
  }

  const meatEvidence = {
    ...evidence,
    evidenceId: "menu:meat-1",
    label: "סטייק בקר",
    facts: {
      name: "סטייק בקר",
      prices: [120],
      currency: "ILS",
      ingredients: ["בקר"],
      dietaryTags: [],
    },
  };
  const meatRuntime = {
    internalEvidence(ids) {
      return ids.map((id) => (id === meatEvidence.evidenceId ? meatEvidence : null)).filter(Boolean);
    },
    publicEvidence(ids) {
      return this.internalEvidence(ids);
    },
  };
  const meat = completePrefetchedCanonicalIfReady(
    guestContext("תמליץ לי על משהו בשרי"),
    {
      kind: "MENU_DISCOVERY_PREFETCHED",
      trust: "CANONICAL",
      results: [{ name: meatEvidence.label, price: 120, currency: "ILS", evidenceId: meatEvidence.evidenceId }],
    },
    meatRuntime,
  );
  assert.equal(meat?._safetyIntervention, "SERVER_RESOLVED_MENU_LISTING");
  assert.match(meat.reply, /סטייק בקר/);

  const meatCorrection = completePrefetchedCanonicalIfReady(
    guestContext("שרימפס הוא לא בשרי"),
    {
      kind: "MENU_DISCOVERY_PREFETCHED",
      trust: "CANONICAL",
      results: [{ name: meatEvidence.label, price: 120, currency: "ILS", evidenceId: meatEvidence.evidenceId }],
    },
    meatRuntime,
  );
  assert.equal(meatCorrection?._safetyIntervention, "SERVER_RESOLVED_MENU_LISTING");
  assert.match(meatCorrection.reply, /סטייק בקר/);

  const englishMeatEvidence = {
    ...meatEvidence,
    evidenceId: "menu:meat-en",
    facts: {
      ...meatEvidence.facts,
      localizedNames: { en: "Beef steak" },
      dietaryTags: ["meat"],
    },
  };
  const englishMeat = completePrefetchedCanonicalIfReady(
    guestContext("What Meat you have?"),
    {
      kind: "MENU_DISCOVERY_PREFETCHED",
      trust: "CANONICAL",
      results: [{ name: englishMeatEvidence.label, price: 120, currency: "ILS", evidenceId: englishMeatEvidence.evidenceId }],
    },
    {
      internalEvidence(ids) {
        return ids.map((id) => (id === englishMeatEvidence.evidenceId ? englishMeatEvidence : null)).filter(Boolean);
      },
      publicEvidence(ids) {
        return this.internalEvidence(ids);
      },
    },
  );
  assert.equal(englishMeat?._safetyIntervention, "SERVER_RESOLVED_MENU_LISTING");
  assert.match(englishMeat.reply, /Here are the matching items from the verified menu/);
  assert.match(englishMeat.reply, /Beef steak/);
  assert.equal(englishMeat.reply.includes("אלה המנות"), false);

  const languages = [
    ["he", "דגים", /אלה המנות שמצאתי בתפריט המאומת/, "סלמון"],
    ["en", "what fish dishes can you recommend?", /Here are the matching items from the verified menu/, "Salmon"],
    ["ru", "посоветуй рыбу", /Вот что я нашёл в подтверждённом меню/, "Лосось"],
    ["es", "recomienda pescado", /Estos son los platos que encontré en el menú verificado/, "Salmón"],
    ["fr", "recommande du poisson", /Voici les plats trouvés dans le menu vérifié/, "Saumon"],
    ["ar", "هل توصي بسمك؟", /هذه الأطباق التي وجدتها في القائمة المؤكدة/, "سلمون"],
  ];
  for (const [language, text, heading, dish] of languages) {
    const fish = {
      evidenceId: `menu:fish-${language}`,
      trust: "CANONICAL",
      source: "FIRESTORE",
      sourceId: `menuItems/fish-${language}`,
      label: "Salmon",
      fieldPaths: ["name", "price", "currency", "dietaryTags"],
      facts: {
        name: "סלמון",
        localizedNames: { he: "סלמון", en: "Salmon", ru: "Лосось", es: "Salmón", fr: "Saumon", ar: "سلمون" },
        prices: [72],
        currency: "ILS",
        dietaryTags: ["fish"],
      },
    };
    const listed = completePrefetchedCanonicalIfReady(
      guestContext(text, language),
      {
        kind: "MENU_DISCOVERY_PREFETCHED",
        trust: "CANONICAL",
        results: [{ name: dish, price: 72, currency: "ILS", evidenceId: fish.evidenceId }],
      },
      {
        internalEvidence(ids) {
          return ids.map((id) => (id === fish.evidenceId ? fish : null)).filter(Boolean);
        },
        publicEvidence(ids) {
          return this.internalEvidence(ids);
        },
      },
    );
    assert.equal(listed?._safetyIntervention, "SERVER_RESOLVED_MENU_LISTING", text);
    assert.match(listed.reply, heading, text);
    assert.match(listed.reply, new RegExp(dish), text);
    assert.equal(listed.reply.includes("Dragon steak"), false, text);
    assert.equal(listed.reply.includes("Sold-out tuna"), false, text);
  }

  const empty = completePrefetchedCanonicalIfReady(
    guestContext("צמחוני"),
    { kind: "MENU_DISCOVERY_PREFETCHED", trust: "CANONICAL", results: [] },
    runtime,
  );
  assert.equal(empty._safetyIntervention, "SERVER_RESOLVED_MENU_EMPTY");
});

test("named dish detail follow-up answers from the stored description", async () => {
  const description = "נתחי דג, בצל סגול וירוק, צנונית, צ׳ילי טרי, פלחי תפוז, עגבניות שרי, כוסברה, נענע וקרם פרש בויניגרט הדרים וקראסט בוטנים, שומשום וזרעי כוסברה עם לחם מחמצת קלוי";
  const item = {
    id: "demo-item-fish-tartare",
    name: "טרטר דג ים",
    aliases: ["fish tartare", "tartare", "טרטר", "טרטר דג"],
    description,
    price: 78,
    currency: "ILS",
    available: true,
    categoryName: "Starters",
    menuName: "Dinner",
    ingredients: [],
    dietaryTags: ["fish"],
    flavorTags: [],
    recommendationTags: [],
  };
  const evidence = {
    evidenceId: "menu-detail:demo-item-fish-tartare",
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: "menuItems/demo-item-fish-tartare",
    label: item.name,
    fieldPaths: ["name", "price", "currency", "description"],
    facts: { name: item.name, prices: [78], currency: "ILS", description },
  };
  const runtime = {
    getCatalog: async () => [item],
    execute: async (_name, args) => ({
      found: true,
      trust: "CANONICAL",
      evidenceId: evidence.evidenceId,
      item: {
        menuItemId: item.id,
        name: item.name,
        description: item.description,
        price: item.price,
        currency: item.currency,
        available: true,
        modifierGroups: [],
      },
    }),
    internalEvidence(ids) {
      return ids.includes(evidence.evidenceId) ? [evidence] : [];
    },
    publicEvidence(ids) {
      return this.internalEvidence(ids);
    },
  };

  for (const text of ["כן ספר לי על הטרטר", "ספר לי על הטרטר", "tell me about the tartare"]) {
    const context = guestContext(text, text.startsWith("tell") ? "en" : "he");
    const prefetch = await prefetchConversationReference(context, runtime);
    const completed = completePrefetchedCanonicalIfReady(context, prefetch, runtime);
    assert.equal(completed?._safetyIntervention, "SERVER_RESOLVED_DISH_DETAIL", text);
    assert.equal(completed.groundingStatus, "GROUNDED", text);
    assert.match(completed.reply, /טרטר דג ים/, text);
    assert.match(completed.reply, /נתחי דג/, text);
    assert.match(completed.reply, /78/, text);
    assert.equal(completed.requiresHumanReview, false, text);
  }
});

test("guest menu named order adds the verified dish to the cart instead of failing closed", async () => {
  const polenta = {
    id: "polenta",
    name: "פולנטה",
    aliases: [],
    description: "",
    price: 62,
    currency: "ILS",
    available: true,
    categoryName: "Sides",
    menuName: "Dinner",
    ingredients: [],
    dietaryTags: ["vegetarian"],
    flavorTags: [],
    recommendationTags: [],
  };
  const wine = {
    id: "paul-mas",
    name: "רוזה ז'רדאן דה רוז', פול מאס",
    aliases: ["Paul Mas"],
    description: "",
    price: 198,
    currency: "ILS",
    available: true,
    categoryName: "Wine",
    menuName: "Drinks",
    ingredients: [],
    dietaryTags: [],
    flavorTags: [],
    recommendationTags: [],
  };
  const catalog = [polenta, wine];
  const evidenceFor = (item) => ({
    evidenceId: `menu-detail:${item.id}`,
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: `menuItems/${item.id}`,
    label: item.name,
    fieldPaths: ["name", "price", "currency", "description", "modifierGroups"],
    facts: {
      name: item.name,
      prices: [item.price],
      currency: "ILS",
      description: "",
      menuItemId: item.id,
    },
  });
  const runtime = {
    getCatalog: async () => catalog,
    execute: async (_name, args) => {
      const item = catalog.find((row) => row.id === args.menuItemId);
      if (!item) return { found: false };
      return {
        found: true,
        trust: "CANONICAL",
        evidenceId: `menu-detail:${item.id}`,
        item: {
          menuItemId: item.id,
          name: item.name,
          description: item.description,
          price: item.price,
          currency: item.currency,
          available: true,
          modifierGroups: [],
        },
      };
    },
    internalEvidence(ids) {
      return ids.map((id) => catalog.map(evidenceFor).find((entry) => entry.evidenceId === id)).filter(Boolean);
    },
    publicEvidence(ids) {
      return this.internalEvidence(ids);
    },
  };
  const context = {
    ...guestContext("אני רוצה פולנטה"),
    guestMenuAssistant: true,
    recentMessages: [
      { id: "g0", role: "GUEST", content: "יש לכם פולנטה?" },
      {
        id: "a1",
        role: "ASSISTANT",
        content: "אלה המנות שמצאתי בתפריט המאומת:\n• רוזה ז'רדאן דה רוז', פול מאס — 198 ₪\n• פולנטה — 62 ₪\nרוצים פרטים על אחת מהן?",
      },
      { id: "g1", role: "GUEST", content: "אני רוצה פולנטה" },
    ],
  };
  const prefetch = await prefetchConversationReference(context, runtime);
  const completed = completeResolvedDirectAddForGuestIfReady(context, prefetch, runtime);
  assert.equal(completed?._safetyIntervention, "SERVER_RESOLVED_DIRECT_ADD");
  assert.equal(completed.groundingStatus, "GROUNDED");
  assert.match(completed.reply, /פולנטה/);
  assert.match(completed.reply, /סיימתי/);
  assert.equal(completed.reply.includes("פול מאס"), false);
  assert.equal(completed.reply.includes(guestMenuUnverifiedReply("he")), false);
  assert.equal(completed.actions?.[0]?.type, "ADD_ITEM");
  assert.equal(completed.actions?.[0]?.menuItemId, "polenta");

  const staff = completeResolvedDirectAddForGuestIfReady(guestContext("אני רוצה פולנטה"), prefetch, runtime);
  assert.equal(staff?._safetyIntervention, "SERVER_RESOLVED_DIRECT_ADD");
  assert.equal(staff.actions?.[0]?.type, "ADD_ITEM");

  const hummus = { ...polenta, id: "hummus", name: "חומוס", localizedNames: { en: "Hummus" } };
  catalog.push(hummus);
  for (const [text, count] of [["Add hummus", 1], ["Add two hummus", 2], ["Add 4 hummus", 4], ["תוסיף שני חומוס", 2]]) {
    const turn = { ...guestContext(text, text.startsWith("Add") ? "en" : "he"), guestMenuAssistant: true };
    const resolved = await prefetchConversationReference(turn, runtime);
    const answer = completeResolvedDirectAddForGuestIfReady(turn, resolved, runtime);
    assert.equal(answer?.actions[0].menuItemId, hummus.id, text);
    assert.equal(answer.actions[0].quantity, count, text);
  }
});

test("guest-menu fillet add after a meat listing adds the dish and asks to finish later", async () => {
  const fillet = {
    id: "veal-fillet",
    name: "ניוקי פילה עגל",
    aliases: [],
    description: "",
    price: 98,
    currency: "ILS",
  };
  const asado = {
    id: "asado",
    name: "אסאדו ודבש הדרים",
    aliases: [],
    description: "",
    price: 89,
    currency: "ILS",
  };
  const tuna = {
    id: "tuna",
    name: "פילה טונה צרוב",
    aliases: [],
    description: "",
    price: 110,
    currency: "ILS",
  };
  const catalog = [fillet, asado, tuna];
  const evidenceFor = (item) => ({
    evidenceId: `menu-detail:${item.id}`,
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: `menuItems/${item.id}`,
    label: item.name,
    fieldPaths: ["name", "price", "currency", "description", "modifierGroups"],
    facts: { name: item.name, prices: [item.price], currency: "ILS", description: "", menuItemId: item.id },
  });
  const runtime = {
    getCatalog: async () => catalog,
    execute: async (_name, args) => {
      const item = catalog.find((row) => row.id === args.menuItemId);
      if (!item) return { found: false };
      return {
        found: true,
        trust: "CANONICAL",
        evidenceId: `menu-detail:${item.id}`,
        item: {
          menuItemId: item.id,
          name: item.name,
          description: item.description,
          price: item.price,
          currency: item.currency,
          available: true,
          modifierGroups: [],
        },
      };
    },
    internalEvidence(ids) {
      return ids.map((id) => catalog.map(evidenceFor).find((entry) => entry.evidenceId === id)).filter(Boolean);
    },
    publicEvidence(ids) {
      return this.internalEvidence(ids);
    },
  };
  const listing = "אלה המנות שמצאתי בתפריט המאומת:\n• אסאדו ודבש הדרים — 89 ₪\n• ניוקי פילה עגל — 98 ₪";
  for (const utterance of ["כן פילה", "אני רוצה להוסיף את הפילה להזמנה"]) {
    const context = {
      ...guestContext(utterance),
      guestMenuAssistant: true,
      recentMessages: [
        { id: "g0", role: "GUEST", content: "יש לכם מנות בשר?" },
        { id: "a1", role: "ASSISTANT", content: listing },
        { id: "g1", role: "GUEST", content: utterance },
      ],
    };
    const prefetch = await prefetchConversationReference(context, runtime);
    const completed = completeResolvedDirectAddForGuestIfReady(context, prefetch, runtime);
    assert.equal(completed?._safetyIntervention, "SERVER_RESOLVED_DIRECT_ADD");
    assert.equal(completed.groundingStatus, "GROUNDED");
    assert.match(completed.reply, /ניוקי פילה עגל/);
    assert.match(completed.reply, /סיימתי/);
    assert.equal(completed.actions?.[0]?.type, "ADD_ITEM");
    assert.equal(completed.actions?.[0]?.menuItemId, "veal-fillet");
    assert.equal(completed.reply.includes("אין לי כרגע מידע מאומת"), false);
    assert.equal(completed.reply.includes(guestMenuUnverifiedReply("he")), false);
  }
});

test("provider-timeout conversational fallback stays local for known phrases", () => {
  const soft = resolveConversationalFallback(guestContext("אני רוצה להזמין משהו טעים"), "Gemini API request timed out.");
  assert.equal(soft?._safetyIntervention, "SERVER_RECOMMENDATION_PREFERENCE");

  const open = resolveConversationalFallback(guestContext("נרצה להזמין אוכל"), "Gemini API request timed out.");
  assert.equal(open?._safetyIntervention, "SERVER_OPEN_ORDER_PROMPT");

  const social = resolveConversationalFallback(guestContext("מה נשמע?"), "high demand");
  assert.equal(social?._safetyIntervention, "SERVER_RESOLVED_SOCIAL_ACK");
});

test("an unknown named dish is not added and does not invent a catalog match", async () => {
  const hummus = { id: "hummus", name: "Hummus", aliases: [], description: "", price: 32, currency: "ILS", available: true };
  const runtime = {
    getCatalog: async () => [hummus],
    execute: async (_name, args) => {
      if (args.menuItemId !== hummus.id) return { found: false };
      return {
        found: true, trust: "CANONICAL", evidenceId: "menu-detail:hummus",
        item: { menuItemId: hummus.id, name: hummus.name, description: "", price: 32, currency: "ILS", available: true, modifierGroups: [] },
      };
    },
    internalEvidence() { return []; },
    publicEvidence() { return []; },
  };
  const turn = { ...guestContext("Add dragon steak", "en"), guestMenuAssistant: true };
  const prefetch = await prefetchConversationReference(turn, runtime);
  const completed = completeResolvedDirectAddForGuestIfReady(turn, prefetch, runtime);
  assert.equal(completed?.actions?.some((action) => action.type === "ADD_ITEM") ?? false, false);
  assert.equal(JSON.stringify(prefetch ?? {}).toLowerCase().includes("dragon"), false);
});

test("soft tasty desires are never classified as named-dish explicit orders", () => {
  for (const text of [
    "אני רוצה להזמין משהו טעים",
    "בא לי משהו טעים",
    "I want something tasty",
    "We want to order something tasty",
  ]) {
    assert.equal(isExplicitMenuOrderRequest(text), false, text);
  }
});
