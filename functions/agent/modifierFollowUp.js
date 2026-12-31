import { normalizeMenuText, rankMenuItems } from "./menuSearch.js";
import { localizedNameValues, menuDisplayName } from "./menuNames.js";
import { englishAddCommand, splitDishCount, uncertainOrder } from "./orderUtterance.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function tokens(value) {
  return normalizeMenuText(value)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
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

const MODIFIER_STOP_WORDS = new Set([
  "להמבורגר", "המבורגר", "מבורגר", "burger", "hamburger", "עם", "ל", "for", "with", "the", "side",
]);

export function assistantAskedForModifierChoice(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  return [
    "איזה תוספת", "איזו תוספת", "תוספת תרצ", "תוספת תרצי", "תוספת תרצו", "לבחור תוספת", "תוספת צד",
    "בחירת תוספת", "תוספת ל", "צד ל", "ליווי", "מה תרצו כתוספת", "מה תרצי כתוספת", "תוספת (",
    "מידת עשייה", "מידת העשייה", "באיזו מידה", "איזו מידה", "עשייה תרצ", "doneness", "how would you like it cooked",
    "which side", "choose a side", "side dish", "pick a side", "modifier", "side for",
  ].some((needle) => value.includes(needle));
}

export function guestAnswersModifierChoice(guestText, assistantContent) {
  const value = normalizeMenuText(guestText);
  const assistantNorm = normalizeMenuText(assistantContent);
  if (!value || value.length < 2) return false;
  if (assistantNorm.includes(value)) return true;
  for (const token of tokens(guestText)) {
    if (token.length >= 2 && !MODIFIER_STOP_WORDS.has(token) && assistantNorm.includes(token)) return true;
  }
  return false;
}

export function isModifierFollowUpSelection(context, guestText) {
  const assistant = latestAssistantMessage(context);
  if (!assistant?.content || !assistantAskedForModifierChoice(assistant.content)) return false;
  const value = String(guestText ?? "").trim();
  if (!value || value.split(/\s+/).length > 8) return false;
  return guestAnswersModifierChoice(value, assistant.content);
}

export function assistantAskedToSubmitOrder(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  if (/(?:להוסיף|אוסיף|תוסיף|add (?:it|this|the))/u.test(value) && !/(?:הגש|להגיש|למטבח|submit|send)/u.test(value)) {
    return false;
  }
  return [
    "להגיש", "הגש", "תגיש", "לאישור", "למטבח", "send to the kitchen", "send it to the kitchen",
    "submit the order", "place the order", "לאשר את ההזמנה", "אישור ההזמנה",
    "pour confirmer l’envoi", "para confirmar el envío", "تأكيد الإرسال",
  ].some((needle) => value.includes(needle))
    || /(?:הגש|להגיש|submit|send)[\s\S]{0,40}(?:הזמנה|order|kitchen|מטבח|לאישור)/u.test(value);
}

export function assistantAskedToConfirmOrder(text) {
  const value = normalizeMenuText(text);
  if (!value || assistantAskedToSubmitOrder(value)) return false;
  if ([
    "להוסיף להזמנה", "להוסיף אותה להזמנה", "להוסיף אותו להזמנה", "להוסיף את זה להזמנה", "להוסיף את",
    "האם להוסיף", "לאשר ולהוסיף", "רוצה שאוסיף", "רוצים שאוסיף", "רוצה שאוסיף לך",
    "תרצו שאוסיף", "תרצי שאוסיף", "תרצה שאוסיף", "תרצו להוסיף", "תרצי להוסיף", "תרצה להוסיף",
    "שאוסיף אותה", "שאוסיף אותו", "שאוסיף את זה", "אוסיף אותה להזמנה", "אוסיף אותו להזמנה",
    "כתבו תוסיף", "add it",
    "¿quieres que lo añada", "añadir a tu pedido", "ajouter à votre commande", "هل أضيف", "добавить в заказ",
    "should i add", "add this to your order", "add these to your order", "shall i add", "go ahead and add",
    "אוסיף לך", "מוסיף לך", "להוסיף לך", "confirm and add",
  ].some((needle) => value.includes(needle))) return true;
  return /(?:אוסיף|להוסיף|תוסיף\w*)[\s\S]{0,48}הזמנה/u.test(value)
    || /תרצ[והיי][\s\S]{0,24}(?:אוסיף|להוסיף)/u.test(value)
    || /(?:add|put)[\s\S]{0,40}\border\b/u.test(value);
}

export function isOrderConfirmationReply(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  if (/^(?:oui|sí|نعم|да)[.!]*$/u.test(value)) return true;
  if (/(^|[\s,.!?])(כן|בטח|מאשר|מאשרת|מאשרים|לאשר|נכון|בסדר|סבבה|יופי|אוקיי|ok|okay|yes|sure|yep|confirm)(\s|$|[!.?])/u.test(value)) return true;
  if (/(רוצה גם|רוצים גם|גם וגם|את שניהם|\bboth\b)/u.test(value)) return true;
  return /(תוסיף|תוסיפי|תוסיפו|קדימה|יאללה)/u.test(value);
}

export function isPendingOrderConfirmation(context, guestText) {
  const assistant = latestAssistantMessage(context);
  if (!assistant?.content) return false;
  if (assistantAskedToSubmitOrder(assistant.content)) return false;
  return assistantAskedToConfirmOrder(assistant.content) && isOrderConfirmationReply(guestText);
}

export function isPendingOrderSubmit(context, guestText) {
  const assistant = latestAssistantMessage(context);
  if (!assistant?.content) return false;
  return assistantAskedToSubmitOrder(assistant.content) && isOrderConfirmationReply(guestText);
}

function guestMessageLooksLikeAddAuthorization(value) {
  return /(?:תוסיף|תוסיפי|תוסיפו|אקח|ניקח|תביא|תזמין|להזמין|להוסיף|רוצה להזמין|רוצים להזמין|add it|add this|add the|i(?:'|’)ll have|we(?:'|’)ll have|i want to order|we want to order)/u.test(value);
}

function authorizedAddQuantity(context) {
  const messages = asArray(context?.recentMessages);
  let sawAssistant = false;
  let guestLooks = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!sawAssistant && message.role === "ASSISTANT") {
      sawAssistant = true;
      continue;
    }
    if (!sawAssistant) continue;
    if (message.role === "GUEST") {
      guestLooks += 1;
      const value = normalizeMenuText(message.content);
      if (uncertainOrder(message.content)) return null;
      const command = englishAddCommand(value);
      if (command) return command.quantity ?? 1;
      if (guestMessageLooksLikeAddAuthorization(value)) {
        const target = value.replace(/^(?:תוסיפ[יו]?ו?|תוסיף|אקח|ניקח|תביא|תזמין|i'll have|we'll have)\s+(?:(?:לי|לנו|את)\s+)*/u, "");
        return splitDishCount(target).quantity ?? 1;
      }
      // "המבורגר" after "which one?" is a dish pick — keep looking for "רוצה להזמין".
      if (guestLooks < 2 && value.split(/\s+/).filter(Boolean).length <= 4) continue;
      return null;
    }
  }
  return null;
}

/** Guest picked a required modifier after they already said add/I'll take it. */
export function isModifierFollowUpAfterExplicitAdd(context, guestText) {
  return isModifierFollowUpSelection(context, guestText) && authorizedAddQuantity(context) != null;
}

export function pendingMenuItemSearchQueries(context) {
  const messages = asArray(context.recentMessages);
  let assistantMessage = null;
  const guestBeforeAssistant = [];

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!assistantMessage && message.role === "ASSISTANT") {
      assistantMessage = message;
      continue;
    }
    if (assistantMessage && message.role === "GUEST") {
      guestBeforeAssistant.unshift(String(message.content ?? ""));
      continue;
    }
    if (assistantMessage && message.role === "ASSISTANT" && message.id !== assistantMessage.id) break;
  }

  const queries = [];
  const focusName = String(context?.session?.conversationFocus?.primaryMenuItemName ?? "").trim();
  if (focusName) queries.push(focusName);
  if (guestBeforeAssistant.length) queries.push(guestBeforeAssistant.join(" "));
  if (assistantMessage?.content) {
    const text = String(assistantMessage.content);
    const beforeOptions = text.split(/האפשרויות|options/i)[0] ?? text;
    queries.push(beforeOptions.replace(/\?[\s\S]*$/u, "").trim());
  }
  return queries.map((query) => query.trim()).filter(Boolean);
}

/** Prefer the session focus item when resolving a side/modifier answer. */
function resolvePendingMenuItem(context, catalog) {
  const focusId = String(context?.session?.conversationFocus?.primaryMenuItemId ?? "").trim();
  if (focusId) {
    const focused = catalog.find((item) => String(item.id) === focusId && item.available !== false);
    if (focused) return focused;
  }
  let bestItem = null;
  let bestScore = 0;
  for (const query of pendingMenuItemSearchQueries(context)) {
    for (const { item, score } of rankMenuItems(query, catalog, { maxResults: 3 })) {
      if (score > bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }
  }
  return bestScore > 0 ? bestItem : null;
}

export function matchModifierOption(guestText, modifierGroups) {
  const value = normalizeMenuText(guestText);
  if (!value) return null;

  const candidates = [];
  for (const group of asArray(modifierGroups)) {
    for (const option of asArray(group.options)) {
      if (option.available !== false) candidates.push({ group, option });
    }
  }

  for (const candidate of candidates) {
    if (localizedNameValues(candidate.option.localizedNames).some(name => normalizeMenuText(name) === value)) return candidate;
    const name = normalizeMenuText(candidate.option.name);
    if (name === value || name.includes(value) || value.includes(name)) return candidate;
  }

  const guestTokens = tokens(guestText).filter((token) => !MODIFIER_STOP_WORDS.has(token));
  let best = null;
  let bestScore = 0;
  for (const candidate of candidates) {
    const optionTokens = tokens(candidate.option.name);
    let score = 0;
    for (const guestToken of guestTokens) {
      if (optionTokens.some((optionToken) => optionToken.includes(guestToken) || guestToken.includes(optionToken))) {
        score += guestToken.length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return bestScore > 0 ? best : null;
}

function requiredModifiersMissing(modifierGroups, selectedIds) {
  const selected = new Set(asArray(selectedIds).map(String));
  return asArray(modifierGroups).filter((group) => {
    const min = Number(group?.minSelections ?? 0);
    const required = group?.required === true || min > 0;
    if (!required) return false;
    const chosen = asArray(group.options).filter((option) => selected.has(String(option.id)));
    return chosen.length < Math.max(1, min);
  });
}

/**
 * After "I'll take the steak" + a doneness/side answer, complete ADD_ITEM
 * with the matched canonical modifier. Do not invent free-text kitchen notes.
 */
export function buildResolvedModifierAddResult(context, prefetch) {
  if (prefetch?.kind !== "MODIFIER_FOLLOW_UP" || !prefetch.matchedModifierOptionId) return null;
  const guestText = String(anchorMessage(context)?.content ?? "").trim();
  const quantity = authorizedAddQuantity(context);
  if (!isModifierFollowUpSelection(context, guestText) || quantity == null || quantity < 1 || quantity > 20) return null;
  const item = prefetch.menuDetail?.item;
  const menuItemId = String(item?.menuItemId ?? prefetch.pendingMenuItemId ?? "").trim();
  const evidenceId = String(prefetch.menuDetail?.evidenceId ?? "").trim();
  const anchorId = String(context?.turn?.anchorMessageId ?? "").trim();
  if (!item || !menuItemId || !evidenceId || !anchorId || item.available === false) return null;
  if (requiredModifiersMissing(item.modifierGroups, [prefetch.matchedModifierOptionId]).length) return null;

  const language = String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
  const name = menuDisplayName(item.name ?? prefetch.pendingMenuItemName, item.localizedNames, language) || (language.startsWith("he") ? "המנה" : "the dish");
  const optionName = String(prefetch.matchedModifierOptionName ?? "").trim();
  const reply = language.startsWith("ru")
    ? `Добавил ${name}${optionName ? ` (${optionName})` : ""} в заказ.`
    : language.startsWith("en")
      ? `I've added ${name}${optionName ? ` (${optionName})` : ""} to your order.`
      : `בשמחה, הוספתי את ${name}${optionName ? ` (${optionName})` : ""} להזמנה.`;

  return {
    reply,
    intent: "ADD_ITEM",
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: [evidenceId],
    actions: [{
      type: "ADD_ITEM",
      menuItemId,
      quantity,
      modifierOptionIds: [String(prefetch.matchedModifierOptionId)],
      specialInstructions: "",
      authorizationMessageId: anchorId,
    }],
    summaryPatch: {},
  };
}

/** When the guest answered a side but has not yet said "add it", keep the thread. */
export function buildResolvedModifierConfirmResult(context, prefetch) {
  if (prefetch?.kind !== "MODIFIER_FOLLOW_UP" || !prefetch.matchedModifierOptionId) return null;
  const guestText = String(anchorMessage(context)?.content ?? "").trim();
  if (!isModifierFollowUpSelection(context, guestText)) return null;
  if (isModifierFollowUpAfterExplicitAdd(context, guestText)) return null;
  const item = prefetch.menuDetail?.item;
  const evidenceId = String(prefetch.menuDetail?.evidenceId ?? "").trim();
  if (!item || !evidenceId || item.available === false) return null;

  const language = String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
  const name = menuDisplayName(item.name ?? prefetch.pendingMenuItemName, item.localizedNames, language) || (language.startsWith("he") ? "המנה" : "the dish");
  const optionName = String(prefetch.matchedModifierOptionName ?? "").trim();
  const reply = language.startsWith("ru")
    ? `Запомнил: ${name}${optionName ? ` с ${optionName}` : ""}. Добавить в заказ? Скажите «да» или «добавьте».`
    : language.startsWith("en")
      ? `Got it — ${name}${optionName ? ` with ${optionName}` : ""}. If you'd like me to add this to your order, say yes or add it.`
      : `בשמחה. ${name}${optionName ? ` עם ${optionName}` : ""}. אם תרצו שאוסיף את זה להזמנה, תגידו כן או כתבו תוסיף.`;

  return {
    reply,
    intent: "OTHER",
    requiresClarification: true,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: [evidenceId],
    actions: [{ type: "NOOP" }],
    summaryPatch: {},
  };
}

/** Guest answered the side question, but the choice did not match a canonical option — re-ask locally. */
export function buildResolvedModifierClarifyResult(context, prefetch) {
  if (prefetch?.kind !== "MODIFIER_FOLLOW_UP" || prefetch.matchedModifierOptionId) return null;
  const guestText = String(anchorMessage(context)?.content ?? "").trim();
  if (!isModifierFollowUpSelection(context, guestText)) return null;
  const item = prefetch.menuDetail?.item;
  const evidenceId = String(prefetch.menuDetail?.evidenceId ?? "").trim();
  if (!item || !evidenceId || item.available === false) return null;

  const options = asArray(item.modifierGroups)
    .flatMap((group) => asArray(group.options).filter((option) => option?.available !== false).map((option) => String(option.name ?? "").trim()))
    .filter(Boolean);
  if (!options.length) return null;

  const language = String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
  const name = menuDisplayName(item.name ?? prefetch.pendingMenuItemName, item.localizedNames, language) || (language.startsWith("he") ? "המנה" : "the dish");
  const listed = options.join(language.startsWith("he") ? ", " : ", ");
  const reply = language.startsWith("ru")
    ? `Для ${name} можно выбрать: ${listed}. Какой вариант вам подходит?`
    : language.startsWith("en")
      ? `For ${name} you can choose: ${listed}. Which one would you like?`
      : `לצד ${name} אפשר לבחור: ${listed}. איזו אפשרות תרצו?`;

  return {
    reply,
    intent: "OTHER",
    requiresClarification: true,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: [evidenceId],
    actions: [{ type: "NOOP" }],
    summaryPatch: {},
    _safetyIntervention: "SERVER_RESOLVED_MODIFIER_CLARIFY",
  };
}

export async function prefetchModifierFollowUp(context, { execute, getCatalog }) {
  const anchor = anchorMessage(context);
  const guestText = String(anchor?.content ?? "").trim();
  if (!isModifierFollowUpSelection(context, guestText)) return null;

  const catalog = await getCatalog();
  const bestItem = resolvePendingMenuItem(context, catalog);
  if (!bestItem) return null;

  const menuDetail = await execute("get_menu_item", { menuItemId: bestItem.id });
  if (!menuDetail?.found || !menuDetail.item) return null;

  const matched = matchModifierOption(guestText, menuDetail.item.modifierGroups);
  return {
    kind: "MODIFIER_FOLLOW_UP",
    pendingMenuItemId: bestItem.id,
    pendingMenuItemName: bestItem.name,
    menuDetail,
    matchedModifierOptionId: matched?.option?.id ?? null,
    matchedModifierOptionName: matched?.option?.name ?? null,
    matchedModifierGroupName: matched?.group?.name ?? null,
  };
}
