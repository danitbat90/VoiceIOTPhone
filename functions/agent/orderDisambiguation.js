import { catalogItemsMentionedInText } from "./conversationReference.js";
import { isMenuDiscoveryQuestion, normalizeMenuText, rankMenuItems } from "./menuSearch.js";
import { matchModifierOption } from "./modifierFollowUp.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function tokens(value) {
  return normalizeMenuText(value)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^ו/u, ""))
    .filter((token) => token.length > 1);
}

function anchorMessage(context) {
  const anchorId = context.turn?.anchorMessageId;
  return asArray(context.recentMessages).find((message) => message.id === anchorId)
    ?? asArray(context.recentMessages).at(-1)
    ?? null;
}

function latestAssistantMessage(context) {
  return [...asArray(context.recentMessages)].reverse().find((message) => message.role === "ASSISTANT") ?? null;
}

const ORDER_STOP_WORDS = new Set([
  "אני", "אנחנו", "רוצה", "רוצים", "רוצה", "תן", "תני", "תביא", "אפשר", "בבקשה", "please", "want", "would", "like",
  "order", "the", "and", "with", "for", "של", "עם", "ו", "גם", "please", "some",
]);

export function detectItemRoleAmbiguity(guestText, catalog) {
  const rankedMains = rankMenuItems(guestText, catalog, { maxResults: 5 });
  for (const { item: mainItem, score } of rankedMains) {
    if (score <= 0 || !asArray(mainItem.modifierGroups).length) continue;
    const mainTokens = new Set(tokens(mainItem.name));
    for (const token of tokens(guestText)) {
      if (ORDER_STOP_WORDS.has(token) || mainTokens.has(token)) continue;
      const modifierMatch = matchModifierOption(token, mainItem.modifierGroups);
      const standaloneMatches = rankMenuItems(token, catalog, { maxResults: 6 })
        .filter(({ item, score: itemScore }) => itemScore > 0 && item.id !== mainItem.id);
      if (modifierMatch && standaloneMatches.length > 0) {
        return {
          mainItem,
          ambiguousTerm: token,
          modifierMatch,
          standaloneItems: standaloneMatches.map(({ item }) => item),
        };
      }
    }
  }
  return null;
}

export function assistantAskedSideVsSeparateChoice(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  return [
    "כתוספת", "תוספת ל", "מנה נפרד", "מנה בנפרד", "כמנה נפרד", "בנפרד מהתפריט", "נפרד מהתפריט",
    "side dish or", "separate dish", "separate menu item", "as a side or", "side or its own",
    "סלט כתוספת", "או כמנה", "או מנה",
  ].some((needle) => value.includes(needle));
}

export function guestWantsBothMainAndSeparate(guestText) {
  const value = normalizeMenuText(guestText);
  if (!value) return false;
  return /גם\s+\S.+\s+וגם|וגם את|את שניהם|both(?:\s+\w+)+\s+and|and also|\bboth\b/u.test(value);
}

export function guestSideVsSeparateAnswer(guestText) {
  const value = normalizeMenuText(guestText);
  if (!value) return null;
  if (guestWantsBothMainAndSeparate(value)) return "BOTH";
  if (/(^|[\s,.!?])(נפרד|בנפרד|מנה נפרד|כמנה|מנה בפני עצמה|separate|on its own|standalone)(\s|$|[!.?])/u.test(value)) {
    return "SEPARATE_DISH";
  }
  if (/(^|[\s,.!?])(תוספת|בצד|ליד|עם|כצד|side|as a side)(\s|$|[!.?])/u.test(value)) {
    return "SIDE_MODIFIER";
  }
  return null;
}

export function isSideVsSeparateFollowUp(context, guestText) {
  const assistant = latestAssistantMessage(context);
  if (!assistant?.content || !assistantAskedSideVsSeparateChoice(assistant.content)) return null;
  return guestSideVsSeparateAnswer(guestText);
}

function looksLikeMultiItemOrderPhrase(text) {
  const normalized = normalizeMenuText(text);
  if (!normalized || /^(שלום|hi|hello|hey|thanks|thank you|תודה)$/u.test(normalized)) return false;
  return tokens(text).length >= 2;
}

export async function prefetchOrderDisambiguation(context, { execute, getCatalog }) {
  const sideVsSeparate = isSideVsSeparateFollowUp(context, String(anchorMessage(context)?.content ?? ""));
  if (sideVsSeparate === "SEPARATE_DISH") {
    const assistant = latestAssistantMessage(context);
    const termMatch = assistant?.content?.match(/סלט|salad|דג|fish|pasta|פסטה/iu);
    const query = termMatch ? termMatch[0] : "סלט";
    const menuMatches = await execute("search_menu", { ...DEFAULT_SEARCH_MENU_ARGS, query, maxResults: 8 });
    return {
      kind: "SEPARATE_DISH_SELECTION",
      query,
      menuMatches,
    };
  }
  if (sideVsSeparate === "SIDE_MODIFIER") {
    return { kind: "SIDE_MODIFIER_CHOSEN" };
  }
  if (sideVsSeparate === "BOTH") {
    const catalog = await getCatalog();
    const assistant = latestAssistantMessage(context);
    const guestText = String(anchorMessage(context)?.content ?? "").trim();
    const mentioned = uniqueItems([
      ...catalogItemsMentionedInText(guestText, catalog),
      ...catalogItemsMentionedInText(assistant?.content ?? "", catalog),
    ]);
    const details = [];
    for (const item of mentioned.slice(0, 4)) {
      const detail = await execute("get_menu_item", { menuItemId: item.id });
      if (detail?.found && detail.item) {
        details.push({
          menuItemId: String(detail.item.menuItemId ?? item.id),
          name: detail.item.name || item.name || "",
          available: detail.item.available !== false,
          evidenceId: detail.evidenceId,
          item: detail.item,
        });
      }
    }
    return {
      kind: "BOTH_DISHES_CHOSEN",
      details,
      unmatchedLabels: unmatchedGuestFoodLabels(guestText, details),
    };
  }

  const anchor = anchorMessage(context);
  const guestText = String(anchor?.content ?? "").trim();
  if (!guestText || isMenuDiscoveryQuestion(guestText) || !looksLikeMultiItemOrderPhrase(guestText)) return null;

  const catalog = await getCatalog();
  const ambiguity = detectItemRoleAmbiguity(guestText, catalog);
  if (!ambiguity) return null;

  const mainDetail = await execute("get_menu_item", { menuItemId: ambiguity.mainItem.id });
  const standaloneSearch = await execute("search_menu", {
    ...DEFAULT_SEARCH_MENU_ARGS,
    query: ambiguity.ambiguousTerm,
    maxResults: 8,
  });

  return {
    kind: "ITEM_ROLE_DISAMBIGUATION",
    ambiguousTerm: ambiguity.ambiguousTerm,
    mainItemId: ambiguity.mainItem.id,
    mainItemName: ambiguity.mainItem.name,
    modifierOptionName: ambiguity.modifierMatch.option.name,
    modifierOptionId: ambiguity.modifierMatch.option.id,
    mainDetail,
    standaloneSearch,
  };
}

const DEFAULT_SEARCH_MENU_ARGS = {
  query: "",
  categoryId: null,
  dietaryTags: [],
  excludeAllergens: [],
  spiceLevels: [],
  maxPrice: null,
  quickOnly: false,
  maxResults: 8,
};

function uniqueItems(items) {
  const seen = new Set();
  const unique = [];
  for (const item of items) {
    const id = String(item?.id ?? item?.menuItemId ?? "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    unique.push(item);
  }
  return unique;
}

function unmatchedGuestFoodLabels(guestText, details) {
  const covered = new Set(
    details.flatMap((row) => [
      ...tokens(row.name),
      ...tokens(row.item?.name),
      ...asArray(row.item?.aliases).flatMap((alias) => tokens(alias)),
    ]),
  );
  return tokens(guestText)
    .filter((token) => !ORDER_STOP_WORDS.has(token) && !covered.has(token) && token.length >= 3);
}

function guestAuthorizedBothDishesAdd(context, guestText) {
  const value = normalizeMenuText(guestText);
  if (!value) return false;
  if (/(?:תוסיף|כן|רוצה|רוצים|אקח|add|yes|want)/u.test(value) && guestWantsBothMainAndSeparate(value)) return true;
  const assistant = latestAssistantMessage(context);
  return Boolean(assistant?.content && assistantAskedSideVsSeparateChoice(assistant.content) && guestWantsBothMainAndSeparate(value));
}

/**
 * Guest asked for the main dish and the extra item after a side-vs-separate prompt.
 * Add every verified menu match. Say clearly when a requested item is not on the menu.
 */
export function buildResolvedBothDishesResult(context, prefetch) {
  if (prefetch?.kind !== "BOTH_DISHES_CHOSEN") return null;
  const guestText = String(anchorMessage(context)?.content ?? "").trim();
  const available = asArray(prefetch.details).filter((row) => row?.available !== false && row.menuItemId && row.evidenceId);
  if (!available.length) return null;
  const language = String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
  const names = available.map((row) => row.name).filter(Boolean);
  const missing = asArray(prefetch.unmatchedLabels);
  const missingText = missing.length
    ? (language.startsWith("en")
      ? ` ${missing.join(" and ")} is not a separate menu item here.`
      : language.startsWith("ru")
        ? ` ${missing.join(" и ")} нет отдельным блюдом в меню.`
        : ` ${missing.join(" ו")} לא מופיע כמנה נפרדת בתפריט.`)
    : "";

  if (!guestAuthorizedBothDishesAdd(context, guestText)) {
    const reply = language.startsWith("en")
      ? `I can add ${names.join(" and ")}.${missingText} If you'd like me to add this, say yes or add it.`
      : language.startsWith("ru")
        ? `Могу добавить ${names.join(" и ")}.${missingText} Скажите «да» или «добавьте».`
        : `אוסיף ${names.join(" ו")}.${missingText} אם תרצו שאוסיף, תגידו כן או כתבו תוסיף.`;
    return {
      reply,
      intent: "OTHER",
      requiresClarification: true,
      requiresHumanReview: false,
      groundingStatus: "GROUNDED",
      evidenceIds: available.map((row) => row.evidenceId),
      actions: [{ type: "NOOP" }],
      summaryPatch: {},
    };
  }

  const anchorId = String(context?.turn?.anchorMessageId ?? "").trim();
  if (!anchorId) return null;
  const reply = language.startsWith("en")
    ? `I've added ${names.join(" and ")} to your order.${missingText}`
    : language.startsWith("ru")
      ? `Добавил ${names.join(" и ")} в заказ.${missingText}`
      : `בשמחה, הוספתי את ${names.join(" ו")} להזמנה.${missingText}`;

  return {
    reply,
    intent: "ADD_ITEM",
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: available.map((row) => row.evidenceId),
    actions: available.map((row) => ({
      type: "ADD_ITEM",
      menuItemId: row.menuItemId,
      quantity: 1,
      modifierOptionIds: [],
      specialInstructions: "",
      authorizationMessageId: anchorId,
    })),
    summaryPatch: {},
  };
}
