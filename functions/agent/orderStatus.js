import { guestLanguageCode, languageBaseCode, menuDisplayName } from "./menuNames.js";
import { isDuplicateQuantityComplaint, isKitchenSendRequest, isOrderReviewRequest } from "./orderReview.js";

export const ORDER_STATUS_TOOL = "get_submitted_order_status";
export const ORDER_STATUS_EVIDENCE_ID = "order:submitted-status";
export const ORDER_STATUS_PREFETCH = "ORDER_STATUS_PREFETCHED";
const LOOKUP_TIMEOUT_MS = 5000;

export const ORDER_STATUS_TOOL_DESCRIPTION = "Fetch the verified status of dishes this guest has already sent on the current visit, including shared dishes they take part in. Use when the guest asks where their order is, whether it was sent, or whether it is ready or served. This tool takes no arguments and cannot change the order.";

export const ORDER_STATUS_TOOL_DEFINITION = {
  type: "function",
  name: ORDER_STATUS_TOOL,
  description: ORDER_STATUS_TOOL_DESCRIPTION,
  strict: true,
  parameters: { type: "object", additionalProperties: false, properties: {}, required: [] },
};

export const ORDER_STATUS_GUIDANCE = `SUBMITTED ORDER STATUS: When the guest asks about dishes already sent (where is my order, is my food ready, was it sent, order status), call ${ORDER_STATUS_TOOL} and answer only from that result. get_order_draft shows only the unsent cart and never proves that a dish was or was not sent. Report each dish by name and quantity with its returned status: SENT, WAITING_FOR_APPROVAL (awaiting staff approval), READY or SERVED. Distinguish ready dishes from dishes still being prepared. Never guess, estimate a time, or reuse an earlier status. If verified=false or the lookup fails, say you cannot verify the order status right now. If verified=true and there are no items, say no dishes have been sent yet.`;

const COPY = {
  en: {
    title: "Here is where your order stands:",
    SENT: "sent", WAITING_FOR_APPROVAL: "waiting for staff approval", READY: "ready", SERVED: "served",
    starter: "comes with the starters", main: "comes with the mains",
    shared: "shared", remake: "remake",
    UNDECIDED: "charge not decided yet", FREE_REMAKE: "remake is free", CHARGED_AGAIN: "remake is charged", NOT_CHARGED: "no charge for this dish",
    rejected: "Not approved by staff, so not sent", cancelled: "Cancelled",
    unverified: "I cannot verify the status of",
    empty: "You have no sent dishes on this visit yet.",
    failed: "I cannot verify your order status right now. Please try again in a moment or ask the staff.",
    cart: "Your cart still has items that have not been sent.",
  },
  he: {
    title: "זה המצב של ההזמנה שלכם:",
    SENT: "נשלח", WAITING_FOR_APPROVAL: "ממתין שהצוות יאשר", READY: "מוכן", SERVED: "הוגש",
    starter: "יגיע עם הראשונות", main: "יגיע עם העיקריות",
    shared: "משותף", remake: "הכנה מחדש",
    UNDECIDED: "החיוב טרם נקבע", FREE_REMAKE: "ההכנה מחדש ללא תשלום", CHARGED_AGAIN: "ההכנה מחדש בתשלום", NOT_CHARGED: "אין חיוב על המנה",
    rejected: "לא אושר על ידי הצוות ולכן לא נשלח", cancelled: "בוטל",
    unverified: "אין לי אפשרות לאמת את המצב של",
    empty: "עדיין לא נשלחו מנות עבורכם בביקור הזה.",
    failed: "אין לי אפשרות לאמת כרגע את מצב ההזמנה. נסו שוב בעוד רגע או פנו לצוות.",
    cart: "בעגלה עדיין יש פריטים שלא נשלחו.",
  },
  ru: {
    title: "Вот статус вашего заказа:",
    SENT: "отправлено", WAITING_FOR_APPROVAL: "ожидает подтверждения персонала", READY: "готово", SERVED: "подано",
    starter: "подадут с закусками", main: "подадут с основными блюдами",
    shared: "общее", remake: "повторное приготовление",
    UNDECIDED: "оплата ещё не определена", FREE_REMAKE: "повторное приготовление бесплатно", CHARGED_AGAIN: "повторное приготовление оплачивается", NOT_CHARGED: "за это блюдо не взимается плата",
    rejected: "Не подтверждено персоналом и не отправлено", cancelled: "Отменено",
    unverified: "Я не могу проверить статус",
    empty: "В этом визите для вас ещё не отправлено ни одного блюда.",
    failed: "Сейчас я не могу проверить статус вашего заказа. Попробуйте чуть позже или обратитесь к персоналу.",
    cart: "В корзине ещё есть неотправленные блюда.",
  },
  ar: {
    title: "هذه حالة طلبكم:",
    SENT: "تم الإرسال", WAITING_FOR_APPROVAL: "بانتظار موافقة الطاقم", READY: "جاهز", SERVED: "تم التقديم",
    starter: "يصل مع المقبلات", main: "يصل مع الأطباق الرئيسية",
    shared: "مشترك", remake: "إعادة تحضير",
    UNDECIDED: "لم يُحدَّد المبلغ بعد", FREE_REMAKE: "إعادة التحضير مجانية", CHARGED_AGAIN: "إعادة التحضير مدفوعة", NOT_CHARGED: "لا رسوم على هذا الطبق",
    rejected: "لم يوافق الطاقم عليه ولم يُرسل", cancelled: "أُلغي",
    unverified: "لا يمكنني التحقق من حالة",
    empty: "لم تُرسل أي أطباق لكم في هذه الزيارة بعد.",
    failed: "لا يمكنني التحقق من حالة طلبكم الآن. حاولوا بعد قليل أو اسألوا الطاقم.",
    cart: "لا تزال في السلة أطباق لم تُرسل.",
  },
  es: {
    title: "Este es el estado de tu pedido:",
    SENT: "enviado", WAITING_FOR_APPROVAL: "esperando la aprobación del personal", READY: "listo", SERVED: "servido",
    starter: "llega con los entrantes", main: "llega con los platos principales",
    shared: "compartido", remake: "rehecho",
    UNDECIDED: "cobro aún sin decidir", FREE_REMAKE: "el plato rehecho es gratis", CHARGED_AGAIN: "el plato rehecho se cobra", NOT_CHARGED: "sin cargo por este plato",
    rejected: "No aprobado por el personal y no enviado", cancelled: "Cancelado",
    unverified: "No puedo verificar el estado de",
    empty: "Todavía no tienes platos enviados en esta visita.",
    failed: "Ahora no puedo verificar el estado de tu pedido. Inténtalo de nuevo en un momento o pregunta al personal.",
    cart: "En tu cesta aún hay platos sin enviar.",
  },
  fr: {
    title: "Voici où en est votre commande :",
    SENT: "envoyé", WAITING_FOR_APPROVAL: "en attente de validation par le personnel", READY: "prêt", SERVED: "servi",
    starter: "arrive avec les entrées", main: "arrive avec les plats",
    shared: "partagé", remake: "refait",
    UNDECIDED: "facturation pas encore décidée", FREE_REMAKE: "plat refait offert", CHARGED_AGAIN: "plat refait facturé", NOT_CHARGED: "ce plat n’est pas facturé",
    rejected: "Refusé par le personnel et non envoyé", cancelled: "Annulé",
    unverified: "Je ne peux pas vérifier l’état de",
    empty: "Aucun plat n’a encore été envoyé pour vous pendant cette visite.",
    failed: "Je ne peux pas vérifier l’état de votre commande pour le moment. Réessayez dans un instant ou demandez au personnel.",
    cart: "Votre panier contient encore des plats non envoyés.",
  },
};

function copyFor(language) {
  return COPY[languageBaseCode(language)] ?? COPY.en;
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalize(value) {
  return String(value ?? "").toLocaleLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
}

const MUTATION = /(?:\b(?:add|remove|delete|cancel|change|modify|replace|increase|decrease|i want|i'd like|i would like|i'll have|get me|give me|bring me)\b|תוסיף|להוסיף|הוסף|תוריד|להוריד|תסיר|להסיר|הסר|תבטל|לבטל|בטל|תשנה|לשנות|תחליף|להחליף|אני רוצה|אנחנו רוצים|תביא|תזמין|добав|убер|удал|отмен|измен|хочу|añad|agreg|quita|elimina|cancela|cambia|quiero|ajout|supprim|enlève|annul|modifi|je veux|أضف|احذف|ألغ|غير|أريد)/u;
const BILLING = /(?:\b(?:total|subtotal|price|cost|bill|pay|payment|how much|split)\b|סה"כ|סה״כ|סך|מחיר|עולה|חשבון|לשלם|תשלום|итог|сумм|цен|счёт|счет|оплат|precio|cuenta|pagar|prix|addition|payer|المجموع|السعر|الحساب|الدفع)/u;

const STATUS_PATTERNS = [
  /\bwhere(?:'s| is| are)\s+(?:my|our|the)\s+(?:order|orders|food|meal|dishes|dish|drinks?|starters?|mains?|desserts?)\b/u,
  /\b(?:order|food|kitchen order)\s+(?:status|progress)\b/u,
  /\b(?:status|progress)\s+of\s+(?:my|our|the)\s+(?:order|orders|food|meal|dishes|drinks?)\b/u,
  /\b(?:is|are|was|were|has|have)\s+(?:my|our|the)\s+(?:order|orders|food|meal|dishes|dish|drinks?|starters?|mains?|desserts?)\s+(?:been\s+|already\s+|still\s+)?(?:ready|sent|served|submitted|approved|coming|done|prepared|being prepared|on (?:its|the) way)\b/u,
  /\b(?:is|are|has|have)\s+(?:my|our)\s+(?!(?:table|bill|payment|receipt|request|waiter|cart|seat)\b)[\p{L}\p{N}' -]{2,40}?\s+(?:been\s+|already\s+)?(?:ready|sent|served|approved)\b/u,
  /\b(?:what(?:'s| is)|how(?:'s| is))\s+(?:happening|going on|going|up)\s+with\s+(?:my|our|the)\s+(?:order|food|meal)\b/u,
  /\bhow(?:'s| is)\s+(?:my|our)\s+(?:order|food|meal)\s+(?:going|coming|doing)\b/u,
  /\bwhen\s+(?:will|is|are|does)\s+(?:my|our|the)\s+(?:order|food|meal|dishes|drinks?)\s+(?:be ready|ready|arrive|come|coming|arriving|be served|served)\b/u,
  /\bwhat(?:'s| is)\s+(?:the\s+)?status\b.*\b(?:order|food)\b/u,
  /\b(?:did|have)\s+(?:you|i|we)\s+(?:send|sent|submit|submitted)\s+(?:my|our|the)\s+order\b/u,
  /\bcheck\s+(?:on\s+)?(?:my|our)\s+order\b/u,

  /(?:איפה|היכן)\s+(?:ה)?(?:הזמנה|הזמנות|אוכל|מנה|מנות|שתייה|שתיה|משקה|משקאות)/u,
  /(?:סטטוס|מצב|התקדמות)\s+(?:של\s+)?(?:ה)?(?:הזמנה|הזמנות|אוכל|מנות)/u,
  /(?:מה\s+)?(?:קורה|נשמע|הולך)\s+עם\s+(?:ה)?(?:הזמנה|אוכל|מנה|מנות|שתייה)/u,
  /(?:האם\s+)?(?:ה)?(?:הזמנה|אוכל|מנה|מנות|שתייה|משקה|משקאות)(?:\s+שלי|\s+שלנו)?\s+(?:כבר\s+)?(?:מוכן|מוכנה|מוכנים|מוכנות|נשלח|נשלחה|נשלחו|הוגש|הוגשה|הוגשו|אושר|אושרה|אושרו|בדרך|בהכנה)(?:\s|$|[?!.])/u,
  /מתי\s+(?:(?:יגיע|תגיע|יגיעו|מגיע|מגיעה|מגיעים|יהיה מוכן|תהיה מוכנה|יהיו מוכנים)\s+(?:ה)?(?:הזמנה|אוכל|מנה|מנות|שתייה)|(?:ה)?(?:הזמנה|אוכל|מנה|מנות|שתייה)(?:\s+שלי|\s+שלנו)?\s+(?:יגיע|תגיע|יגיעו|מגיע|מגיעה|מגיעים|יהיה מוכן|תהיה מוכנה|יהיו מוכנים))/u,
  /(?:האם\s+)?(?:שלחת|שלחתם|נשלחה|נשלח)\s+(?:את\s+)?(?:ה)?הזמנה/u,
  /^(?:האם\s+)?(?!(?:ה)?(?:שולחן|חשבון|תשלום|בקשה|עגלה)\s)[\p{L}\p{N}' -]{2,40}?\s+(?:שלי|שלנו)\s+(?:כבר\s+)?(?:מוכן|מוכנה|מוכנים|מוכנות|נשלח|נשלחה|נשלחו|הוגש|הוגשה|הוגשו|אושר|אושרה)\s*\?$/u,

  /где\s+(?:мой|наш|мои|наши)?\s*(?:заказ|еда|блюд|напит)/u,
  /(?:статус|состояние)\s+(?:моего\s+|нашего\s+)?заказа/u,
  /(?:мой|наш|моя|наша)?\s*(?:заказ|еда|блюда?|напитки?)\s+(?:уже\s+)?(?:готов|отправлен|подан|подтвержд|одобрен)/u,
  /(?:готов|отправлен|подан)[аыо]?\s+ли\s+(?:мой|наш|моя|наша)?\s*(?:заказ|еда|блюд)/u,
  /что\s+с\s+(?:моим\s+|нашим\s+)?заказом/u,
  /когда\s+(?:будет|принесут|подадут|придёт|придет)\s+(?:мой|наш|моя|наша)?\s*(?:заказ|ед)/u,

  /(?:أين|وين|فين)\s+(?:طلبي|طلبنا|الطلب|طعامي|طعامنا|الطعام|الأكل)/u,
  /حالة\s+(?:طلبي|طلبنا|الطلب)/u,
  /هل\s+(?:طلبي|طلبنا|الطلب|طعامي|الطعام)\s+(?:جاهز|أُرسل|أرسل|تم إرساله|تم تقديمه)/u,
  /متى\s+(?:يصل|سيصل|يجهز|سيكون)\s+(?:طلبي|طلبنا|الطلب|طعامي|الطعام)/u,

  /d[oó]nde\s+est[aá]n?\s+(?:mi|mis|nuestro|nuestros|el|la)\s+(?:pedido|comida|platos?|bebidas?)/u,
  /estado\s+de\s+(?:mi|nuestro|el)\s+pedido/u,
  /(?:est[aá]n?|ya\s+est[aá]n?)\s+list[oa]s?\s+(?:mi|mis|nuestro|nuestra|el|la)\s+(?:pedido|comida|platos?|bebidas?)/u,
  /(?:mi|nuestro|nuestra)\s+(?:pedido|comida)\s+(?:ya\s+)?(?:est[aá]\s+list[oa]|se\s+envi[oó]|fue\s+enviad[oa])/u,
  /cu[aá]ndo\s+(?:llega|llegar[aá]|estar[aá]\s+list[oa])\s+(?:mi|nuestro|nuestra|el|la)\s+(?:pedido|comida)/u,

  /o[uù]\s+(?:est|sont|en\s+est)\s+(?:ma|mon|mes|notre|nos|la|le)\s+(?:commande|repas|plats?|boissons?)/u,
  /(?:statut|[eé]tat)\s+de\s+(?:ma|notre|la)\s+commande/u,
  /(?:ma|notre|la)\s+commande\s+est(?:-elle)?\s+(?:pr[eê]te|envoy[eé]e|servie|valid[eé]e)/u,
  /quand\s+(?:arrive|arrivera|sera\s+pr[eê]te)\s+(?:ma|notre|la)\s+commande/u,
];

const REVIEW_PATTERNS = [
  /^(?:please\s+)?(?:show|see|view|check|list)?\s*(?:me\s+)?(?:what(?:'s| is)\s+(?:in|on)\s+)?(?:my|the|our)\s+(?:current\s+)?order[?.!]*$/u,
  /^(?:what\s+(?:did|have)\s+(?:i|we)\s+order(?:ed)?)[?.!]*$/u,
  /^(?:מה\s+(?:הזמנתי|הזמנו)|(?:מה\s+(?:יש\s+)?)?ב?ההזמנה(?:\s+שלי|\s+שלנו)?|(?:תראה|תראי|הראה|הראי)\s+(?:לי\s+)?(?:את\s+)?ההזמנה(?:\s+שלי|\s+שלנו)?)[?.!]*$/u,
  /^(?:(?:покажи|покажите)\s+)?(?:мой|наш)\s+заказ[?.!]*$/u,
  /^что\s+я\s+заказал[аи]?[?.!]*$/u,
  /^¿?(?:mu[eé]strame\s+)?(?:mi|nuestro)\s+pedido[?.!]*$/u,
  /^(?:montre(?:z)?(?:-moi)?\s+)?(?:ma|notre)\s+commande[?.!]*$/u,
  /^(?:أرني\s+|اعرض\s+)?(?:طلبي|طلبنا)[?؟.!]*$/u,
];

/** The guest explicitly asks about the progress of dishes already sent. */
export function isOrderStatusRequest(value) {
  const question = normalize(value);
  if (!question || question.length > 200) return false;
  if (MUTATION.test(question) || BILLING.test(question)) return false;
  if (isKitchenSendRequest(question) || isDuplicateQuantityComplaint(question)) return false;
  return STATUS_PATTERNS.some((pattern) => pattern.test(question));
}

/** A plain "what did I order" review that should show sent dishes once the cart is empty. */
export function isSubmittedOrderReview(value) {
  const question = normalize(value);
  if (!question || !isOrderReviewRequest(question)) return false;
  if (MUTATION.test(question) || BILLING.test(question)) return false;
  return REVIEW_PATTERNS.some((pattern) => pattern.test(question));
}

export function guestOrderStatusScope(context) {
  const visit = context?.guestVisit;
  if (context?.guestMenuAssistant !== true || !visit?.tableSessionId || !visit?.participantId) return null;
  return {
    tableSessionId: visit.tableSessionId,
    participantId: visit.participantId,
    restaurantId: context.restaurant?.id,
    branchId: context.branch?.id,
    tableId: context.table?.id,
  };
}

function dishLabel(dish, copy) {
  const tags = [dish.remake ? copy.remake : "", dish.shared ? copy.shared : ""].filter(Boolean);
  const options = asArray(dish.options).length ? ` (${dish.options.join(", ")})` : "";
  return `${dish.name}${options} × ${dish.quantity}${tags.length ? ` [${tags.join(", ")}]` : ""}`;
}

function hasDishes(status) {
  return ["items", "rejected", "cancelled", "unverified"].some((key) => asArray(status?.[key]).length > 0);
}

export function formatOrderStatusReply(status, language, { unsentCart = false } = {}) {
  const copy = copyFor(language);
  if (status?.verified !== true) return copy.failed;
  const lines = [];
  if (!hasDishes(status)) {
    lines.push(copy.empty);
  } else {
    if (status.items.length) {
      lines.push(copy.title);
      for (const dish of status.items) {
        const notes = [copy[dish.status], dish.withCourse ? copy[dish.withCourse] : "", dish.remakeBilling ? copy[dish.remakeBilling] : ""];
        lines.push(`• ${dishLabel(dish, copy)} — ${notes.filter(Boolean).join(", ")}`);
      }
    }
    if (status.rejected.length) lines.push(`${copy.rejected}: ${status.rejected.map((dish) => dishLabel(dish, copy)).join("; ")}.`);
    if (status.cancelled.length) lines.push(`${copy.cancelled}: ${status.cancelled.map((dish) => dishLabel(dish, copy)).join("; ")}.`);
    if (status.unverified.length) lines.push(`${copy.unverified} ${status.unverified.map((dish) => dishLabel(dish, copy)).join("; ")}.`);
  }
  if (unsentCart) lines.push(copy.cart);
  return lines.join("\n");
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Order status lookup timed out.")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function publicDish(dish, catalog, language) {
  const { menuItemId, ...rest } = dish;
  const item = catalog.get(menuItemId);
  return { ...rest, name: item ? menuDisplayName(dish.name, item.localizedNames, language) : dish.name };
}

/** Runs the lookup for a server-bound guest visit. Failures become an explicit unverified result. */
export async function readOrderStatusForAgent(context, load, getCatalog) {
  const scope = guestOrderStatusScope(context);
  const language = guestLanguageCode(context);
  let status;
  try {
    if (!scope) throw new Error("No guest visit.");
    const loaded = await withTimeout(Promise.resolve().then(() => load(scope)), LOOKUP_TIMEOUT_MS);
    let catalog = new Map();
    if (language !== "he" && hasDishes(loaded) && getCatalog) {
      catalog = await withTimeout(Promise.resolve().then(getCatalog), LOOKUP_TIMEOUT_MS)
        .then((items) => new Map(asArray(items).map((item) => [item.id, item])))
        .catch(() => new Map());
    }
    const map = (key) => asArray(loaded[key]).map((dish) => publicDish(dish, catalog, language));
    status = { verified: true, items: map("items"), rejected: map("rejected"), cancelled: map("cancelled"), unverified: map("unverified") };
  } catch {
    status = { verified: false };
  }
  const unsentCart = context?.session?.channel !== "VOICE"
    && asArray(context?.orderDraft?.items).some((line) => Number(line?.quantity ?? 0) > 0);
  const reply = formatOrderStatusReply(status, language, { unsentCart });
  const names = ["items", "rejected", "cancelled", "unverified"].flatMap((key) => asArray(status[key]).map((dish) => dish.name));
  const evidence = {
    evidenceId: ORDER_STATUS_EVIDENCE_ID,
    trust: status.verified ? "CANONICAL" : "UNVERIFIED",
    source: "FIRESTORE",
    sourceId: "orders/current-guest-visit",
    label: "Submitted order status",
    fieldPaths: ["lines.nameSnapshot", "preparationTasks.status", "preparationTasks.quantity"],
    facts: { name: names.join(" "), orderStatusReply: reply, verified: status.verified },
  };
  const result = {
    ok: status.verified,
    trust: evidence.trust,
    ...status,
    reply,
    evidenceId: ORDER_STATUS_EVIDENCE_ID,
    instruction: status.verified
      ? "Tell the guest these statuses in the current conversation language. Use reply as the authoritative summary. Do not add dishes, change statuses, or estimate times."
      : "The order status could not be loaded. Tell the guest you cannot verify the order status right now. Do not guess any status.",
  };
  return { result, evidence };
}

export function hasSubmittedDishes(status) {
  return status?.verified !== true || hasDishes(status);
}

export function orderStatusTurnResult(reply, evidenceId = ORDER_STATUS_EVIDENCE_ID, verified = true) {
  return {
    reply,
    intent: verified ? "ORDER_REVIEW" : "OTHER",
    requiresClarification: !verified,
    requiresHumanReview: false,
    groundingStatus: verified ? "GROUNDED" : "NEEDS_CLARIFICATION",
    evidenceIds: [evidenceId],
    actions: [{ type: "NOOP" }],
    summaryPatch: {},
  };
}
