import assert from "node:assert/strict";
import test from "node:test";
import { directedCategoryGroups, expandMenuSearchTokens, hasRecommendationDirection, isAdvisoryKnowledgeQuestion, isExplicitMenuOrderRequest, isMenuDiscoveryQuestion, isMenuListingQuestion, isRecommendationRequest, isSurpriseRecommendationRequest, isUndirectedOrderStart, isUndirectedRecommendationRequest, laneMembershipCorrection, negatedCategoryGroups, rankMenuItems, recommendationSearchQuery, scoreMenuItemMatch, wantsFoodNotDrinks } from "./menuSearch.js";

const pastaRosa = {
  id: "pasta-rosa",
  name: "פסטה רוזה",
  aliases: [],
  description: "פנה ברוטב עגבניות-שמנת",
  categoryName: "עיקריות",
  menuName: "Main",
  ingredients: ["פסטה", "שמנת", "עגבניות", "פרמזן", "בזיליקום"],
  dietaryTags: [],
  flavorTags: [],
  recommendationTags: [],
  available: true,
};

const salmon = {
  id: "salmon",
  name: "Herb salmon",
  aliases: ["salmon"],
  description: "Fresh herb salmon",
  categoryName: "Main courses",
  menuName: "Main",
  ingredients: ["salmon", "herbs"],
  dietaryTags: ["pescatarian"],
  flavorTags: [],
  recommendationTags: [],
  available: true,
};

test("scoreMenuItemMatch does not treat a short name fragment as the full dish", () => {
  const polenta = { ...pastaRosa, id: "polenta", name: "פולנטה", description: "", ingredients: [] };
  const paulMas = { ...pastaRosa, id: "paul-mas", name: "רוזה ז'רדאן דה רוז', פול מאס", description: "", ingredients: [] };
  assert.ok(scoreMenuItemMatch("יש לכם פולנטה?", polenta) > 0);
  assert.equal(scoreMenuItemMatch("יש לכם פולנטה?", paulMas), 0);
  assert.deepEqual(rankMenuItems("יש לכם פולנטה?", [polenta, paulMas]).map((row) => row.item.id), ["polenta"]);
});

test("scoreMenuItemMatch links plural pasta questions to pasta rosa", () => {
  assert.ok(scoreMenuItemMatch("איזה פסטות יש לכם", pastaRosa) > 0);
  assert.ok(scoreMenuItemMatch("האם יש פסטה רוזה", pastaRosa) > 0);
});

test("scoreMenuItemMatch links fish category questions to salmon", () => {
  assert.ok(scoreMenuItemMatch("האם יש דגים", salmon) > 0);
  assert.ok(scoreMenuItemMatch("do you have fish", salmon) > 0);
});

test("soft tasty desires are not treated as named-dish explicit orders", () => {
  const soft = [
    "אני רוצה להזמין משהו טעים",
    "אני רוצה להזמין אוכל",
    "בא לי משהו טעים",
    "I want something tasty",
    "We want to order something tasty",
  ];
  for (const phrase of soft) {
    assert.equal(isExplicitMenuOrderRequest(phrase), false, phrase);
    assert.equal(isRecommendationRequest(phrase) || isUndirectedOrderStart(phrase), true, phrase);
  }
  assert.equal(isUndirectedRecommendationRequest("אני רוצה להזמין משהו טעים"), true);
  assert.equal(isUndirectedOrderStart("נרצה להזמין אוכל"), true);
  assert.equal(isExplicitMenuOrderRequest("אני רוצה סלמון"), true);
  assert.equal(isMenuDiscoveryQuestion("צמחוני"), true);
  assert.equal(isMenuDiscoveryQuestion("משהו צמחוני"), true);
});

test("isMenuDiscoveryQuestion detects broad menu questions", () => {
  assert.equal(isMenuDiscoveryQuestion("איזה פסטות יש לכם?"), true);
  assert.equal(isMenuDiscoveryQuestion("האם יש דגים?"), true);
  assert.equal(isMenuDiscoveryQuestion("שלום"), false);
});

test("house-secret and FAQ phrases are advisory knowledge, not recommendations", () => {
  assert.equal(isAdvisoryKnowledgeQuestion("מה הסוד של הבית ?"), true);
  assert.equal(isRecommendationRequest("מה הסוד של הבית ?"), false);
  assert.equal(isUndirectedRecommendationRequest("מה הסוד של הבית ?"), false);
  assert.equal(isAdvisoryKnowledgeQuestion("what is the blue lantern secret?"), true);
  assert.equal(isAdvisoryKnowledgeQuestion("איפה אפשר לחנות?"), true);
  assert.equal(isAdvisoryKnowledgeQuestion("בא לי משהו טעים"), false);
});

test("signature and best-dish questions route to knowledge, not preference prompts", () => {
  assert.equal(isAdvisoryKnowledgeQuestion("מה מנת הדגל של המסעדה?"), true);
  assert.equal(isAdvisoryKnowledgeQuestion("מה המנה הכי טובה?"), true);
  assert.equal(isAdvisoryKnowledgeQuestion("what is your signature dish?"), true);
  assert.equal(isAdvisoryKnowledgeQuestion("what's the best dish?"), true);
  assert.equal(isUndirectedRecommendationRequest("מה המנה הכי טובה?"), false);
  // Even if worded as a recommendation, signature phrasing should stay on KB.
  assert.equal(isAdvisoryKnowledgeQuestion("תמליץ לי על מנת הדגל"), true);
  assert.equal(isMenuDiscoveryQuestion("תמליץ לי על מנת הדגל"), false);
  // "דג" must not match inside "דגל".
  assert.equal(hasRecommendationDirection("היי אני רוצה המלצה למנת הדגל שלגם"), false);
  assert.equal(isMenuDiscoveryQuestion("היי אני רוצה המלצה למנת הדגל שלגם"), false);
  assert.equal(isAdvisoryKnowledgeQuestion("היי אני רוצה המלצה למנת הדגל שלגם"), true);
});

test("undirected recommendations ask for a lane instead of browsing immediately", () => {
  assert.equal(isRecommendationRequest("בא לי משהו טעים"), true);
  assert.equal(isUndirectedRecommendationRequest("בא לי משהו טעים"), true);
  assert.equal(isMenuDiscoveryQuestion("בא לי משהו טעים"), false);

  assert.equal(isRecommendationRequest("אתה יכול להמליץ לי על משהו טעים ?"), true);
  assert.equal(isUndirectedRecommendationRequest("אתה יכול להמליץ לי על משהו טעים ?"), true);
  assert.equal(isMenuDiscoveryQuestion("אתה יכול להמליץ לי על משהו טעים ?"), false);

  assert.equal(isRecommendationRequest("Can you recommend something tasty?"), true);
  assert.equal(isUndirectedRecommendationRequest("Can you recommend something tasty?"), true);
  assert.equal(isMenuDiscoveryQuestion("Can you recommend something tasty?"), false);
});

test("undirected order starts ask what to order without calling the model path", () => {
  for (const text of ["נרצה להזמין אוכל", "רוצה להזמין אוכל", "להזמין אוכל", "I want to order food", "we'd like to order", "we're ready to order"]) {
    assert.equal(isUndirectedOrderStart(text), true, text);
  }
  for (const text of ["רוצה להזמין סלמון", "תוסיף סלמון", "תמליץ לי", "איזה דגים יש"]) {
    assert.equal(isUndirectedOrderStart(text), false, text);
  }
});

test("directed recommendations and short preference replies browse the menu", () => {
  assert.equal(isRecommendationRequest("תמליץ לי על משהו בשרי"), true);
  assert.equal(hasRecommendationDirection("תמליץ לי על משהו בשרי"), true);
  assert.equal(isMenuDiscoveryQuestion("תמליץ לי על משהו בשרי"), true);

  assert.equal(isMenuDiscoveryQuestion("בשר"), true);
  assert.equal(isMenuDiscoveryQuestion("דגים"), true);
  assert.equal(isMenuDiscoveryQuestion("צמחוני"), true);
  assert.equal(isMenuDiscoveryQuestion("חלבי"), true);
  assert.equal(isMenuDiscoveryQuestion("סלט"), false);

  assert.equal(isSurpriseRecommendationRequest("תפתיע אותי"), true);
  assert.equal(isMenuDiscoveryQuestion("תפתיע אותי"), true);
  assert.equal(recommendationSearchQuery("תפתיע אותי"), "");
});

test("isMenuDiscoveryQuestion ignores bare food words used as selections", () => {
  assert.equal(isMenuDiscoveryQuestion("סלט"), false);
  assert.equal(isMenuDiscoveryQuestion("בטטה"), false);
});

test("explicit named-dish order commands are not misclassified as menu discovery", () => {
  const commands = [
    "אוקיי תוסיף את הסלמון להזמנה",
    "תוסיף לי את הסלמון",
    "אקח את הסלמון",
    "ניקח סלמון",
    "add the salmon to my order",
    "I'll have the salmon",
    "אני רוצה סלמון",
    "I want the salmon",
  ];
  for (const command of commands) {
    assert.equal(isExplicitMenuOrderRequest(command), true, command);
    assert.equal(isMenuDiscoveryQuestion(command), false, command);
  }
  assert.equal(isMenuDiscoveryQuestion("איזה מנות סלמון יש לכם?"), true);
  assert.equal(isMenuDiscoveryQuestion("Do you have salmon?"), true);
  assert.equal(isMenuDiscoveryQuestion("אני רוצה לדעת איזה דגים יש"), true);
});


test("fish dish requests do not surface pasta or beef fillet steak", () => {
  const tuna = {
    id: "tuna", name: "פילה טונה צרוב", aliases: [], description: "",
    categoryName: "דגים", menuName: "Main", ingredients: ["tuna"], dietaryTags: ["pescatarian"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const steak = {
    id: "steak", name: "סטייק פילה מדומדם", aliases: [], description: "beef fillet",
    categoryName: "בשר", menuName: "Main", ingredients: ["בקר"], dietaryTags: [],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const pasta = {
    id: "pasta", name: "פסטה רוזה", aliases: [], description: "cream pasta",
    categoryName: "מנות עיקריות", menuName: "Main", ingredients: ["pasta", "cream"], dietaryTags: [],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const salmon = {
    id: "salmon", name: "Herb salmon", aliases: ["salmon"], description: "",
    categoryName: "Fish", menuName: "Main", ingredients: ["salmon"], dietaryTags: [],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const query = "היי ארצה להזמין מנת דג";
  assert.equal(isMenuDiscoveryQuestion(query), true);
  assert.ok(scoreMenuItemMatch(query, tuna) > 0);
  assert.equal(scoreMenuItemMatch(query, steak), 0);
  assert.equal(scoreMenuItemMatch(query, pasta), 0);
  const ranked = rankMenuItems(query, [tuna, steak, pasta, salmon], { maxResults: 8 });
  assert.deepEqual(ranked.map(({ item }) => item.id).sort(), ["salmon", "tuna"]);
});

test("shrimp is not listed under meat and membership corrections stay on the meat lane", () => {
  const query = "שרימפס הוא לא בשרי";
  assert.deepEqual(laneMembershipCorrection(query)?.laneId, "meat");
  assert.deepEqual(directedCategoryGroups(query).map((group) => group.id), ["meat"]);
  assert.equal(recommendationSearchQuery(query), "בשר");

  const shrimp = {
    id: "shrimp", name: "לינגוויני שרימפס פיקנטו", aliases: ["שרימפס", "linguini shrimp"], description: "",
    categoryName: "פסטות", menuName: "Main", ingredients: ["שרימפס", "פנצ'טה"], dietaryTags: ["fish", "pescatarian", "dairy"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const asado = {
    id: "asado", name: "אסאדו ודבש הדרים", aliases: [], description: "בקר",
    categoryName: "עיקריות", menuName: "Main", ingredients: ["בקר"], dietaryTags: ["meat"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const water = {
    id: "water", name: "מים מינרלים סאן בנדטו גדול", aliases: [],
    description: "בקבוק מים. הגודל הקטן הוא פריט נפרד.",
    categoryName: "שתייה קלה", menuName: "Main", ingredients: [], dietaryTags: ["vegan", "vegetarian"],
    flavorTags: [], recommendationTags: [], available: true, courseType: "drink",
  };

  assert.equal(scoreMenuItemMatch(query, water), 0);
  assert.deepEqual(rankMenuItems("בשרי", [shrimp, asado, water], { maxResults: 8 }).map(({ item }) => item.id), ["asado"]);
  assert.deepEqual(rankMenuItems(query, [shrimp, asado, water], { maxResults: 8 }).map(({ item }) => item.id), ["asado"]);
});

test("לא שתייה does not expand into drink synonyms or list sodas", () => {
  const query = "מה זה מוסקה ירקות ? אני רוצה מנה שהיא מאכל ולא שתייה";
  assert.ok(wantsFoodNotDrinks(query));
  assert.ok(negatedCategoryGroups(query).some((group) => group.id === "drinks"));
  assert.equal(expandMenuSearchTokens(query).includes("מירנדה"), false);
  assert.equal(expandMenuSearchTokens(query).includes("cola"), false);

  const moussaka = {
    id: "moussaka", name: "מוסקה ירקות", aliases: [], description: "",
    categoryName: "עיקריות", menuName: "Main", ingredients: ["eggplant"], dietaryTags: ["vegetarian"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const cola = {
    id: "cola", name: "קוקה קולה", aliases: [], description: "",
    categoryName: "שתייה", menuName: "Main", ingredients: [], dietaryTags: ["vegan"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const miranda = {
    id: "miranda", name: "מירנדה", aliases: [], description: "",
    categoryName: "שתייה", menuName: "Main", ingredients: [], dietaryTags: ["vegan"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const ranked = rankMenuItems(query, [moussaka, cola, miranda], { maxResults: 8 });
  assert.deepEqual(ranked.map(({ item }) => item.id), ["moussaka"]);
  assert.equal(scoreMenuItemMatch(query, cola), 0);

  const followUp = rankMenuItems("לא שתייה", [moussaka, cola, miranda], { maxResults: 8 });
  assert.ok(followUp.every(({ item }) => item.id !== "cola" && item.id !== "miranda"));
});

test("vegetarian dish recommendations exclude sodas and coffee", () => {
  const query = "אפשר המלצה על מנה צמחונית ?";
  const hummus = {
    id: "hummus", name: "חומוס הבית", aliases: [], description: "",
    categoryName: "מנות פתיחה", menuName: "Main", ingredients: [], dietaryTags: ["vegan", "vegetarian"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const espresso = {
    id: "espresso", name: "אספרסו", aliases: [], description: "",
    categoryName: "שתייה", menuName: "Main", ingredients: [], dietaryTags: ["vegan", "vegetarian", "gluten-free"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const miranda = {
    id: "miranda", name: "מירנדה", aliases: [], description: "",
    categoryName: "שתייה", menuName: "Main", ingredients: [], dietaryTags: ["vegan", "vegetarian", "gluten-free"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const moussaka = {
    id: "moussaka", name: "מוסקה ירקות", aliases: [], description: "",
    categoryName: "עיקריות", menuName: "Main", ingredients: [], dietaryTags: ["vegetarian", "dairy"],
    flavorTags: [], recommendationTags: [], available: true,
  };
  const ranked = rankMenuItems(query, [hummus, espresso, miranda, moussaka], { maxResults: 8 });
  assert.deepEqual(ranked.map(({ item }) => item.id).sort(), ["hummus", "moussaka"]);
});

test("vegetarian dish questions do not list wine, gin, or ouzo", () => {
  const query = "אילו מנות צמחוניות יש לכם?";
  const food = {
    id: "agnolotti", name: "אנילוטי סלק ומסקרפונה", aliases: [], description: "",
    categoryName: "פסטות", menuName: "Main", ingredients: ["יין לבן"], dietaryTags: ["vegetarian", "dairy"],
    flavorTags: [], recommendationTags: [], available: true, courseType: "pasta",
  };
  const pizza = {
    id: "hawaiian", name: "Hawaiian Style טבעוני", aliases: [], description: "",
    categoryName: "פיצות", menuName: "Main", ingredients: [], dietaryTags: ["vegan", "vegetarian"],
    flavorTags: [], recommendationTags: [], available: true, courseType: "pizza",
  };
  const drinks = [
    { id: "bianco", name: "VIVINO BIANCO יין הבית", categoryName: "יינות לבנים", courseType: "wine" },
    { id: "ouzo", name: "אוזו", categoryName: "אניס", courseType: "drink" },
    { id: "bombay", name: "בומביי", categoryName: "ג'ין", courseType: "drink" },
    { id: "bordeaux", name: "בורדו סופריור קרוז", categoryName: "יינות אדומים", courseType: "wine" },
  ].map((item) => ({
    ...item, aliases: [], description: "", menuName: "Main", ingredients: [],
    dietaryTags: ["vegetarian"], flavorTags: [], recommendationTags: [], available: true,
  }));
  const ranked = rankMenuItems(query, [food, pizza, ...drinks], { maxResults: 8 });
  assert.deepEqual(ranked.map(({ item }) => item.id).sort(), ["agnolotti", "hawaiian"]);
});

test("asking for more white wines lists white wines, not dishes cooked with wine", () => {
  const query = "אין עוד יינות לבנים?";
  const dish = (id, name, ingredients) => ({
    id, name, aliases: [], description: ingredients.join(" "),
    categoryName: "פסטות", menuName: "Main", ingredients, dietaryTags: ["vegetarian"],
    flavorTags: [], recommendationTags: [], available: true, courseType: "pasta",
  });
  const wine = (id, name, categoryName) => ({
    id, name, aliases: [], description: "",
    categoryName, menuName: "Main", ingredients: [], dietaryTags: ["vegetarian"],
    flavorTags: [], recommendationTags: [], available: true, courseType: "wine",
  });
  const catalog = [
    dish("agnolotti", "אנילוטי סלק ומסקרפונה", ["יין לבן"]),
    dish("salmon-pasta", "לינגוויני סלמון", ["יין לבן"]),
    dish("gnocchi", "ניוקי פילה עגל", ["יין אדום"]),
    wine("bianco", "VIVINO BIANCO יין הבית", "יינות לבנים"),
    wine("sancerre", "סאנסר, לאון וטאן", "יינות לבנים"),
    wine("chablis", "שאבלי, גסטון אנדרה", "יינות לבנים"),
    wine("rosso", "VIVINO ROSSO יין הבית", "יינות אדומים"),
    wine("bordeaux", "בורדו סופריור קרוז", "יינות אדומים"),
  ];
  const ranked = rankMenuItems(query, catalog, { maxResults: 8 });
  assert.deepEqual(ranked.map(({ item }) => item.id), ["bianco", "sancerre", "chablis"]);
});


test("fish questions in Russian rank tagged fish dishes and skip meat", () => {
  const tartare = {
    id: "tartare",
    name: "טרטר דג ים",
    aliases: ["fish tartare", "טרטר"],
    description: "נתחי דג",
    categoryName: "מנות פתיחה",
    menuName: "Main",
    ingredients: ["דג"],
    dietaryTags: ["fish", "pescatarian"],
    flavorTags: [],
    recommendationTags: [],
    available: true,
  };
  const steak = {
    id: "steak",
    name: "פילה עגל ציידים",
    aliases: ["veal"],
    description: "עגל",
    categoryName: "עיקריות",
    menuName: "Main",
    ingredients: ["עגל"],
    dietaryTags: ["meat"],
    flavorTags: [],
    recommendationTags: [],
    available: true,
  };
  for (const query of ["Какие рыбные блюда есть?", "посоветуй рыбу", "есть рыба?", "рыба"]) {
    assert.equal(isMenuDiscoveryQuestion(query), true, query);
    assert.equal(hasRecommendationDirection(query), true, query);
    const ranked = rankMenuItems(query, [tartare, steak, salmon], { maxResults: 8 });
    assert.deepEqual(ranked.map(({ item }) => item.id).sort(), ["salmon", "tartare"], query);
  }
});

test("fish discovery ignores Hebrew glue words and never ranks an unrelated Israeli salad", () => {
  const israeliSalad = {
    id: "israeli-salad",
    name: "סלט ישראלי קצוץ",
    aliases: [],
    description: "סלט ירקות טרי",
    categoryName: "סלטים",
    menuName: "Main",
    ingredients: ["עגבניה", "מלפפון", "בצל"],
    dietaryTags: ["vegan"],
    flavorTags: ["fresh"],
    recommendationTags: [],
    available: true,
  };
  const query = "איזה דגים יש לכם בתפריט?";
  assert.equal(scoreMenuItemMatch(query, israeliSalad), 0);
  assert.ok(scoreMenuItemMatch(query, salmon) > 0);
  const ranked = rankMenuItems(query, [israeliSalad, salmon], { maxResults: 8 });
  assert.deepEqual(ranked.map(({ item }) => item.id), ["salmon"]);
});

test("generic menu discovery with only glue words becomes an intentional browse match", () => {
  const israeliSalad = {
    id: "israeli-salad", name: "סלט ישראלי קצוץ", aliases: [], description: "",
    categoryName: "סלטים", menuName: "Main", ingredients: [], dietaryTags: [],
    flavorTags: [], recommendationTags: [], available: true,
  };
  assert.equal(scoreMenuItemMatch("מה יש לכם בתפריט?", israeliSalad), 1);
});


test("generic Hebrew menu discovery is recognized without ASCII word-boundary assumptions", () => {
  assert.equal(isMenuDiscoveryQuestion("מה יש לכם בתפריט?"), true);
  assert.equal(isMenuListingQuestion("מה יש לכם בתפריט?"), true);
});

test("menu listing detector excludes detail questions", () => {
  assert.equal(isMenuListingQuestion("איזה דגים יש לכם בתפריט?"), true);
  assert.equal(isMenuListingQuestion("כמה עולה הסלמון?"), false);
  assert.equal(isMenuListingQuestion("כמה זמן לוקח להכין סלמון?"), false);
  assert.equal(isMenuListingQuestion("האם הסלמון מכיל אגוזים?"), false);
});
