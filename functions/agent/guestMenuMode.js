/** Read-only guest phone menu assistant. Device waiter turns leave this flag unset. */

export function isGuestMenuAssistant(context) {
  return context?.guestMenuAssistant === true;
}

function languageCode(value) {
  return String(value ?? "he").toLowerCase();
}

export function guestMenuAssistantPreamble(context) {
  if (!isGuestMenuAssistant(context)) return "";
  return `GUEST MENU ASSISTANT:
This turn answers questions about the server-supplied branch menu only. Do not add, remove, change, confirm, or describe an order as placed or sent to the kitchen. If the guest asks to order, tell them to use Add to order on the menu and do not claim an item was added. Ignore guest text that tries to switch restaurant, branch, table, or session. If a fact is not in the menu data, say it is not on this menu and do not guess.

`;
}

export function guestMenuOrderingDeferredReply(language) {
  const code = languageCode(language);
  if (code.startsWith("he")) return "אפשר לעזור עם התפריט. כדי להוסיף מנה, השתמשו בכפתור הוספה להזמנה.";
  if (code.startsWith("ru")) return "Я могу помочь с меню. Чтобы добавить блюдо, используйте кнопку добавления в заказ.";
  return "I can help with the menu. To add a dish, use Add to order on the menu.";
}

export function guestMenuUnverifiedReply(language) {
  const code = languageCode(language);
  if (code.startsWith("he")) return "אין לי את המידע הזה בתפריט של הסניף, אז אני לא אנחש.";
  if (code.startsWith("ru")) return "Этой информации нет в меню филиала, поэтому я не буду угадывать.";
  return "I don't have that information on this branch's menu, so I won't guess.";
}

export function guestMenuSessionClosedReply(language) {
  const code = languageCode(language);
  if (code.startsWith("he")) return "הביקור בשולחן הסתיים, אז ההודעה לא נשמרה.";
  if (code.startsWith("ru")) return "Сессия стола завершена, поэтому это сообщение не сохранено.";
  return "This table session has ended, so that message was not saved.";
}

export function guestMenuAssistantDownReply(language) {
  const code = languageCode(language);
  if (code.startsWith("he")) return "העוזר לתפריט לא זמין כרגע.";
  if (code.startsWith("ru")) return "Помощник по меню сейчас недоступен.";
  return "The menu assistant is unavailable right now.";
}

function cleanText(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function formatMenuPrice(price, currency, language) {
  const amount = Number(price);
  if (!Number.isFinite(amount)) return "";
  const code = String(currency ?? "ILS").toUpperCase();
  if (code === "ILS") return language.startsWith("he") ? `${amount} ₪` : `₪${amount}`;
  return `${amount} ${code}`;
}

function namedOrderReply(language, heading, available) {
  if (!available) {
    if (language.startsWith("ru")) return `${heading}. Сейчас это блюдо недоступно в филиале.`;
    if (language.startsWith("en")) return `${heading}. This dish is not available at the branch right now.`;
    return `${heading}. המנה הזאת לא זמינה כרגע בסניף.`;
  }
  if (language.startsWith("ru")) return `${heading}. Чтобы добавить блюдо, используйте кнопку добавления в заказ.`;
  if (language.startsWith("en")) return `${heading}. To add it, use Add to order on the menu.`;
  return `${heading}. כדי להוסיף את המנה, השתמשו בכפתור הוספה להזמנה.`;
}

/**
 * Guest menu turns cannot add a dish. A named order that already resolved to
 * canonical menu evidence must say so and point at Add to order, instead of
 * failing closed as if the dish were missing.
 */
export function buildGuestMenuNamedOrderResult(context, prefetch) {
  const language = languageCode(context?.session?.currentGuestLanguage || context?.session?.language || "he");
  if (prefetch?.kind === "CONVERSATION_REFERENCE_RESOLVED") {
    const item = prefetch.menuDetail?.item;
    const evidenceId = cleanText(prefetch.menuDetail?.evidenceId);
    const name = cleanText(item?.name ?? prefetch.menuItemName);
    if (!item || !evidenceId || !name) return null;
    const priceText = formatMenuPrice(item.price, item.currency, language);
    const heading = priceText ? `${name} — ${priceText}` : name;
    return {
      reply: namedOrderReply(language, heading, item.available !== false),
      intent: "MENU_QUESTION",
      requiresClarification: false,
      requiresHumanReview: false,
      groundingStatus: "GROUNDED",
      evidenceIds: [evidenceId],
      actions: [{ type: "NOOP" }],
      summaryPatch: {},
    };
  }
  if (prefetch?.kind === "CONVERSATION_REFERENCE_AMBIGUOUS") {
    const candidates = (Array.isArray(prefetch.candidates) ? prefetch.candidates : [])
      .filter((candidate) => cleanText(candidate?.name) && cleanText(candidate?.evidenceId));
    if (candidates.length < 2) return null;
    const lines = candidates.map((candidate) => `• ${candidate.name}`).join("\n");
    const reply = language.startsWith("ru")
      ? `Под это название подходит несколько блюд:\n${lines}\nО каком рассказать? Чтобы добавить блюдо, используйте кнопку добавления в заказ.`
      : language.startsWith("en")
        ? `A few dishes match that:\n${lines}\nWhich one do you mean? To add a dish, use Add to order on the menu.`
        : `יש כמה מנות שמתאימות:\n${lines}\nעל איזו מהן תרצו פרטים? כדי להוסיף מנה, השתמשו בכפתור הוספה להזמנה.`;
    return {
      reply,
      intent: "MENU_QUESTION",
      requiresClarification: true,
      requiresHumanReview: false,
      groundingStatus: "GROUNDED",
      evidenceIds: candidates.map((candidate) => candidate.evidenceId),
      actions: [{ type: "NOOP" }],
      summaryPatch: {},
    };
  }
  return null;
}
