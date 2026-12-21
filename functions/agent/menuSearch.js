function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function normalizeMenuText(value) {
  return String(value ?? "").trim().toLocaleLowerCase();
}

function tokens(value) {
  return normalizeMenuText(value)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1);
}

const MENU_QUERY_STOPWORDS = new Set([
  // Hebrew interrogatives / glue words. These must never make an unrelated
  // menu item rank simply because the same short letter sequence appears in
  // its name (for example "יש" inside "ישראלי").
  "איזה", "איזו", "אילו", "האם", "יש", "לכם", "לך", "לנו", "מה", "בתפריט",
  "תפריט", "מנה", "מנות", "אפשר", "לקבל", "של", "את", "עם", "או",
  // Pronouns / copula — "שרימפס הוא לא בשרי" must not score water copy that says "הוא פריט".
  "הוא", "היא", "הם", "הן", "זה", "זאת", "אלה", "אלו",
  // English interrogatives / glue words.
  "what", "which", "do", "does", "you", "your", "have", "has", "any", "are",
  "is", "there", "the", "a", "an", "menu", "dish", "dishes", "food", "please",
  // Russian interrogatives / glue words.
  "есть", "какие", "какой", "какая", "что", "меню", "у", "вас", "блюдо", "блюда",
  "qué", "que", "cuál", "cuales", "cuáles", "tienen", "hay", "carta", "plato", "platos",
  "quoi", "quel", "quelle", "avez", "avez-vous", "carte", "plat", "plats",
  "ماذا", "أي", "هل", "عندكم", "قائمة", "طبق", "أطباق",
]);

function meaningfulQueryTokens(value) {
  return tokens(value).filter((token) => !MENU_QUERY_STOPWORDS.has(token));
}

/** Common guest food-category terms mapped to search synonyms (Hebrew + English). */
const MENU_CATEGORY_GROUPS = [
  {
    id: "fish",
    // Do not treat bare "פילה"/"fillet" as fish — beef fillet steaks steal fish browses.
    // Russian inflections stay as triggers so "рыба" / "рыбные" select this lane.
    // Dish names stay Hebrew; the lane itself is the dietary tag below.
    tags: ["fish"],
    triggers: [
      "דג", "דגים", "דגית", "fish", "seafood", "סלמון", "salmon", "טונה", "tuna", "דניס", "bass", "branzino",
      "рыба", "рыбу", "рыбы", "рыбе", "рыбой", "рыбн", "рыбк", "морепродукт",
      "pescado", "poisson", "سمك", "أسماك",
    ],
    synonyms: ["דג", "דגים", "סלמון", "salmon", "טונה", "tuna", "דניס", "bass", "branzino", "fish", "seafood", "pescado", "poisson", "سمك"],
  },
  {
    id: "pasta",
    triggers: ["פסטה", "פסטות", "pasta", "spaghetti", "penne", "rigatoni", "noodle", "noodles", "אטריות"],
    synonyms: ["פסטה", "פסטות", "pasta", "penne", "spaghetti", "rigatoni", "noodle"],
  },
  {
    id: "pizza",
    triggers: ["פיצה", "פיצות", "pizza", "pizzas", "מרגריטה", "margherita"],
    synonyms: ["פיצה", "פיצות", "pizza", "מרגריטה", "margherita"],
  },
  {
    id: "meat",
    tags: ["meat"],
    triggers: ["בשר", "meat", "steak", "בקר", "המבורגר", "burger", "hamburger", "סטייק", "мясо", "мяса", "мясу", "мясн", "carne", "viande", "لحم"],
    synonyms: ["בשר", "meat", "steak", "סטייק", "burger", "hamburger", "המבורגר", "בקר", "carne", "viande", "لحم"],
  },
  {
    id: "chicken",
    triggers: ["עוף", "chicken", "שניצל", "schnitzel", "wings"],
    synonyms: ["עוף", "chicken", "שניצל", "schnitzel"],
  },
  {
    id: "vegetarian",
    tags: ["vegetarian"],
    triggers: ["צמחונ", "vegetarian", "plant", "вегетариан", "vegetariano", "végétarien", "vegetarien", "نباتي"],
    synonyms: ["צמחוני", "vegetarian", "vegetariano", "végétarien", "نباتي"],
  },
  {
    id: "vegan",
    tags: ["vegan"],
    triggers: ["טבעונ", "vegan", "טבעוני", "веган", "vegano", "végan", "نباتي صرف"],
    synonyms: ["טבעוני", "vegan", "טבעונית", "vegano", "végan"],
  },
  {
    id: "dairy",
    tags: ["dairy"],
    triggers: ["חלבי", "חלביות", "גבינה", "גבינות", "מוצרי חלב", "dairy", "cheese", "молок", "молочн", "lácteo", "lacteo", "laitage", "fromage", "ألبان", "جبن"],
    synonyms: ["חלבי", "גבינה", "dairy", "cheese", "lácteo", "fromage", "ألبان"],
  },
  {
    id: "dessert",
    triggers: ["קינוח", "קינוחים", "dessert", "sweet", "מלבי", "cake", "עוגה", "טירמיסו", "tiramisu", "גלידה", "gelato", "אפוגטו"],
    synonyms: ["קינוח", "קינוחים", "dessert", "sweet", "מלבי", "cake", "עוגה", "טירמיסו", "גלידה", "אפוגטו"],
  },
  {
    id: "salad",
    triggers: ["סלט", "salad", "salads"],
    synonyms: ["סלט", "salad"],
  },
  {
    id: "starter",
    triggers: ["פתיח", "מנה ראשונה", "starter", "appetizer", "hummus", "חומוס", "פלאפל", "falafel"],
    synonyms: ["פתיח", "starter", "appetizer", "חומוס", "hummus", "פלאפל", "falafel"],
  },
  {
    id: "drinks",
    triggers: ["שתיה", "שתייה", "שתיה קלה", "משקה", "משקאות", "drink", "drinks", "קפה", "coffee", "סודה", "soda", "קולה", "cola", "פפסי", "pepsi", "מים מינרלים", "mineral water"],
    synonyms: ["שתייה", "שתיה", "שתיה קלה", "משקה", "קפה", "coffee", "סודה", "soda", "קולה", "cola", "פפסי", "pepsi", "סבן אפ", "7up", "מירנדה", "לימונדה", "סאן פלגרינו", "מים מינרלים", "סאן בנדטו"],
  },
  {
    id: "wine",
    triggers: ["יין", "יינות", "wine", "מבעבע", "פרוסקו", "prosecco", "שמפניה", "champagne", "רוזה", "rose", "קיאנטי", "chianti"],
    synonyms: ["יין", "יינות", "wine", "מבעבעים", "פרוסקו", "רוזה", "אדום", "לבן"],
  },
  {
    id: "beer",
    triggers: ["בירה", "בירות", "beer", "הייניקן", "heineken", "גולדסטאר", "goldstar", "מורטי"],
    synonyms: ["בירה", "בירות", "beer", "הייניקן", "גולדסטאר", "מורטי"],
  },
  {
    id: "cocktail",
    triggers: ["קוקטייל", "קוקטיילים", "cocktail", "מוחיטו", "mojito", "שפריץ", "spritz", "סנגריה", "sangria"],
    synonyms: ["קוקטייל", "קוקטיילים", "cocktail", "מוחיטו", "שפריץ", "סנגריה"],
  },
  {
    id: "alcohol",
    triggers: ["אלכוהול", "alcohol", "וודקה", "vodka", "וויסקי", "whisky", "whiskey", "ג'ין", "gin", "רום", "rum"],
    synonyms: ["אלכוהול", "alcohol", "וודקה", "וויסקי", "ג'ין", "רום", "טקילה", "קוניאק"],
  },
  {
    id: "service-request",
    triggers: [
      "בקשת שירות", "שירות", "service", "service request",
      "כוס מים", "מים חינם", "glass of water", "חשבון", "bill", "check",
      "סכום", "סכו״ם", "cutlery", "utensils",
      "פריט חסר", "missing", "קריאה למלצר", "מלצר", "waiter",
      "קריאה למנהל", "מנהל", "manager", "אלרגיה", "allergy", "בטיחות", "safety",
    ],
    synonyms: [
      "בקשת שירות", "שירות", "service",
      "כוס מים", "מים חינם", "glass of water", "חשבון", "bill",
      "סכו״ם", "cutlery", "פריט חסר",
      "קריאה למלצר", "קריאה למנהל", "אלרגיה", "בטיחות",
    ],
  },
];

/** Direction lanes guests name after a preference ask — used to hard-filter browse results. */
const RECOMMENDATION_DIRECTION_IDS = new Set([
  "fish", "pasta", "pizza", "meat", "chicken", "vegetarian", "vegan", "dairy", "dessert",
  "wine", "beer", "cocktail", "alcohol",
]);

/** Query glue that must not expand into category synonyms (verbs / soft order words). */
const NON_FOOD_QUERY_TOKENS = new Set([
  "היי", "שלום", "hello", "hi", "hey",
  "ארצה", "נרצה", "רוצה", "רוצים", "רוצות",
  "להזמין", "אוכל", "מנה", "מנת", "מנות", "בבקשה",
  "want", "like", "order", "food", "dish", "please",
  // Negation particles left after "לא שתייה" must not block food browse.
  "לא", "ולא", "בלי", "ללא", "אין", "עוד", "no", "not", "without",
]);

function hebrewVariants(token) {
  const variants = new Set([token]);
  if (token.endsWith("ות") && token.length > 3) variants.add(token.slice(0, -1));
  if (token.endsWith("ים") && token.length > 3) variants.add(token.slice(0, -1));
  if (token.endsWith("ות") && token.length > 4) variants.add(`${token.slice(0, -2)}ה`);
  if (token.endsWith("ים") && token.length > 4) variants.add(`${token.slice(0, -2)}ה`);
  if (token.endsWith("ה") && token.length > 2) {
    variants.add(`${token.slice(0, -1)}ות`);
    variants.add(`${token.slice(0, -1)}ים`);
  }
  return [...variants];
}

/**
 * Short Hebrew food stems like "דג" must not match inside unrelated words
 * ("מנת הדגל"). Match whole tokens, including common adjectival/plural
 * endings ("בשר" → "בשרי"), but not arbitrary one-letter extensions ("דגל").
 */
function textContainsCategoryTrigger(haystack, trigger) {
  const value = normalizeMenuText(haystack);
  const term = normalizeMenuText(trigger);
  if (!value || !term) return false;
  if (term.length <= 3) {
    const parts = value
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(/\s+/)
      .filter(Boolean);
    const accepted = new Set([term, ...hebrewVariants(term)]);
    for (const suffix of ["י", "ית", "ים", "ות", "ה"]) {
      accepted.add(`${term}${suffix}`);
    }
    return parts.some((part) => accepted.has(part));
  }
  return value.includes(term);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Guest said "לא שתייה" / "without drinks" — do not treat that category as a positive lane.
 */
export function negatedCategoryGroups(text) {
  const value = normalizeMenuText(text);
  if (!value) return [];
  return MENU_CATEGORY_GROUPS.filter((group) => group.triggers.some((term) => {
    const trigger = normalizeMenuText(term);
    if (!trigger) return false;
    const escaped = escapeRegExp(trigger);
    return new RegExp(`(?:^|[^\\p{L}])(?:לא|ולא|בלי|ללא|without|no|not)\\s+${escaped}`, "iu").test(value);
  }));
}

/**
 * "שרימפס הוא לא בשרי" — guest rejects a dish for a lane while still wanting that lane.
 * Bare refinements like "לא שתייה" stay real negations (no leftover dish tokens).
 */
export function laneMembershipCorrection(text) {
  const value = normalizeMenuText(text);
  if (!value) return null;
  const negated = negatedCategoryGroups(value);
  if (negated.length !== 1) return null;
  const lane = negated[0];
  if (!RECOMMENDATION_DIRECTION_IDS.has(lane.id)) return null;

  let remainder = value;
  for (const group of negated) {
    for (const term of [...group.triggers, ...group.synonyms]) {
      const trigger = normalizeMenuText(term);
      if (!trigger) continue;
      const escaped = escapeRegExp(trigger);
      remainder = remainder.replace(
        new RegExp(`(?:^|[^\\p{L}])(?:לא|ולא|בלי|ללא|without|no|not)\\s+${escaped}(?:י|ית|ים|ות|ה)?(?=$|[^\\p{L}])`, "giu"),
        " ",
      );
    }
  }

  const leftover = meaningfulQueryTokens(remainder).filter((token) => {
    if (NON_FOOD_QUERY_TOKENS.has(token)) return false;
    return !negated.some((group) => [...group.triggers, ...group.synonyms].some((term) => {
      const trigger = normalizeMenuText(term);
      return trigger === token || textContainsCategoryTrigger(token, trigger);
    }));
  });
  if (!leftover.length) return null;
  return { laneId: lane.id, excludeTokens: leftover };
}

/** Active recommendation / browse lanes named in the guest text. */
export function directedCategoryGroups(text) {
  const value = normalizeMenuText(text);
  if (!value) return [];
  if (["תפתיע", "תפתיעי", "תפתיעו", "surprise me", "surprise us", "удиви", "sorpréndeme", "sorprendeme", "surprenez-moi", "surprends-moi", "فاجئني"].some((needle) => value.includes(needle))) {
    return [];
  }
  const correction = laneMembershipCorrection(value);
  if (correction) {
    return MENU_CATEGORY_GROUPS.filter((group) => group.id === correction.laneId);
  }
  const negatedIds = new Set(negatedCategoryGroups(value).map((group) => group.id));
  return MENU_CATEGORY_GROUPS.filter((group) => RECOMMENDATION_DIRECTION_IDS.has(group.id)
    && !negatedIds.has(group.id)
    && group.triggers.some((term) => textContainsCategoryTrigger(value, term)));
}

function itemMatchesCategoryGroup(item, group) {
  const haystack = buildMenuItemHaystack(item);
  const category = normalizeMenuText(item.categoryName ?? "");
  if (group.id === "drinks" && /שתי|drink|beverage|משק/.test(category)) return true;
  const laneTags = asArray(group.tags).map(normalizeMenuText);
  if (laneTags.length && asArray(item.dietaryTags).some((tag) => laneTags.includes(normalizeMenuText(tag)))) {
    return true;
  }
  return [...group.triggers, ...group.synonyms]
    .some((term) => textContainsCategoryTrigger(haystack, term) || haystackHasToken(haystack, term));
}

function drinksCategoryGroup() {
  return MENU_CATEGORY_GROUPS.find((group) => group.id === "drinks") ?? null;
}

const DRINK_LANE_IDS = new Set(["drinks", "wine", "beer", "cocktail", "alcohol"]);

function textMatchesDrinkLane(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  return MENU_CATEGORY_GROUPS
    .filter((group) => DRINK_LANE_IDS.has(group.id))
    .some((group) => [...group.triggers, ...group.synonyms].some((term) => textContainsCategoryTrigger(value, term)));
}

export function isDrinkMenuItem(item) {
  const course = normalizeMenuText(item.courseType ?? "");
  if (["drink", "wine", "beer", "cocktail", "alcohol"].includes(course)) return true;
  const portion = normalizeMenuText(item.portionDescription ?? "");
  if (["יין", "אלכוהול", "קוקטייל", "בירה", "wine", "beer", "cocktail", "alcohol"].includes(portion)) return true;
  // Category only. Ingredient lists mention wine in food (אנילוטי עם יין לבן) and must stay food.
  if (textMatchesDrinkLane(item.categoryName)) return true;
  const drinks = drinksCategoryGroup();
  return Boolean(drinks && itemMatchesCategoryGroup(item, drinks));
}

/** Guest positively asked for drinks/beverages (not "לא שתייה"). */
export function askedForDrinks(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  if (negatedCategoryGroups(value).some((group) => group.id === "drinks")) return false;
  const drinks = drinksCategoryGroup();
  if (!drinks) return false;
  return drinks.triggers.some((term) => textContainsCategoryTrigger(value, term));
}

function isDrinkLane(group) {
  return DRINK_LANE_IDS.has(group.id);
}

/** Wine / beer / cocktail asks are not food browses, so the drink exclusion must not drop them. */
function isDrinkLaneQuery(text) {
  const directed = directedCategoryGroups(text);
  return directed.length > 0 && directed.every(isDrinkLane);
}

function mentionsColor(text, stem, extras = []) {
  if (textContainsCategoryTrigger(text, stem)) return true;
  return extras.some((extra) => textContainsCategoryTrigger(text, extra));
}

/** Final letters (ן ם) become medial (נ מ) so "לבנים" still matches the stem "לבן". */
function unfoldHebrewFinals(value) {
  return String(value ?? "").replace(/[םןץףך]/g, (letter) => ({
    "ם": "מ", "ן": "נ", "ץ": "צ", "ף": "פ", "ך": "כ",
  }[letter]));
}

/** "יינות לבנים" / "יינות אדומים" — null when the guest did not pick a color, or named both. */
function askedWineColor(text) {
  const value = unfoldHebrewFinals(normalizeMenuText(text));
  const white = value.includes("לבנ") || mentionsColor(value, "white") || mentionsColor(value, "bianco");
  const red = value.includes("אדומ") || mentionsColor(value, "rosso") || textContainsCategoryTrigger(value, "red");
  if (white === red) return null;
  return white ? "white" : "red";
}

function itemMatchesWineColor(item, color) {
  const text = unfoldHebrewFinals(normalizeMenuText([
    item?.categoryName,
    item?.name,
    ...asArray(item?.aliases),
  ].filter(Boolean).join(" ")));
  if (color === "white") return text.includes("לבנ") || mentionsColor(text, "white") || mentionsColor(text, "bianco");
  return text.includes("אדומ") || mentionsColor(text, "rosso") || textContainsCategoryTrigger(text, "red");
}

function isFoodOrientedQuery(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  if (askedForDrinks(value) || isDrinkLaneQuery(value)) return false;
  if (directedCategoryGroups(value).length) return true;
  if (isRecommendationRequest(value)) return true;
  return /(?:מנה|מנות|מאכל|אוכל|המלצ|תמליץ|recommend|dish|food|meal)/u.test(value);
}

export function itemMatchesDirectedQuery(item, query) {
  const correction = laneMembershipCorrection(query);
  // Membership corrections ("shrimp is not meat") keep browsing the named lane; bare
  // "לא שתייה" still excludes that category.
  const negated = correction ? [] : negatedCategoryGroups(query);
  if (negated.some((group) => itemMatchesCategoryGroup(item, group))) return false;
  if (correction) {
    const haystack = buildMenuItemHaystack(item);
    if (correction.excludeTokens.some((token) => haystackHasToken(haystack, token))) return false;
  }
  // Sodas/coffee are often tagged vegan/vegetarian — never mix them into food recommendations.
  // A wine/beer/cocktail question is the opposite: keep the drinks and drop food that only
  // mentions them in a sauce ("יין לבן" in a pasta).
  const directed = directedCategoryGroups(query);
  const drinkQuery = directed.length > 0 && directed.every(isDrinkLane);
  if (isDrinkMenuItem(item) && isFoodOrientedQuery(query)) return false;
  if (!directed.length) return true;
  if (drinkQuery && !isDrinkMenuItem(item)) return false;
  if (drinkQuery && directed.some((group) => group.id === "wine")) {
    const color = askedWineColor(query);
    if (color && !itemMatchesWineColor(item, color)) return false;
  }
  return directed.some((group) => itemMatchesCategoryGroup(item, group));
}

/** True when the guest asked for food / a dish and explicitly not drinks. */
export function wantsFoodNotDrinks(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  const foodAsk = /(?:מאכל|אוכל|מנה|מנות|food|dish|meal)/u.test(value);
  const drinksNegated = negatedCategoryGroups(value).some((group) => group.id === "drinks");
  return foodAsk && drinksNegated;
}

export function expandMenuSearchTokens(query) {
  const correction = laneMembershipCorrection(query);
  const negatedGroups = correction ? [] : negatedCategoryGroups(query);
  const negatedIds = new Set(negatedGroups.map((group) => group.id));
  const expanded = new Set(meaningfulQueryTokens(query).filter((token) => !NON_FOOD_QUERY_TOKENS.has(token)));
  // Drop tokens that only exist because of a negated category mention ("שתייה" in "לא שתייה").
  for (const group of negatedGroups) {
    for (const term of [...group.triggers, ...group.synonyms]) {
      expanded.delete(normalizeMenuText(term));
    }
  }
  if (correction) {
    for (const token of correction.excludeTokens) {
      expanded.delete(token);
      for (const variant of hebrewVariants(token)) expanded.delete(variant);
    }
    const lane = MENU_CATEGORY_GROUPS.find((group) => group.id === correction.laneId);
    if (lane) {
      for (const synonym of lane.synonyms) expanded.add(normalizeMenuText(synonym));
    }
  }
  for (const token of [...expanded]) {
    for (const variant of hebrewVariants(token)) {
      if (!NON_FOOD_QUERY_TOKENS.has(variant)) expanded.add(variant);
    }
    for (const group of MENU_CATEGORY_GROUPS) {
      if (negatedIds.has(group.id)) continue;
      const normalizedTriggers = group.triggers.map(normalizeMenuText);
      if (normalizedTriggers.some((trigger) => textContainsCategoryTrigger(token, trigger) || textContainsCategoryTrigger(trigger, token) || token === trigger)) {
        for (const synonym of group.synonyms) expanded.add(normalizeMenuText(synonym));
      }
    }
  }
  return [...expanded];
}

export function buildMenuItemHaystack(item) {
  return [
    item.name,
    ...asArray(item.aliases),
    ...(item.localizedNames && typeof item.localizedNames === "object" ? Object.values(item.localizedNames) : []),
    item.description,
    item.categoryName,
    item.menuName,
    ...asArray(item.ingredients),
    ...asArray(item.dietaryTags),
    ...asArray(item.flavorTags),
    ...asArray(item.recommendationTags),
  ].join(" ");
}

function haystackHasToken(haystack, token) {
  const value = normalizeMenuText(haystack);
  const term = normalizeMenuText(token);
  if (!value || !term) return false;
  // Short tokens must be whole words ("דג" must not match inside unrelated stems;
  // "מנת" must not match inside "מנות").
  if (term.length <= 3) return textContainsCategoryTrigger(value, term);
  return value.includes(term);
}

export function scoreMenuItemMatch(query, item) {
  const haystack = normalizeMenuText(buildMenuItemHaystack(item));
  const rawQueryTokens = tokens(query);
  const queryTokens = expandMenuSearchTokens(query);
  // Empty search means browse. A real menu-discovery question made only of
  // glue words (for example "מה יש לכם בתפריט?") is also a browse request.
  if (!queryTokens.length) return (!rawQueryTokens.length || isMenuDiscoveryQuestion(query)) ? 1 : 0;

  let score = 0;
  for (const token of queryTokens) {
    if (!token) continue;
    if (haystackHasToken(haystack, token)) score += token.length >= 5 ? 4 : 3;
    else if (token.length >= 4) {
      for (const part of haystack.split(/\s+/)) {
        // A short name fragment must not steal a longer dish token
        // ("פול" inside "פול מאס" is not "פולנטה").
        if (part.length < 4) continue;
        if (part.startsWith(token) || token.startsWith(part)) score += 2;
      }
    }
  }
  if (haystack.includes(normalizeMenuText(query))) score += 8;
  return score;
}

/**
 * Soft "I want something tasty / to order food" desires — preference prompts,
 * not named-dish ADD_ITEM authorizations. Must win over "אני רוצה …" explicit patterns.
 */
export function isSoftTasteOrOpenFoodDesire(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  const hebrew = [
    "משהו טעים", "משהו שווה", "משהו טוב",
    "להזמין משהו", "להזמין אוכל",
    "בא לי משהו", "בא לנו משהו",
  ].some((needle) => value.includes(needle));
  const english = /\b(?:something\s+(?:tasty|good|yummy)|to\s+order\s+(?:food|something)|feel\s+like\s+(?:something|food))\b/u.test(value);
  const russian = /(?:что[- ]?нибудь\s+вкусн|заказать\s+(?:еду|что[- ]?нибудь))/u.test(value);
  const spanish = /(?:algo\s+(?:rico|bueno|sabroso|para\s+comer)|quiero\s+algo|queremos\s+algo)/u.test(value);
  const french = /(?:quelque\s+chose\s+de\s+(?:bon|savoureux)|je\s+veux\s+quelque\s+chose|nous\s+voulons\s+quelque\s+chose)/u.test(value);
  const arabic = /(?:شيء\s+لذيذ|شيئا\s+لذيذا|شيئاً\s+لذيذاً|شيء\s+طيب|أريد\s+شيئا)/u.test(value);
  return hebrew || english || russian || spanish || french || arabic;
}

export function isExplicitMenuOrderRequest(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;

  if (/[?]/.test(value) || /(?:לדעת|לשמוע|לשאול|איזה |מה יש|בתפריט)/u.test(value)
    || /\b(?:what|which|do you have|to know)\b/u.test(value)) {
    return false;
  }
  // "אני רוצה להזמין משהו טעים" must not be treated as a named dish order.
  if (isSoftTasteOrOpenFoodDesire(value)) return false;
  const hebrewPatterns = [
    /^(?:אוקיי[,.!\s-]*)?(?:תוסיף|תוסיפי|תוסיפו|תביא|תביאי|תביאו|תזמין|תזמיני|תזמינו)(?:\s|$)/u,
    /^(?:אוקיי[,.!\s-]*)?(?:אקח|ניקח)(?:\s|$)/u,
    /^(?:אני\s+אקח|אנחנו\s+ניקח)(?:\s|$)/u,
    /^(?:אוקיי[,.!\s-]*)?(?:אני|אנחנו)\s+רוצ(?:ה|ים|ות)\s+(?:את\s+)?\S+/u,
  ];
  const englishPatterns = [
    /^(?:ok(?:ay)?[,.!\s-]*)?(?:add|order)(?:\s|$)/u,
    /^(?:ok(?:ay)?[,.!\s-]*)?(?:get|give)\s+me(?:\s|$)/u,
    /^(?:i|we)(?:'|’)ll\s+(?:have|take)(?:\s|$)/u,
    /^(?:i|we)\s+will\s+(?:have|take)(?:\s|$)/u,
    /^(?:ok(?:ay)?[,.!\s-]*)?(?:i|we)\s+(?:want|would like)\s+\S+/u,
    /^(?:i|we)(?:'|’)d\s+like\s+\S+/u,
  ];
  const russianPatterns = [
    /^(?:хорошо[,.!\s-]*)?(?:добавь|добавьте|закажи|закажите|принеси|принесите)(?:\s|$)/u,
    /^(?:я\s+возьму|мы\s+возьмем)(?:\s|$)/u,
    /^(?:я|мы)\s+хоч(?:у|им)\s+\S+/u,
  ];
  const spanishPatterns = [
    /^(?:(?:sí|si|por favor)[,.!\s-]*)?(?:añade|añadir|agrega|agregar|pon|poner)(?:\s|$)/u,
    /^(?:quiero|queremos)\s+(?!pedir|ordenar)(?:el |la |los |las |un |una )?\S+/u,
    /^(?:me gustaría|nos gustaría)\s+(?!pedir|ordenar)(?:el |la |un |una )?\S+/u,
  ];
  const frenchPatterns = [
    /^(?:(?:oui|s'il vous plaît)[,.!\s-]*)?(?:ajoute|ajoutez|ajouter)(?:\s|$)/u,
    /^(?:je|nous)\s+(?:prends|prenons|voudrais|voudrions)\s+(?!commander)(?:le |la |les |un |une )?\S+/u,
  ];
  const arabicPatterns = [
    /^(?:(?:نعم|من فضلك)[,.!\s-]*)?(?:أضف|أضيفي|أضيفوا|ضيف)(?:\s|$)/u,
    /^(?:أريد|نريد)\s+(?!أن\s+(?:أطلب|نطلب)|أطلب|نطلب)(?:ال)?\S+/u,
  ];
  return [...hebrewPatterns, ...englishPatterns, ...russianPatterns, ...spanishPatterns, ...frenchPatterns, ...arabicPatterns]
    .some((pattern) => pattern.test(value));
}

/**
 * Guest wants to start ordering but has not named a dish yet.
 * These should not depend on Gemini — ask what they want locally.
 */
export function isUndirectedOrderStart(text) {
  const value = normalizeMenuText(text);
  if (!value || value.length > 80) return false;
  if (hasRecommendationDirection(value)) return false;

  const hebrew = [
    /^(?:(?:אני|אנחנו)\s+)?(?:נרצה|רוצה|רוצים|רוצות)\s+להזמין(?:\s+אוכל)?(?:\s+בבקשה)?[.!?…]*$/u,
    /^(?:בא\s+ל(?:י|נו))\s+להזמין(?:\s+אוכל)?(?:\s+בבקשה)?[.!?…]*$/u,
    /^(?:אפשר\s+)?להזמין(?:\s+אוכל)(?:\s+בבקשה)?[.!?…]*$/u,
    /^(?:אנחנו\s+)?רוצים\s+אוכל(?:\s+בבקשה)?[.!?…]*$/u,
    /^(?:בואו|בוא)\s+נזמין(?:\s+אוכל)?[.!?…]*$/u,
  ].some((pattern) => pattern.test(value));
  const english = [
    /^(?:i|we)(?:\s+would|\s*'d|\s*’d)?\s+(?:want|like)\s+to\s+order(?:\s+(?:food|something))?(?:\s+please)?[.!?…]*$/u,
    /^(?:we(?:'|’)?re|i(?:'|’)?m)\s+ready\s+to\s+order(?:\s+please)?[.!?…]*$/u,
    /^(?:can|could)\s+(?:i|we)\s+(?:please\s+)?order(?:\s+food)?(?:\s+please)?[.!?…]*$/u,
    /^(?:i|we)\s+want\s+(?:to\s+)?(?:get|have)\s+food[.!?…]*$/u,
  ].some((pattern) => pattern.test(value));
  const russian = [
    /^(?:я|мы)\s+хо(?:чу|тим)\s+заказать(?:\s+еду)?[.!?…]*$/u,
    /^(?:можно\s+)?заказать(?:\s+еду)?[.!?…]*$/u,
  ].some((pattern) => pattern.test(value));
  const spanish = [
    /^(?:quiero|queremos)\s+(?:pedir|ordenar)(?:\s+comida)?(?:\s+por favor)?[.!?…]*$/u,
    /^(?:me gustaría|nos gustaría)\s+pedir(?:\s+comida)?[.!?…]*$/u,
  ].some((pattern) => pattern.test(value));
  const french = [
    /^(?:je|nous)\s+(?:veux|voulons|voudrais|voudrions)\s+commander(?:\s+(?:à manger|de la nourriture))?[.!?…]*$/u,
    /^je voudrais commander[.!?…]*$/u,
  ].some((pattern) => pattern.test(value));
  const arabic = [
    /^(?:أريد|نريد)\s+(?:أن\s+)?(?:أطلب|نطلب|نطلبوا)(?:\s+طعاماً|\s+طعام)?[.!?…؟]*$/u,
    /^هل يمكن(?:نا)? الطلب[.!?…؟]*$/u,
  ].some((pattern) => pattern.test(value));
  return hebrew || english || russian || spanish || french || arabic;
}

/** Soft recommendation / "something tasty" asks — not yet a concrete dish order. */
export function isRecommendationRequest(text) {
  const value = normalizeMenuText(text);
  if (!value || isExplicitMenuOrderRequest(value)) return false;

  if (isSoftTasteOrOpenFoodDesire(value)) return true;
  const hebrew = [
    "להמליץ", "תמליץ", "תמליצי", "המליצי", "המלצה", "מומלץ", "מומלצת", "מה כדאי", "מה מומלץ",
    "משהו טעים", "משהו שווה", "בא לי משהו", "בא לנו משהו", "תציע", "תציעי", "הצעה",
  ].some((needle) => value.includes(needle));
  const english = /\b(recommend|recommendation|suggest|suggestion|something tasty|what(?:'s| is) good|surprise me)\b/u.test(value)
    || /\b(i|we)\s+(?:want|feel like)\s+(?:something|food)\b/u.test(value)
    || /\bwant to order food\b/u.test(value);
  const russian = ["посоветуй", "посоветуйте", "рекоменд", "что вкусн", "что взять"].some((needle) => value.includes(needle));
  const spanish = ["recomienda", "recomiéndame", "recomendacion", "recomendación", "algo rico", "qué me recomiendas", "que me recomiendas", "sorpréndeme", "sorprendeme"].some((needle) => value.includes(needle));
  const french = ["recommande", "recommandation", "quelque chose de bon", "que me conseillez", "surprenez-moi", "surprends-moi"].some((needle) => value.includes(needle));
  const arabic = ["اقترح", "توصية", "أوصي", "توصي", "هل توصي", "شيء لذيذ", "ماذا تنصح", "فاجئني"].some((needle) => value.includes(needle));
  return hebrew || english || russian || spanish || french || arabic || isSurpriseRecommendationRequest(value);
}

export function isSurpriseRecommendationRequest(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  return ["תפתיע", "תפתיעי", "תפתיעו", "surprise me", "surprise us", "удиви", "sorpréndeme", "sorprendeme", "surprenez-moi", "surprends-moi", "فاجئني"].some((needle) => value.includes(needle));
}

/**
 * Guest already named a recommendation lane (meat / fish / veg / dairy / …).
 * Salad/starter/drink shorts stay out so modifier follow-ups like "סלט" are not treated as browse.
 */
export function hasRecommendationDirection(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  if (isSurpriseRecommendationRequest(value)) return true;
  return directedCategoryGroups(value).length > 0;
}

export function isUndirectedRecommendationRequest(text) {
  return isRecommendationRequest(text) && !hasRecommendationDirection(text);
}

/** Guest stories / FAQ / signature-dish questions belong to advisory KB, not menu browse. */
export function isAdvisoryKnowledgeQuestion(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  if (isExplicitMenuOrderRequest(value)) return false;
  if (isOperationsRequest(value) || isOrderStatusRequest(value)) return false;

  // Signature / "best dish" asks win over generic recommendation preference prompts.
  const signatureHebrew = [
    "מנת הדגל", "מנת דגל", "המנה הכי טובה", "המנה הכי מומלצת", "מה הכי טוב", "מה כדאי להזמין",
    "המנה המומלצת", "המנה של הבית", "מנת הבית", "ספיישל של הבית", "מה מומלץ במסעדה",
  ].some((needle) => value.includes(needle));
  const signatureEnglish = /\b(signature dish|flagship dish|best dish|house specialty|house special|must[- ]try|what(?:'s| is) (?:the )?best|what should i (?:order|get)|most popular dish)\b/u.test(value);
  const signatureRussian = ["фирменн", "лучшее блюдо", "что взять", "что попробовать", "специалитет"].some((needle) => value.includes(needle));
  if (signatureHebrew || signatureEnglish || signatureRussian) return true;

  if (isUndirectedRecommendationRequest(value)) return false;

  const hebrew = [
    "סוד", "הסוד של הבית", "סוד הבית", "סיפור על", "חניה", "לחנות", "כיסא גבוה", "כיסאות גבוהים",
    "מדיניות", "שאלות נפוצות",
  ].some((needle) => value.includes(needle));
  const english = /\b(secret|blue lantern|parking|high chair|house story|faq|policy)\b/u.test(value);
  const russian = ["секрет", "парков", "детск"].some((needle) => value.includes(needle));
  return hebrew || english || russian;
}

/** Query to use for menu search — surprise-me browses the catalog instead of token-matching. */
export function recommendationSearchQuery(text) {
  const raw = String(text ?? "").trim();
  if (isSurpriseRecommendationRequest(raw)) return "";
  const correction = laneMembershipCorrection(raw);
  if (correction) {
    const lane = MENU_CATEGORY_GROUPS.find((group) => group.id === correction.laneId);
    const label = lane?.synonyms?.[0] || lane?.triggers?.[0] || correction.laneId;
    return String(label);
  }
  return raw;
}

export function isMenuDiscoveryQuestion(text) {
  const raw = String(text ?? "").trim();
  const value = normalizeMenuText(raw);
  if (!value) return false;

  if (isOperationsRequest(value) || isOrderStatusRequest(value) || isExplicitMenuOrderRequest(value)) return false;
  // Signature / best-dish / FAQ must stay on advisory KB, never force search_menu.
  if (isAdvisoryKnowledgeQuestion(value)) return false;

  if (isSurpriseRecommendationRequest(value)) return true;
  // Broad "recommend something tasty" waits for a direction; directed recommends browse the menu.
  if (isRecommendationRequest(value)) return hasRecommendationDirection(value);

  const discoveryPatterns = [
    /\b(what|which)\b.*\b(menu|dish|dishes|food|pasta|fish|meat|dessert|salad|drink|have)\b/u,
    /\b(do you have|any|are there)\b/u,
  ];
  const hebrewDiscovery = ["האם יש", "כמה סוג", "יש לכם", "יש לך", "בתפריט", "מה בתפריט", "אפשר לקבל", "איזה ", "איזו ", "אילו "]
    .some((needle) => value.includes(needle))
    || /(?:^|[^\p{L}])מה יש/u.test(value);
  const russianDiscovery = ["есть", "какие", "какой", "какая", "что есть", "в меню"]
    .some((needle) => value.includes(needle));
  const spanishDiscovery = ["qué tienen", "que tienen", "hay ", "en la carta", "qué hay", "que hay"]
    .some((needle) => value.includes(needle));
  const frenchDiscovery = ["avez-vous", "qu'est-ce que vous avez", "sur la carte", "y a-t-il"]
    .some((needle) => value.includes(needle));
  const arabicDiscovery = ["هل لديكم", "ماذا عندكم", "في القائمة", "هل يوجد"]
    .some((needle) => value.includes(needle));
  if (hebrewDiscovery || russianDiscovery || spanishDiscovery || frenchDiscovery || arabicDiscovery || discoveryPatterns.some((pattern) => pattern.test(value))) return true;

  // Bare food words ("סלט", "פסטה") are usually selections or orders, not category discovery.
  // Short preference answers like "בשר" / "דגים" / "צמחוני" are intentional browse lanes.
  // Short negations like "לא שתייה" are also intentional browse refinements.
  const wordCount = value.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 2) {
    return hasRecommendationDirection(value) || negatedCategoryGroups(value).length > 0;
  }

  const foodTerms = MENU_CATEGORY_GROUPS.flatMap((group) => group.triggers);
  return foodTerms.some((term) => textContainsCategoryTrigger(value, term));
}

export function isMenuListingQuestion(text) {
  const value = normalizeMenuText(text);
  if (!value || isExplicitMenuOrderRequest(value)) return false;
  const detailTerms = [
    "כמה עולה", "מחיר", "עולה", "זמן", "כמה זמן", "מכיל", "מרכיב", "מרכיבים", "אלרג", "אגוז", "גלוטן", "חריף",
    "price", "cost", "how much", "ingredient", "contain", "allerg", "spicy", "how long", "prep time",
    "цена", "стоит", "состав", "аллерг", "остр", "сколько времени",
  ];
  if (detailTerms.some((needle) => value.includes(needle))) return false;
  if (isRecommendationRequest(value) && hasRecommendationDirection(value)) return true;
  const hebrew = ["איזה ", "איזו ", "אילו ", "האם יש", "יש לכם", "מה יש", "בתפריט"]
    .some((needle) => value.includes(needle));
  const english = /\b(?:what|which)\b.*\b(?:have|menu|dish|dishes|food|fish|pasta|meat|dessert|salad|drink)\b/u.test(value)
    || /\b(?:do you have|are there|any)\b/u.test(value);
  const russian = ["какие", "какой", "какая", "есть", "в меню"].some((needle) => value.includes(needle));
  return hebrew || english || russian;
}

function isOperationsRequest(value) {
  if (/(?:שלח|לשלוח|נשלח|send)\s*.{0,20}(?:מטבח|kitchen)/u.test(value)) return false;
  return [
    "פתוח", "המטבח פתוח", "סטטוס המטבח", "זמן המתנה", "שעות פתיחה", "wait time", "opening hours", "kitchen status",
  ].some((needle) => value.includes(needle));
}

function isOrderStatusRequest(value) {
  return [
    "ההזמנה", "הזמנה שלי", "מה הזמנתי", "לעבור על ההזמנה", "my order", "the order", "what did i order", "confirm order", "review the order",
  ].some((needle) => value.includes(needle));
}

export function rankMenuItems(query, catalog, { maxResults = 8 } = {}) {
  return catalog
    .filter((item) => item.available)
    // Directed lanes include matches; negated lanes (e.g. "לא שתייה") exclude them.
    .filter((item) => itemMatchesDirectedQuery(item, query))
    .map((item) => ({ item, score: scoreMenuItemMatch(query, item) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
    .slice(0, maxResults);
}
