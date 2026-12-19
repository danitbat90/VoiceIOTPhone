import { normalizeMenuText } from "./menuSearch.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function cleanString(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function guestAnchorText(context) {
  return String(
    context?.turn?.anchorText
    ?? asArray(context?.recentMessages).find((message) => message.id === context?.turn?.anchorMessageId)?.content
    ?? "",
  ).trim();
}

function guestLanguage(context) {
  return String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
}

function currencySuffix(currency) {
  const code = String(currency ?? "ILS").toUpperCase();
  if (code === "ILS") return "₪";
  if (code === "USD") return "$";
  if (code === "EUR") return "€";
  return code;
}

function formatMoney(amount, currency) {
  const value = Number(amount);
  const shown = Number.isFinite(value) ? String(value) : "0";
  return `${shown} ${currencySuffix(currency)}`;
}

function looksLikeOrderQuestion(text) {
  const value = normalizeMenuText(text);
  return /[?]/.test(String(text ?? ""))
    || /(?:איפה|למה|מדוע|why|where|how come|רשמת|כתבת)/u.test(value);
}

/** Guest asked to see/review the current order, not a menu fact. */
export function isOrderReviewRequest(text) {
  const value = normalizeMenuText(text);
  if (!value || isDuplicateQuantityComplaint(value) || isKitchenSendRequest(value)) return false;
  return [
    "my order", "the order", "what did i order", "order total", "subtotal", "confirm the order",
    "review the order", "go over the order", "show the order", "current order",
    "ההזמנה", "הזמנה שלי", "מה הזמנתי", "סך ההזמנה", "סה\"כ", "אישור ההזמנה",
    "לעבור על ההזמנה", "לעבור על הזמנה", "סיכום הזמנה", "מה בהזמנה",
    "мой заказ", "что я заказ", "итог заказа", "подтвердить заказ",
    "mi pedido", "mon panier", "ma commande", "طلبي",
  ].some((needle) => value.includes(needle));
}

export function isFinishedOrderingRequest(text) {
  const value = normalizeMenuText(text);
  if (!value || looksLikeOrderQuestion(text) || isDuplicateQuantityComplaint(value)) return false;
  return /(?:^|[\s,.!?])(?:סיימתי|סיימנו|זהו|זה הכל|נגמר)(?:\s|$|[.!?])/u.test(value)
    || /(?:\bi(?:'|’)m done\b|\bi am done\b|\bwe(?:'|’)re done\b|\bwe are done\b|\bthat(?:'|’)s all\b|\bthat is all\b|\bthat(?:'|’)s it\b|\bthat is it\b)/u.test(value)
    || /(?:^|[\s,.!?])(?:готово|закончил|закончили)(?:\s|$|[.!?])/u.test(value)
    || /^(?:es todo|eso es todo|c['’]est tout|انتهيت|هذا كل شيء)[.!]*$/u.test(value);
}

export function isKitchenSendRequest(text) {
  const value = normalizeMenuText(text);
  if (!value || looksLikeOrderQuestion(text) || isDuplicateQuantityComplaint(value)) return false;
  if (isFinishedOrderingRequest(text)) return true;
  return /(?:^|[\s,.!?])(?:שלח|תשלח|תשלחו|לשלוח|הגש|תגיש|תגישי|להגיש)(?:\s|$|[.!?])/u.test(value)
    || /(?:כן\s+הגש|אפשר להגיש|להגיש את ההזמנה|הגש למטבח)/u.test(value)
    || /(?:confirm(?:\s+the)?\s+order|send(?:\s+it)?\s+to\s+(?:the\s+)?kitchen|place the order|submit the order)\b/u.test(value)
    || /(?:подтверд\w*\s+заказ)/u.test(value);
}

export function isDuplicateQuantityComplaint(text) {
  const value = normalizeMenuText(text);
  if (!value) return false;
  return /(?:למה יש שניים|יש שניים|הוספת עוד|רק אחד|רק אחת|תוריד אחד|הסר אחד|למה הוספת)/u.test(value)
    || /(?:רק\s+[\p{L}\p{N}\s'-]{1,50}\s+(?:אחד|אחת))/u.test(value)
    || /(?:why (?:are there )?two|only (?:want|wanted|need|needed)?\s*one|you added (?:another|two)|duplicate)/u.test(value);
}

function stationNames(items) {
  const names = [];
  const seen = new Set();
  for (const line of asArray(items)) {
    const name = cleanString(line?.stationName);
    if (!name) continue;
    const key = name.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

function hebrewDestination(name) {
  return name.startsWith("ל") ? name : `ל${name}`;
}

/** Where these lines actually go: each dish's preparation station, not a blanket kitchen. */
export function orderDestinationPhrase(language, items) {
  const names = stationNames(items);
  if (!names.length) {
    if (language.startsWith("ru")) return "заказ";
    if (language.startsWith("en")) return "the order";
    return "את ההזמנה";
  }
  if (language.startsWith("he")) return names.map(hebrewDestination).join(" ו");
  if (language.startsWith("ru")) return names.join(" и ");
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function sendInvite(language, items) {
  const destination = orderDestinationPhrase(language, items);
  if (language.startsWith("ru")) {
    return namesHaveStation(items)
      ? `Когда будете готовы отправить на ${destination} — скажите отправить или подтвердить.`
      : "Когда будете готовы отправить заказ — скажите отправить или подтвердить.";
  }
  if (language.startsWith("en")) {
    return namesHaveStation(items)
      ? `When you want to send this to ${destination}, say send or confirm.`
      : "When you want to send the order, say send or confirm.";
  }
  return `כשתרצו לשלוח ${destination} — תגידו לשלוח או לאשר.`;
}

function namesHaveStation(items) {
  return stationNames(items).length > 0;
}

const timingLabels = {
  NOW: { en: "Now", he: "עכשיו", ru: "Сейчас", fr: "Maintenant", es: "Ahora", ar: "الآن" },
  WITH_STARTERS: { en: "With starters", he: "עם הראשונות", ru: "С закусками", fr: "Avec les entrées", es: "Con los entrantes", ar: "مع المقبلات" },
  WITH_MAINS: { en: "With mains", he: "עם העיקריות", ru: "С основными блюдами", fr: "Avec les plats principaux", es: "Con los platos principales", ar: "مع الأطباق الرئيسية" },
};

const reviewCopy = {
  fr: { empty: "Votre panier est vide.", title: "Votre commande", total: "Total", ask: "Dites « oui » pour confirmer l’envoi.", sent: "Commande confirmée" },
  es: { empty: "Tu cesta está vacía.", title: "Tu pedido", total: "Total", ask: "Di «sí» para confirmar el envío.", sent: "Pedido confirmado" },
  ar: { empty: "السلة فارغة.", title: "طلبكم", total: "المجموع", ask: "يمكن تأكيد الإرسال بقول «نعم».", sent: "تم تأكيد الطلب" },
};

/** Canonical unsent-cart read-back used by review and submit staging. */
export function formatOrderDraftListing(language, order, { askKitchenConfirm = true } = {}) {
  const items = asArray(order?.items).filter((line) => Number(line?.quantity ?? 0) > 0);
  const currency = cleanString(order?.currency) || "ILS";
  const subtotal = Number(order?.subtotal ?? 0);
  const copy = reviewCopy[language];
  if (!order || !items.length) {
    if (copy) return copy.empty;
    if (language.startsWith("ru")) return "В заказе пока ничего нет. Скажите, что добавить из меню.";
    if (language.startsWith("en")) return "There is nothing on the order yet. Tell me what you'd like from the menu.";
    return "עדיין אין פריטים בהזמנה. תרצו לבחור משהו מהתפריט?";
  }
  const lines = items.map((line) => {
    const name = cleanString(line.guestName) || cleanString(line.name) || (language.startsWith("he") ? "מנה" : "item");
    const quantity = Math.max(1, Number(line.quantity ?? 1));
    const modifiers = asArray(line.modifiers).map((modifier) => cleanString(modifier?.name)).filter(Boolean);
    const extras = modifiers.length ? ` (${modifiers.join(", ")})` : "";
    const total = formatMoney(line.lineTotal ?? line.unitPrice, currency);
    const timing = timingLabels[line.drinkTiming]?.[language];
    return `• ${name}${extras} × ${quantity} — ${total}${timing ? ` · ${timing}` : ""}`;
  });
  const totalLine = formatMoney(subtotal, currency);
  if (copy) return `${copy.title}:\n${lines.join("\n")}\n${copy.total}: ${totalLine}.${askKitchenConfirm ? ` ${copy.ask}` : ""}`;
  const invite = sendInvite(language, items);
  if (language.startsWith("ru")) {
    return askKitchenConfirm
      ? `Сейчас в заказе:\n${lines.join("\n")}\nИтого ${totalLine}. Можно добавить или изменить блюда. ${invite}`
      : `Сейчас в заказе:\n${lines.join("\n")}\nИтого ${totalLine}.`;
  }
  if (language.startsWith("en")) {
    return askKitchenConfirm
      ? `Here's the current order:\n${lines.join("\n")}\nTotal ${totalLine}. You can add or change items. ${invite}`
      : `Here's the current order:\n${lines.join("\n")}\nTotal ${totalLine}.`;
  }
  return askKitchenConfirm
    ? `בהזמנה כרגע:\n${lines.join("\n")}\nסה״כ ${totalLine}. אפשר להוסיף או לשנות מנות. ${invite}`
    : `בהזמנה כרגע:\n${lines.join("\n")}\nסה״כ ${totalLine}.`;
}

/**
 * When the guest asks to review the current draft, list canonical lines
 * without another model hop. Gemini lite often answers from memory and
 * safety then fail-closes for missing order evidence.
 */
export function buildResolvedOrderReviewResult(context, prefetch) {
  if (prefetch?.kind !== "ORDER_DRAFT_PREFETCHED") return null;
  if (!isOrderReviewRequest(guestAnchorText(context))) return null;
  const evidenceId = cleanString(prefetch.evidenceId);
  if (!evidenceId) return null;

  const language = guestLanguage(context);
  const order = prefetch.order && typeof prefetch.order === "object" ? prefetch.order : null;
  const items = asArray(order?.items).filter((line) => Number(line?.quantity ?? 0) > 0);
  const reply = formatOrderDraftListing(language, order, { askKitchenConfirm: true });

  // Stage non-empty reviews so "מאשרת" / "כן" after "תגידו לשלוח או לאשר" can CONFIRM next.
  const stageForKitchen = Boolean(order && items.length);
  return {
    reply,
    intent: "ORDER_REVIEW",
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: [evidenceId],
    actions: stageForKitchen ? [{ type: "REQUEST_ORDER_CONFIRMATION" }] : [{ type: "NOOP" }],
    summaryPatch: {},
  };
}

function lineSignature(line) {
  const modifiers = asArray(line?.modifiers).map((modifier) => String(modifier?.optionId ?? modifier?.id ?? modifier?.name ?? "")).sort().join(",");
  return `${String(line?.menuItemId ?? "")}::${modifiers}`;
}

export function buildResolvedOrderCorrectionResult(context, prefetch) {
  if (prefetch?.kind !== "ORDER_DRAFT_PREFETCHED") return null;
  if (!isDuplicateQuantityComplaint(guestAnchorText(context))) return null;
  const evidenceId = cleanString(prefetch.evidenceId);
  const anchorId = cleanString(context?.turn?.anchorMessageId);
  const items = asArray(prefetch.order?.items).filter((line) => Number(line?.quantity ?? 0) > 0);
  if (!evidenceId || !anchorId || !items.length) return null;

  const grouped = new Map();
  for (const line of items) {
    const key = lineSignature(line);
    const bucket = grouped.get(key) ?? [];
    bucket.push(line);
    grouped.set(key, bucket);
  }

  const candidates = [];
  for (const lines of grouped.values()) {
    const extraLine = lines.length > 1 ? lines[lines.length - 1] : null;
    if (extraLine) {
      candidates.push({
        action: { type: "REMOVE_ITEM", lineId: String(extraLine.lineId), authorizationMessageId: anchorId },
        name: cleanString(extraLine.name) || "",
      });
      continue;
    }
    const overQty = lines.find((line) => Number(line.quantity ?? 0) > 1);
    if (overQty) {
      candidates.push({
        action: { type: "UPDATE_QUANTITY", lineId: String(overQty.lineId), quantity: 1, authorizationMessageId: anchorId },
        name: cleanString(overQty.name) || "",
      });
    }
  }
  if (!candidates.length) return null;

  const language = guestLanguage(context);
  const normalizedGuest = normalizeMenuText(guestAnchorText(context));
  const named = candidates.filter((candidate) => candidate.name && normalizeMenuText(candidate.name)
    .split(/\s+/u)
    .some((token) => token.length >= 3 && normalizedGuest.includes(token)));
  const eligible = named.length ? named : candidates;
  if (eligible.length !== 1) {
    const names = [...new Set(eligible.map((candidate) => candidate.name).filter(Boolean))];
    const choices = names.join(language.startsWith("he") ? " או " : language.startsWith("ru") ? " или " : " or ");
    const reply = language.startsWith("ru")
      ? `Уточните, у какого блюда убрать дубликат: ${choices}?`
      : language.startsWith("en")
        ? `Which duplicate should I correct: ${choices}?`
        : `איזה פריט כפול לתקן: ${choices}?`;
    return {
      reply,
      intent: "ORDER_REVIEW",
      requiresClarification: true,
      requiresHumanReview: false,
      groundingStatus: "NEEDS_CLARIFICATION",
      evidenceIds: [evidenceId],
      actions: [{ type: "NOOP" }],
      summaryPatch: {},
    };
  }
  const { action, name } = eligible[0];
  const dish = name || (language.startsWith("he") ? "המנה" : "the dish");
  const reply = language.startsWith("ru")
    ? `Оставил один ${dish}, как вы просили.`
    : language.startsWith("en")
      ? `I kept just one ${dish}, as you asked.`
      : `הסרתי את העותק הנוסף. נשאר ${dish} אחד, כמו שביקשת.`;

  return {
    reply,
    intent: action.type === "UPDATE_QUANTITY" ? "CHANGE_ITEM" : "REMOVE_ITEM",
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: [evidenceId],
    actions: [action],
    summaryPatch: {},
  };
}

export function buildResolvedOrderSubmitResult(context, prefetch, { pendingSubmit = false } = {}) {
  if (prefetch?.kind !== "ORDER_DRAFT_PREFETCHED") return null;
  const guestText = guestAnchorText(context);
  if (!pendingSubmit && !isKitchenSendRequest(guestText)) return null;
  const evidenceId = cleanString(prefetch.evidenceId);
  const anchorId = cleanString(context?.turn?.anchorMessageId);
  const order = prefetch.order && typeof prefetch.order === "object" ? prefetch.order : null;
  const items = asArray(order?.items).filter((line) => Number(line?.quantity ?? 0) > 0);
  if (!evidenceId || !anchorId || !items.length) return null;

  const language = guestLanguage(context);
  const names = items.map((line) => cleanString(line.guestName || line.name)).filter(Boolean).join(", ");
  const copy = reviewCopy[language];
  const destination = orderDestinationPhrase(language, items);
  const namedStation = stationNames(items).length > 0;
  const status = String(order.status ?? "DRAFT");

  // Guest already said yes/מאשרת after a send invite, or draft is staged.
  if (status === "PENDING_CONFIRMATION" || pendingSubmit) {
    const reply = copy ? `${copy.sent}: ${names}.` : language.startsWith("ru")
      ? (namedStation
        ? `Подтверждаю заказ: ${names}. Отправляю на ${destination}.`
        : `Подтверждаю заказ: ${names}. Отправляю заказ.`)
      : language.startsWith("en")
        ? (namedStation
          ? `Confirming ${names}. Sending this to ${destination}.`
          : `Confirming ${names}. Sending the order.`)
        : `מאשר/ת את ההזמנה (${names}) ושולח/ת ${destination}.`;
    const actions = status === "PENDING_CONFIRMATION"
      ? [{ type: "CONFIRM_ORDER", authorizationMessageId: anchorId }]
      : [
        { type: "REQUEST_ORDER_CONFIRMATION" },
        { type: "CONFIRM_ORDER", authorizationMessageId: anchorId },
      ];
    return {
      reply,
      intent: "CONFIRM_ORDER",
      requiresClarification: false,
      requiresHumanReview: false,
      groundingStatus: "GROUNDED",
      evidenceIds: [evidenceId],
      actions,
      summaryPatch: {},
    };
  }

  // "סיימתי" / send-to-kitchen must read every line back — never a nameless placeholder.
  const listing = formatOrderDraftListing(language, order, { askKitchenConfirm: false });
  const confirmAsk = copy?.ask ?? (language.startsWith("ru")
    ? (namedStation
      ? `Если всё верно, скажите да, чтобы отправить на ${destination}.`
      : "Если всё верно, скажите да, чтобы отправить заказ.")
    : language.startsWith("en")
      ? (namedStation
        ? `If this looks right, say yes to send it to ${destination}.`
        : "If this looks right, say yes to send the order.")
      : `אם זה מדויק, תגידו כן כדי לשלוח ${destination}.`);
  return {
    reply: `${listing}\n${confirmAsk}`,
    intent: "ORDER_REVIEW",
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: [evidenceId],
    actions: [{ type: "REQUEST_ORDER_CONFIRMATION" }],
    summaryPatch: {},
  };
}
