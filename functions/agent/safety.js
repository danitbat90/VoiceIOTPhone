import { isAdvisoryKnowledgeQuestion, isMenuDiscoveryQuestion, isMenuListingQuestion, isRecommendationRequest, itemMatchesDirectedQuery, scoreMenuItemMatch } from "./menuSearch.js";
import { detectConversationReferenceIntent, isBareGreeting, isSocialAcknowledgement, isSocialCheckIn } from "./conversationReference.js";
import { guestWantsBothMainAndSeparate } from "./orderDisambiguation.js";
import { isDuplicateQuantityComplaint, isKitchenSendRequest, isOrderReviewRequest } from "./orderReview.js";
import {
  isModifierFollowUpAfterExplicitAdd,
  isModifierFollowUpSelection,
  isPendingOrderConfirmation,
  isPendingOrderSubmit,
} from "./modifierFollowUp.js";
import { guestMenuUnverifiedReply, isGuestMenuAssistant } from "./guestMenuMode.js";
import { languageFromGuestText, localizedNameValues, menuDisplayName } from "./menuNames.js";
import { isOrderStatusRequest, ORDER_STATUS_EVIDENCE_ID } from "./orderStatus.js";
import { authoritativeOrderStatus, CANONICAL_ORDER_STATUS, changesOrder, enforceOrderStatusPolicy, turnOrderStatusEvidence } from "./orderStatusPolicy.js";

export { isModifierFollowUpSelection };

const MUTATING_ACTIONS = new Set(["ADD_ITEM", "REMOVE_ITEM", "UPDATE_QUANTITY", "SET_GUEST_NOTES", "CONFIRM_ORDER"]);
const ORDER_STATE_ACTIONS = new Set(["REQUEST_ORDER_CONFIRMATION", "CONFIRM_ORDER"]);
const CANONICAL_INTENTS = new Set(["MENU_QUESTION", "RECOMMENDATION", "ADD_ITEM", "CHANGE_ITEM", "REMOVE_ITEM", "ORDER_REVIEW", "CONFIRM_ORDER"]);

function asArray(value) { return Array.isArray(value) ? value : []; }
function norm(value) { return String(value ?? "").trim().toLocaleLowerCase(); }

function guestReplyLanguage(context) {
  const locked = String(context?.session?.languageMode ?? "").toUpperCase() === "LOCKED";
  const anchor = String(latestAnchorMessage(context)?.content ?? context?.turn?.anchorText ?? "");
  const fromText = locked ? "" : languageFromGuestText(anchor, context.session?.currentGuestLanguage || context.session?.language);
  return fromText || norm(context.session?.currentGuestLanguage || context.session?.language || context.restaurant?.defaultLanguage || "he");
}

const BIDI_CONTROL_RE = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
const LETTER_TOKEN_RE = /[\p{L}\p{M}]+/gu;
const LETTER_RE = /\p{L}/u;
const HEBREW_RE = /\p{Script=Hebrew}/u;
const LATIN_RE = /\p{Script=Latin}/u;
const CYRILLIC_RE = /\p{Script=Cyrillic}/u;

function normalizedVisibleReply(value) {
  return String(value ?? "").normalize("NFC").replace(BIDI_CONTROL_RE, "");
}

function canonicalTextTokens(context, knownEvidence) {
  const values = [context.restaurant?.name];
  for (const entry of knownEvidence) {
    values.push(entry?.label, entry?.facts?.name, entry?.facts?.description);
  }
  return new Set(values
    .filter(Boolean)
    .flatMap((value) => normalizedVisibleReply(value).match(LETTER_TOKEN_RE) ?? [])
    .map((token) => token.toLocaleLowerCase()));
}

function tokenUsesOnlyAllowedScripts(token, language) {
  const lang = norm(language);
  const allowed = lang.startsWith("he")
    ? [HEBREW_RE, LATIN_RE]
    : lang.startsWith("ru")
      ? [CYRILLIC_RE, LATIN_RE]
      : /^(?:en|es|fr)/u.test(lang)
        ? [LATIN_RE]
        : lang.startsWith("ar") ? [/\p{Script=Arabic}/u, LATIN_RE] : null;
  if (!allowed) return true;
  for (const char of token) {
    if (!LETTER_RE.test(char)) continue;
    if (!allowed.some((pattern) => pattern.test(char))) return false;
  }
  return true;
}

export function findUnexpectedReplyTokens(context, reply, knownEvidence = []) {
  const language = guestReplyLanguage(context);
  const canonical = canonicalTextTokens(context, knownEvidence);
  const tokens = normalizedVisibleReply(reply).match(LETTER_TOKEN_RE) ?? [];
  return [...new Set(tokens.filter((token) => {
    if (tokenUsesOnlyAllowedScripts(token, language)) return false;
    return !canonical.has(token.toLocaleLowerCase());
  }))];
}

function formatCanonicalPrice(value, currency, language) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "";
  const code = String(currency ?? "ILS").toUpperCase();
  if (code === "ILS") return language.startsWith("he") ? `${amount} ₪` : `₪${amount}`;
  return `${amount} ${code}`;
}

function listingReplyIntroducesUnverifiedDish(reply, knownEvidence) {
  const names = knownEvidence
    .filter((entry) => entry?.trust === "CANONICAL" && String(entry?.sourceId ?? "").startsWith("menuItems/"))
    .flatMap((entry) => [entry?.facts?.name, entry?.label])
    .map((value) => norm(value))
    .filter(Boolean);
  if (!names.length) return false;
  const segments = String(reply ?? "")
    .split(/\n+|•|(?:\s+וגם\s+)|(?:\s+and\s+also\s+)|(?:\s+and\s+)/iu)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 2 && LETTER_RE.test(segment));
  return segments.some((segment) => !names.some((name) => norm(segment).includes(name)));
}

export function aiIdentityAnswer(question, language) {
  if (!/(?:are you (?:a |an )?(?:human|real person|bot|robot|ai|artificial intelligence)|who are you|(?:את|אתה) (?:בן אדם|בת אדם|אנושי|אנושית|רובוט|בינה מלאכותית)|מי את|вы (?:человек|робот|бот)|ты (?:человек|робот|бот)|هل (?:أنت|انت) (?:إنسان|انسان|بشر|روبوت)|eres (?:una? )?(?:persona|humano|humana|robot|ia)|(?:êtes-vous|tu es) (?:un[e]? )?(?:humain[e]?|personne|robot|ia))/iu.test(question)) return null;
  const replies = {
    en: "I’m Gaia, an AI assistant.", he: "אני גאיה, עוזרת מבוססת בינה מלאכותית.",
    ru: "Я Гайя, помощник на основе искусственного интеллекта.", ar: "أنا غايا، مساعدة تعمل بالذكاء الاصطناعي.",
    es: "Soy Gaia, una asistente de inteligencia artificial.", fr: "Je suis Gaia, une assistante basée sur l’intelligence artificielle.",
  };
  return { reply: replies[language?.slice(0, 2)] ?? replies.en, groundingStatus: "GROUNDED", actions: [{ type: "NOOP" }] };
}

function recommendationReason(item, language) {
  const reason = item.ingredients.filter(Boolean).slice(0, 2).join(", ");
  const label = reason
    ? { he: "מכיל", en: "Includes", ru: "Содержит", ar: "يحتوي على", es: "Incluye", fr: "Contient" }
    : { he: "מהקטגוריה", en: "From the menu category", ru: "Из раздела", ar: "من قسم", es: "De la categoría", fr: "Dans la catégorie" };
  const fact = reason || item.categoryName.trim();
  return fact ? ` · ${label[language.slice(0, 2)] ?? label.en} ${fact}` : "";
}

export function canonicalMenuListingReply(context, knownEvidence, query = "") {
  const language = guestReplyLanguage(context);
  const rows = knownEvidence
    .filter((entry) => entry?.trust === "CANONICAL" && String(entry?.evidenceId ?? "").startsWith("menu:"))
    .map((entry) => {
      const canonicalName = String(entry?.facts?.name ?? entry?.label ?? "").trim();
      const item = {
        name: canonicalName,
        aliases: localizedNameValues(entry?.facts?.localizedNames),
        description: "",
        categoryName: String(entry?.facts?.categoryName ?? ""),
        courseType: String(entry?.facts?.courseType ?? ""),
        portionDescription: String(entry?.facts?.portionDescription ?? ""),
        menuName: "",
        ingredients: asArray(entry?.facts?.ingredients),
        dietaryTags: asArray(entry?.facts?.dietaryTags),
        flavorTags: [],
        recommendationTags: [],
        available: true,
      };
      return {
        name: menuDisplayName(canonicalName, entry?.facts?.localizedNames, language),
        canonicalName,
        price: asArray(entry?.facts?.prices).find((value) => Number.isFinite(Number(value))),
        currency: String(entry?.facts?.currency ?? context.restaurant?.currency ?? "ILS"),
        ingredients: item.ingredients,
        item,
        score: scoreMenuItemMatch(query, item),
      };
    })
    .filter((row) => row.canonicalName)
    .filter((row) => itemMatchesDirectedQuery(row.item, query));
  // Prefer score matches. For recommendation / discovery browses, if token
  // re-scoring is weak against Hebrew names, keep the already-retrieved rows.
  const matched = rows.filter((row) => row.score > 0);
  const allowUnscoredFallback = !String(query ?? "").trim()
    || isRecommendationRequest(query)
    || isMenuDiscoveryQuestion(query);
  const chosen = (matched.length ? matched : (allowUnscoredFallback ? rows : []))
    .sort((a, b) => b.score - a.score || a.canonicalName.localeCompare(b.canonicalName));
  if (!chosen.length) return null;
  const unique = [...new Map(chosen.map((row) => [row.canonicalName, row])).values()];
  const lines = unique.map((row) => {
    const price = formatCanonicalPrice(row.price, row.currency, language);
    const reason = isRecommendationRequest(query) ? recommendationReason(row.item, language) : "";
    return `• ${row.name}${price ? ` — ${price}` : ""}${reason}`;
  });
  if (language.startsWith("he")) return `אלה המנות שמצאתי בתפריט המאומת:
${lines.join("\n")}
רוצים פרטים על אחת מהן?`;
  if (language.startsWith("ru")) return `Вот что я нашёл в подтверждённом меню:
${lines.join("\n")}
Хотите подробнее о какой-нибудь позиции?`;
  if (language.startsWith("es")) return `Estos son los platos que encontré en el menú verificado:
${lines.join("\n")}
¿Quieres detalles de alguno?`;
  if (language.startsWith("fr")) return `Voici les plats trouvés dans le menu vérifié :
${lines.join("\n")}
Voulez-vous des précisions sur l'un d'eux ?`;
  if (language.startsWith("ar")) return `هذه الأطباق التي وجدتها في القائمة المؤكدة:
${lines.join("\n")}
هل تريدون تفاصيل عن أحدها؟`;
  return `Here are the matching items from the verified menu:
${lines.join("\n")}
Would you like details about any of them?`;
}

export class AgentGroundingError extends Error {
  constructor(message, code = "GROUNDING_FAILED") {
    super(message);
    this.name = "AgentGroundingError";
    this.code = code;
  }
}

const TOOL_RECOVERY_GROUNDING_CODES = new Set([
  "MENU_EVIDENCE_REQUIRED",
  "RETRIEVAL_REQUIRED",
  "CANONICAL_EVIDENCE_REQUIRED",
  "ORDER_EVIDENCE_REQUIRED",
  "ADD_ITEM_DETAIL_EVIDENCE_REQUIRED",
  "OPERATIONS_EVIDENCE_REQUIRED",
  "RESTAURANT_PROFILE_EVIDENCE_REQUIRED",
  "MENU_DETAIL_EVIDENCE_REQUIRED",
  "FABRICATED_EVIDENCE",
  "UNSUPPORTED_PRICE_CLAIM",
  "UNSUPPORTED_TIME_CLAIM",
  "MISSING_EVIDENCE",
]);

export function isToolRecoverableGroundingError(error) {
  return error instanceof AgentGroundingError && TOOL_RECOVERY_GROUNDING_CODES.has(String(error.code ?? ""));
}

export function isRecoverableApplyError(error) {
  const message = String(error?.message ?? "");
  return message.includes("required modifier selection is missing")
    || message.includes("modifier option")
    || message.includes("does not belong to this menu item");
}

/** Missing retrieval should clarify and stay AI-active; true safety failures escalate to staff. */
export function groundingFallbackOptions(error) {
  if (isToolRecoverableGroundingError(error)) {
    return { human: false, clarification: true, reason: `${error.code}: ${error.message}` };
  }
  return { human: true, clarification: false, reason: `${error?.code ?? "GROUNDING_FAILED"}: ${error?.message ?? "Grounding failed."}` };
}

export function localizedFailClosedResult(context, { human = true, clarification = false, reason = "Information could not be verified." } = {}) {
  const language = guestReplyLanguage(context);
  if (isGuestMenuAssistant(context)) {
    return {
      reply: guestMenuUnverifiedReply(language),
      _safetyIntervention: "FAIL_CLOSED_HUMAN",
      intent: "MENU_QUESTION",
      requiresClarification: false,
      requiresHumanReview: false,
      groundingStatus: "NEEDS_HUMAN",
      evidenceIds: [],
      actions: [{ type: "NOOP" }],
      summaryPatch: { requiresHumanReview: false },
    };
  }
  const reply = language.startsWith("he")
    ? (human
      ? "אין לי כרגע מספיק מידע מאומת כדי לענות על זה בבטחה. אעביר את הבקשה לצוות כדי שיוודאו עבורך."
      : "אני כאן. אפשר לעזור עם התפריט, ההזמנה הנוכחית, או לשלוח אותה לתחנה שלה. מה תרצו?")
    : language.startsWith("ru")
      ? (human
        ? "У меня сейчас недостаточно подтверждённых данных, чтобы безопасно ответить. Я передам вопрос сотруднику для проверки."
        : "Я здесь. Могу помочь с меню, текущим заказом или его отправкой. Что вам нужно?")
      : language.startsWith("es")
        ? (human
          ? "No tengo ahora información verificada suficiente para responder con seguridad. Pasaré la pregunta al personal para que la compruebe."
          : "Estoy aquí. Puedo ayudar con el menú, el pedido actual o enviarlo. ¿Qué desea?")
        : language.startsWith("fr")
          ? (human
            ? "Je n'ai pas assez d'informations vérifiées pour répondre en sécurité. Je transmets la demande à l'équipe pour vérification."
            : "Je suis là. Je peux aider avec le menu, la commande en cours ou son envoi. Que souhaitez-vous ?")
          : language.startsWith("ar")
            ? (human
              ? "ليست لدي معلومات مؤكدة كافية للإجابة بأمان. سأحيل الطلب إلى الطاقم للتحقق."
              : "أنا هنا. يمكنني المساعدة في القائمة أو الطلب الحالي أو إرساله. ماذا تريدون؟")
            : (human
              ? "I do not have enough verified information to answer that safely right now. I’ll pass this to the team to verify for you."
              : "I’m here. I can help with the menu, the current order, or sending it. What would you like?");
  return {
    reply,
    _safetyIntervention: human ? "FAIL_CLOSED_HUMAN" : "TRANSACTION_CONFIRMATION_REQUIRED",
    intent: human ? "HUMAN_HELP" : "OTHER",
    requiresClarification: clarification,
    requiresHumanReview: human,
    groundingStatus: human ? "NEEDS_HUMAN" : "NEEDS_CLARIFICATION",
    evidenceIds: ["session:memory"],
    actions: human ? [{ type: "REQUEST_HUMAN", reason: String(reason).slice(0, 500) }] : [{ type: "NOOP" }],
    summaryPatch: { requiresHumanReview: human },
  };
}


export function localizedTransientFailureResult(context, reason = "Temporary agent/provider failure.") {
  const language = guestReplyLanguage(context);
  const reply = language.startsWith("he")
    ? "נתקלתי בתקלה רגעית ולא הצלחתי להשלים את התשובה. אפשר לנסות שוב או לנסח את הבקשה בקצרה?"
    : language.startsWith("ru")
      ? "Возникла временная ошибка, и я не смог завершить ответ. Попробуйте ещё раз или сформулируйте запрос короче."
      : language.startsWith("es")
        ? "Hubo un problema temporal y no pude terminar esa respuesta. ¿Puedes intentarlo de nuevo o reformular la petición?"
        : language.startsWith("fr")
          ? "Un problème temporaire m'a empêché de terminer cette réponse. Réessayez ou reformulez brièvement la demande."
          : language.startsWith("ar")
            ? "حدثت مشكلة مؤقتة ولم أتمكن من إكمال الإجابة. يمكن المحاولة مرة أخرى أو إعادة صياغة الطلب باختصار."
            : "I hit a temporary problem and could not finish that answer. Please try again or rephrase the request briefly.";
  return {
    reply,
    _safetyIntervention: "TRANSIENT_AGENT_FAILURE",
    intent: "OTHER",
    requiresClarification: true,
    requiresHumanReview: false,
    groundingStatus: "NEEDS_CLARIFICATION",
    evidenceIds: ["session:memory"],
    actions: [{ type: "NOOP" }],
    summaryPatch: { requiresHumanReview: false },
    _transientFailureReason: String(reason).slice(0, 500),
  };
}

export function localizedStayActiveResult(context, reason = "Stay AI-active and offer the next useful step.") {
  const language = guestReplyLanguage(context);
  const reply = language.startsWith("he")
    ? "אני כאן. אפשר לעזור עם התפריט, ההזמנה הנוכחית, או לשלוח אותה לתחנה שלה. מה תרצו?"
    : language.startsWith("ru")
      ? "Я здесь. Могу помочь с меню, текущим заказом или его отправкой. Что вам нужно?"
      : language.startsWith("es")
        ? "Estoy aquí. Puedo ayudar con el menú, el pedido actual o enviarlo. ¿Qué desea?"
        : language.startsWith("fr")
          ? "Je suis là. Je peux aider avec le menu, la commande en cours ou son envoi. Que souhaitez-vous ?"
          : language.startsWith("ar")
            ? "أنا هنا. يمكنني المساعدة في القائمة أو الطلب الحالي أو إرساله. ماذا تريدون؟"
            : "I’m here. I can help with the menu, the current order, or sending it. What would you like?";
  return {
    reply,
    _safetyIntervention: "SERVER_STAY_ACTIVE",
    intent: "OTHER",
    requiresClarification: true,
    requiresHumanReview: false,
    groundingStatus: "NEEDS_CLARIFICATION",
    evidenceIds: ["session:memory"],
    actions: [{ type: "NOOP" }],
    summaryPatch: { requiresHumanReview: false },
    _stayActiveReason: String(reason).slice(0, 500),
  };
}

/** Preference lane chosen but no verified menu matches (e.g. vegetarian on a fish-only demo catalog). */
export function localizedEmptyMenuDiscoveryResult(context, reason = "No verified menu matches for this preference.") {
  const language = guestReplyLanguage(context);
  const reply = language.startsWith("he")
    ? "לא מצאתי כרגע מנות שמתאימות לכיוון הזה בתפריט המאומת. רוצים לנסות כיוון אחר — בשרי, דגים או חלבי? אפשר גם להגיד ״תפתיע אותי״."
    : language.startsWith("ru")
      ? "Пока не нашёл подходящих блюд в подтверждённом меню. Попробуем другое направление — мясо, рыба или молочное? Можно сказать «удиви меня»."
      : language.startsWith("es")
        ? "No encontré platos de esa dirección en el menú verificado. ¿Prefieres carne, pescado o lácteos? También puedes decir «sorpréndeme»."
        : language.startsWith("fr")
          ? "Je n'ai pas trouvé de plats correspondants dans le menu vérifié. Voulez-vous essayer viande, poisson ou laitages ? Vous pouvez aussi dire « surprenez-moi »."
          : language.startsWith("ar")
            ? "لم أجد أطباقاً مطابقة لهذا الاتجاه في القائمة المؤكدة. هل نجرب اللحم أو السمك أو الألبان؟ يمكن أيضاً قول «فاجئني»."
            : "I couldn’t find matching dishes in the verified menu for that direction. Want to try meat, fish, or dairy instead? You can also say “surprise me.”";
  return {
    reply,
    _safetyIntervention: "SERVER_RESOLVED_MENU_EMPTY",
    intent: "OTHER",
    requiresClarification: true,
    requiresHumanReview: false,
    groundingStatus: "NEEDS_CLARIFICATION",
    evidenceIds: ["session:memory"],
    actions: [{ type: "NOOP" }],
    summaryPatch: { requiresHumanReview: false },
    _emptyMenuDiscoveryReason: String(reason).slice(0, 500),
  };
}

/** Broad "recommend something" asks should clarify lane before inventing dishes. */
export function localizedRecommendationPreferenceResult(context, reason = "Undirected recommendation needs a preference.") {
  const language = guestReplyLanguage(context);
  const reply = language.startsWith("he")
    ? "בשמחה. מה הכיוון שתרצו — בשרי, דגים, חלבי או צמחוני? אפשר גם להגיד ״תפתיע אותי״."
    : language.startsWith("ru")
      ? "С удовольствием. Какое направление вам ближе — мясо, рыба, молочное или вегетарианское? Можно сказать «удиви меня»."
      : language.startsWith("es")
        ? "Con gusto. ¿Qué dirección prefieres: carne, pescado, lácteos o vegetariano? También puedes decir «sorpréndeme»."
        : language.startsWith("fr")
          ? "Avec plaisir. Quelle direction préférez-vous : viande, poisson, laitages ou végétarien ? Vous pouvez aussi dire « surprenez-moi »."
          : language.startsWith("ar")
            ? "بكل سرور. أي اتجاه تفضلون: لحم، سمك، ألبان أم نباتي؟ يمكن أيضاً قول «فاجئني»."
            : "Happy to help. Which direction sounds good — meat, fish, dairy, or vegetarian? You can also say “surprise me.”";
  return {
    reply,
    _safetyIntervention: "SERVER_RECOMMENDATION_PREFERENCE",
    intent: "OTHER",
    requiresClarification: true,
    requiresHumanReview: false,
    groundingStatus: "NEEDS_CLARIFICATION",
    evidenceIds: ["session:memory"],
    actions: [{ type: "NOOP" }],
    summaryPatch: { requiresHumanReview: false },
    _recommendationPreferenceReason: String(reason).slice(0, 500),
  };
}

/** Guest said they want to order, but not what — invite the next useful detail. */
export function localizedOpenOrderPromptResult(context, reason = "Guest wants to start ordering.") {
  const language = guestReplyLanguage(context);
  const reply = language.startsWith("he")
    ? "בשמחה! מה תרצו להזמין? אפשר להגיד שם מנה, קטגוריה כמו דגים או פסטה, או לבקש המלצה."
    : language.startsWith("ru")
      ? "С удовольствием! Что хотите заказать? Можно назвать блюдо, категорию вроде рыбы или пасты, или попросить рекомендацию."
      : language.startsWith("es")
        ? "¡Con gusto! ¿Qué desea pedir? Puede nombrar un plato, una categoría como pescado o pasta, o pedir una recomendación."
        : language.startsWith("fr")
          ? "Avec plaisir ! Que souhaitez-vous commander ? Vous pouvez nommer un plat, une catégorie comme le poisson ou les pâtes, ou demander une recommandation."
          : language.startsWith("ar")
            ? "بكل سرور! ماذا تريدون أن تطلبوا؟ يمكن ذكر اسم طبق أو فئة مثل السمك أو المعكرونة، أو طلب توصية."
            : "Happy to help! What would you like to order? You can name a dish, a category like fish or pasta, or ask for a recommendation.";
  return {
    reply,
    _safetyIntervention: "SERVER_OPEN_ORDER_PROMPT",
    intent: "OTHER",
    requiresClarification: true,
    requiresHumanReview: false,
    groundingStatus: "NEEDS_CLARIFICATION",
    evidenceIds: ["session:memory"],
    actions: [{ type: "NOOP" }],
    summaryPatch: { requiresHumanReview: false },
    _openOrderPromptReason: String(reason).slice(0, 500),
  };
}

export function localizedUnavailableFactResult(context, reason = "Requested fact is not verified.") {
  const language = guestReplyLanguage(context);
  const reply = language.startsWith("he")
    ? "אין לי כרגע מידע מאומת מספיק כדי לענות על הפרט הזה בוודאות. אני יכול לעזור עם מידע אחר מהתפריט, ואם תרצו שאבקש מאיש צוות לבדוק — תגידו לי."
    : language.startsWith("ru")
      ? "Сейчас у меня недостаточно подтверждённых данных, чтобы уверенно ответить на этот вопрос. Я могу помочь с другой информацией из меню, а если хотите — попросите меня подключить сотрудника."
      : language.startsWith("es")
        ? "No tengo ahora datos verificados suficientes para responder ese detalle con seguridad. Puedo ayudar con otra información del menú, y si quieres que lo compruebe el personal, dímelo."
        : language.startsWith("fr")
          ? "Je n'ai pas assez de données vérifiées pour répondre à ce détail avec certitude. Je peux aider avec d'autres informations du menu, et si vous voulez que le personnel vérifie, dites-le-moi."
          : language.startsWith("ar")
            ? "ليست لدي بيانات مؤكدة كافية للإجابة عن هذا التفصيل بثقة. يمكنني المساعدة بمعلومات أخرى من القائمة، وإذا أردتم أن يتحقق الطاقم فأخبروني."
            : "I do not currently have enough verified data to answer that detail confidently. I can help with other menu information, and if you want staff to check it, just ask me.";
  return {
    reply,
    _safetyIntervention: "UNVERIFIED_NON_SAFETY_FACT",
    intent: "OTHER",
    requiresClarification: true,
    requiresHumanReview: false,
    groundingStatus: "NEEDS_CLARIFICATION",
    evidenceIds: ["session:memory"],
    actions: [{ type: "NOOP" }],
    summaryPatch: { requiresHumanReview: false },
    _unavailableFactReason: String(reason).slice(0, 500),
  };
}

export function latestAnchorMessage(context) {
  const anchorId = context.turn?.anchorMessageId;
  return asArray(context.recentMessages).find((message) => message.id === anchorId)
    ?? asArray(context.recentMessages).at(-1)
    ?? null;
}

export function isSafetyCriticalRequest(text) {
  const value = norm(text);
  if (!value) return false;
  return [
    "allerg", "intoler", "anaphyl", "peanut", "tree nut", "nut allergy", "gluten", "celiac", "coeliac", "lactose",
    "cacahuète", "arachide", "noix", "cœlia", "celiaqu", "alerg", "cacahuete", "cacahuate", "maní", "mani ", "frutos secos",
    "حساسية", "حساسيه", "تحسس", "مسبب الحساسية", "فول سوداني", "غلوتين", "جلوتين", "لاكتوز", "مكسرات", "سيلياك",
    "אלרג", "רגישות", "בוטנ", "אגוז", "גלוטן", "צליאק", "לקטוז",
    "аллерг", "неперенос", "арахис", "орех", "глютен", "целиак", "лактоз",
  ].some((needle) => value.includes(needle));
}

function actionRequiresAuthorization(action) {
  return action && MUTATING_ACTIONS.has(action.type);
}

function likelyExplicitAddItem(text) {
  const value = norm(text);
  if (!value) return false;
  if (detectConversationReferenceIntent(text)?.directAdd === true) return true;
  if (guestWantsBothMainAndSeparate(value) && /(?:רוצה|רוצים|תוסיף|כן|add|want|yes)/u.test(value)) return true;
  return /(תוסיף|תוסיפ|אקח|ניקח|תביא|תזמין|להוסיף|add it|add this|add the|order the|get me|give me|i'll have|we'll have|añade|añadir|agrega|agregar|ajoute|ajouter|добавь|добавьте|أضف|أضيفي|ضيف)/u.test(value);
}

function likelyExplicitTransaction(text, actionType) {
  const value = norm(text);
  if (!value) return false;
  if (actionType === "ADD_ITEM") return likelyExplicitAddItem(value);
  const common = [
    /\b(add|order|get me|give me|i want|i'll have|we'll have|we will have|make it|change|remove|cancel)\b/u,
    /(תוסיף|תוסיפ|אני רוצה|אנחנו רוצים|אקח|ניקח|תביא|תזמין|תוריד|תסיר|תשנה|תבטל|להוסיף|להוריד|לשנות)/u,
    /(добав|закаж|хочу|возьм|принес|убер|удал|измени|отмени)/u,
    /(añade|añadir|agrega|agregar|quiero|queremos|ajoute|ajouter|je prends|nous prenons|أضف|أضيفي|ضيف|أريد|نريد)/u,
  ];
  if (actionType === "CONFIRM_ORDER") {
    return /(^|\b)(yes|confirm|confirmed|correct|go ahead|submit)(\b|$)|(^|\s)(כן|מאשר|מאשרת|אישור|תאשר|תאשרי|הגש|להגיש|תגיש)(\s|$)|(подтверж|да[,!. ]|верно)/u.test(value);
  }
  if (common.some((pattern) => pattern.test(value))) return true;
  if (actionType === "REMOVE_ITEM") {
    return /(רק אחד|רק אחת|תוריד אחד|הסר אחד|למה יש שניים|יש שניים|הוספת עוד|only one|why two|duplicate)/u.test(value);
  }
  if (actionType === "UPDATE_QUANTITY") {
    return /(עוד אחד|עוד שתיים|שניים|שלושה|רק אחד|רק אחת|two|three|another one|make that|quantity|два|три|ещ[её])/u.test(value);
  }
  return false;
}

function extractMoneyAmounts(text) {
  const value = String(text ?? "");
  const results = [];
  const patterns = [
    /(?:₪|ILS|ש["״']?ח)\s*(\d+(?:[.,]\d{1,2})?)/giu,
    /(\d+(?:[.,]\d{1,2})?)\s*(?:₪|ILS|ש["״']?ח)/giu,
  ];
  for (const pattern of patterns) {
    for (const match of value.matchAll(pattern)) results.push(Number(String(match[1]).replace(",", ".")));
  }
  return results.filter(Number.isFinite);
}

function numberMatches(value, candidates) {
  return candidates.some((candidate) => Math.abs(Number(candidate) - Number(value)) < 0.005);
}

function hasOrderEvidence(rows) {
  return rows.some((entry) => entry.trust === "CANONICAL" && entry.evidenceId === "order:current");
}

function hasDetailedMenuEvidence(rows, menuItemId) {
  return rows.some((entry) => entry.trust === "CANONICAL"
    && entry.facts?.menuItemId === menuItemId
    && asArray(entry.fieldPaths).includes("modifierGroups"));
}

function hasAnyMenuEvidence(rows) {
  return rows.some((entry) => entry.trust === "CANONICAL" && String(entry.sourceId ?? "").startsWith("menuItems/"));
}

function hasOperationsEvidence(rows) {
  return rows.some((entry) => entry.trust === "CANONICAL" && entry.evidenceId === "operations:current");
}

function hasRestaurantProfileEvidence(rows) {
  return rows.some((entry) => entry.trust === "CANONICAL" && entry.evidenceId === "restaurant:profile");
}

function detailedMenuEvidence(rows) {
  return rows.filter((entry) => entry.trust === "CANONICAL"
    && String(entry.sourceId ?? "").startsWith("menuItems/")
    && asArray(entry.fieldPaths).includes("modifierGroups"));
}

function localizedList(values, language) {
  const clean = asArray(values).map((value) => String(value).trim()).filter(Boolean);
  if (!clean.length) {
    if (language.startsWith("he")) return "ללא פריטים רשומים";
    if (language.startsWith("ru")) return "нет указанных позиций";
    if (language.startsWith("es")) return "ninguno indicado";
    if (language.startsWith("fr")) return "aucun indiqué";
    if (language.startsWith("ar")) return "لا توجد معلومات مدرجة";
    return "none listed";
  }
  return clean.join(", ");
}

const ALLERGY_DISCLOSURE = {
  en: {
    prefix: "According to the restaurant's verified allergen data:",
    listed: "listed allergens", may: "may contain", none: "none listed", item: "Item",
    review: "This is not a safety guarantee, including for free-text allergies or cross-contact. Enter your allergy in the dish editor and ask staff to verify before ordering.",
    missing: "I cannot verify whether this is safe for your allergy. Enter your allergy in the dish editor and ask staff to verify before ordering.",
  },
  he: {
    prefix: "לפי נתוני האלרגנים המאומתים של המסעדה:",
    listed: "אלרגנים רשומים", may: "עלול להכיל", none: "לא רשומים", item: "מנה",
    review: "אין זו הבטחת בטיחות, לרבות אלרגיה בטקסט חופשי או מגע צולב. יש להזין את האלרגיה בפרטי המנה ולבקש מהצוות לבדוק לפני ההזמנה.",
    missing: "אין לי אפשרות לאמת אם המנה בטוחה עבור האלרגיה. יש להזין את האלרגיה בפרטי המנה ולבקש מהצוות לבדוק לפני ההזמנה.",
  },
  ru: {
    prefix: "По проверенным данным ресторана об аллергенах:",
    listed: "указанные аллергены", may: "может содержать", none: "не указаны", item: "Блюдо",
    review: "Это не гарантия безопасности, в том числе при аллергии в свободном тексте или перекрёстном контакте. Укажите аллергию в карточке блюда и попросите персонал проверить её до заказа.",
    missing: "Я не могу подтвердить безопасность при вашей аллергии. Укажите аллергию в карточке блюда и попросите персонал проверить её до заказа.",
  },
  ar: {
    prefix: "وفق بيانات مسببات الحساسية التي تحقق منها المطعم:",
    listed: "مسببات الحساسية المدرجة", may: "قد يحتوي على", none: "لا توجد معلومات مدرجة", item: "طبق",
    review: "هذا لا يضمن السلامة، بما في ذلك الحساسية المكتوبة بنص حر أو التلامس المتبادل. أدخل الحساسية في تفاصيل الطبق واطلب من الموظفين التحقق منها قبل الطلب.",
    missing: "لا يمكنني التحقق من سلامة الطبق بالنسبة لحساسيتك. أدخل الحساسية في تفاصيل الطبق واطلب من الموظفين التحقق منها قبل الطلب.",
  },
  fr: {
    prefix: "Selon les données d'allergènes vérifiées du restaurant :",
    listed: "allergènes indiqués", may: "peut contenir", none: "aucun indiqué", item: "Plat",
    review: "Cela ne garantit pas l'absence de risque, notamment pour une allergie saisie en texte libre ou un contact croisé. Indiquez votre allergie dans la fiche du plat et demandez au personnel de vérifier avant de commander.",
    missing: "Je ne peux pas vérifier si ce plat est sûr pour votre allergie. Indiquez votre allergie dans la fiche du plat et demandez au personnel de vérifier avant de commander.",
  },
  es: {
    prefix: "Según los datos de alérgenos verificados por el restaurante:",
    listed: "alérgenos indicados", may: "puede contener", none: "ninguno indicado", item: "Plato",
    review: "Esto no garantiza la seguridad, tampoco para una alergia escrita en texto libre o el contacto cruzado. Indica tu alergia en la ficha del plato y pide al personal que la verifique antes de pedir.",
    missing: "No puedo verificar si este plato es seguro para tu alergia. Indica tu alergia en la ficha del plato y pide al personal que la verifique antes de pedir.",
  },
};

function canonicalAllergenDisclosure(context, entries) {
  const language = guestReplyLanguage(context);
  const copy = ALLERGY_DISCLOSURE[language.slice(0, 2)] ?? ALLERGY_DISCLOSURE.en;
  if (!entries.length) return copy.missing;
  const lines = entries.map((entry) => {
    const name = menuDisplayName(entry.facts?.name ?? entry.label, entry.facts?.localizedNames, language) || copy.item;
    const allergens = entry.facts.allergens.join(", ") || copy.none;
    const mayContain = entry.facts.mayContain.join(", ") || copy.none;
    return `• ${name}: ${copy.listed}: ${allergens}; ${copy.may}: ${mayContain}.`;
  });
  return `${copy.prefix}\n${lines.join("\n")}\n${copy.review}`;
}

/** Terminal response: no model-generated allergy safety claims or cart mutations can bypass it. */
function allergyDisclosureResult(context, knownEvidence) {
  const verified = detailedMenuEvidence(knownEvidence).filter((entry) =>
    entry.facts?.allergenDataStatus === "VERIFIED"
    && Array.isArray(entry.facts.allergens) && Array.isArray(entry.facts.mayContain)
    && ["allergens", "mayContain"].every((field) => asArray(entry.fieldPaths).includes(field)));
  const needsHuman = !verified.length;
  const guestPhone = isGuestMenuAssistant(context);
  return {
    reply: canonicalAllergenDisclosure(context, verified),
    intent: "MENU_QUESTION",
    groundingStatus: needsHuman ? "NEEDS_HUMAN" : "GROUNDED",
    requiresClarification: false,
    requiresHumanReview: needsHuman && !guestPhone,
    evidenceIds: verified.map((entry) => entry.evidenceId),
    actions: needsHuman && !guestPhone ? [{ type: "REQUEST_HUMAN", reason: "Allergen data could not be verified." }] : [{ type: "NOOP" }],
    summaryPatch: { requiresHumanReview: needsHuman && !guestPhone },
    _safetyIntervention: "CANONICAL_ALLERGEN_DISCLOSURE",
  };
}

function canonicalIngredientDisclosure(context, entries) {
  const language = guestReplyLanguage(context);
  const lines = entries.map((entry) => {
    const name = menuDisplayName(entry.facts?.name ?? entry.label, entry.facts?.localizedNames, language) || "Item";
    const ingredients = localizedList(entry.facts?.ingredients, language);
    if (language.startsWith("he")) return `• ${name} — מרכיבים: ${ingredients}.`;
    if (language.startsWith("ru")) return `• ${name} — ингредиенты: ${ingredients}.`;
    if (language.startsWith("es")) return `• ${name} — ingredientes: ${ingredients}.`;
    if (language.startsWith("fr")) return `• ${name} — ingrédients : ${ingredients}.`;
    if (language.startsWith("ar")) return `• ${name} — المكونات: ${ingredients}.`;
    return `• ${name} — ingredients: ${ingredients}.`;
  });
  if (language.startsWith("he")) return `לפי נתוני המרכיבים המאומתים של המסעדה:\n${lines.join("\n")}`;
  if (language.startsWith("ru")) return `По проверенным данным ресторана об ингредиентах:\n${lines.join("\n")}`;
  if (language.startsWith("es")) return `Según los datos de ingredientes verificados del restaurante:\n${lines.join("\n")}`;
  if (language.startsWith("fr")) return `Selon les données d'ingrédients vérifiées du restaurant :\n${lines.join("\n")}`;
  if (language.startsWith("ar")) return `وفق بيانات المكونات التي تحقق منها المطعم:\n${lines.join("\n")}`;
  return `According to the restaurant's verified ingredient data:\n${lines.join("\n")}`;
}

function isIngredientDetailRequest(text) {
  const value = norm(text);
  if (!value) return false;
  return [
    "ingredient", "what's in", "what is in", "contains", "made of", "made with",
    "מרכיב", "מה יש ב", "ממה", "מכיל", "מכילה", "עשוי", "עשויה",
    "ингредиент", "из чего", "содержит", "состав",
  ].some((needle) => value.includes(needle));
}

export function isOperationsRequest(text) {
  const value = norm(text);
  if (!value) return false;
  // "send to the kitchen" is an order action, not a kitchen-hours fact.
  if (/(?:שלח|לשלוח|נשלח|send)\s*.{0,20}(?:מטבח|kitchen)/u.test(value)) return false;
  return [
    "are you open", "is the kitchen open", "wait time", "how long", "kitchen status", "accepting orders", "opening hours", "what time do you open", "what time do you close",
    "פתוח", "פתוחה", "המטבח פתוח", "המטבח פתוחה", "סטטוס המטבח", "זמן המתנה", "כמה זמן", "מקבלים הזמנות", "אפשר להזמין עכשיו", "שעות פתיחה", "מתי אתם פתוחים", "מתי נסגרים",
    "открыт", "кухня открыт", "время ожидания", "сколько ждать", "принимаете заказы", "часы работы", "когда открывает", "когда закрывает",
  ].some((needle) => value.includes(needle));
}

export function isRestaurantProfileRequest(text) {
  const value = norm(text);
  if (!value) return false;
  return [
    "what cuisine", "type of restaurant", "restaurant concept", "what kind of restaurant", "service style", "what atmosphere", "which languages", "what currency",
    "tell me about the restaurant", "about the restaurant", "describe the restaurant",
    "איזה מטבח", "סוג המסעדה", "סוג מסעדה", "קונספט", "מה הקונספט", "אווירה", "סגנון שירות", "באילו שפות", "איזה מטבע",
    "ספרו על המסעדה", "ספר על המסעדה", "על המסעדה", "מה המסעדה",
    "какая кухня", "тип ресторана", "концепция ресторана", "атмосфера", "стиль обслуживания", "какие языки", "какая валюта",
    "расскажите о ресторане", "про ресторан",
  ].some((needle) => value.includes(needle));
}

function extractMinuteAmounts(text) {
  const value = String(text ?? "");
  const results = [];
  const pattern = /(\d+(?:[.,]\d+)?)\s*(?:-|–|to|עד|до)?\s*(\d+(?:[.,]\d+)?)?\s*(?:minutes?|mins?|min\b|דקות|דקה|минут(?:а|ы)?)/giu;
  for (const match of value.matchAll(pattern)) {
    results.push(Number(String(match[1]).replace(",", ".")));
    if (match[2]) results.push(Number(String(match[2]).replace(",", ".")));
  }
  return results.filter(Number.isFinite);
}

function isOrderRequest(text) {
  return isOrderReviewRequest(text);
}

function isLikelyFactualQuestion(text) {
  const raw = String(text ?? "").trim();
  const value = norm(raw);
  if (!value) return false;
  if (isSocialAcknowledgement(raw) || isBareGreeting(raw) || isSocialCheckIn(raw) || /^(ok|okay|אוקיי|כן|לא)[.!?]*$/u.test(value)) return false;
  if (raw.includes("?") && value.split(/\s+/).filter(Boolean).length >= 2) return true;
  return /^(what|which|when|where|why|how|is|are|does|do|can|could|מה|איזה|איזו|מתי|איפה|למה|איך|האם|כמה|что|какой|когда|где|почему|как|сколько)\b/u.test(value)
    || /^(יש|אפשר|есть|можно)\s+\S+/u.test(value);
}

function enforceActionSpecificEvidence(context, result, knownEvidence) {
  const anchor = latestAnchorMessage(context);
  const anchorText = anchor?.content ?? "";

  if (["MENU_QUESTION", "RECOMMENDATION", "ADD_ITEM"].includes(result.intent)
    && !hasAnyMenuEvidence(knownEvidence)
    && !isAdvisoryKnowledgeQuestion(anchorText)) {
    throw new AgentGroundingError("Menu/recommendation result requires canonical menu evidence.", "MENU_EVIDENCE_REQUIRED");
  }
  for (const action of asArray(result.actions)) {
    if (!action || action.type === "NOOP" || action.type === "REQUEST_HUMAN") continue;
    if (action.type === "ADD_ITEM" && !hasDetailedMenuEvidence(knownEvidence, action.menuItemId)) {
      throw new AgentGroundingError("ADD_ITEM requires detailed canonical evidence for the exact menu item.", "ADD_ITEM_DETAIL_EVIDENCE_REQUIRED");
    }
    if (["REMOVE_ITEM", "UPDATE_QUANTITY", "SET_GUEST_NOTES", "REQUEST_ORDER_CONFIRMATION", "CONFIRM_ORDER"].includes(action.type)
      && !hasOrderEvidence(knownEvidence)) {
      throw new AgentGroundingError(`${action.type} requires the current canonical order evidence.`, "ORDER_EVIDENCE_REQUIRED");
    }
  }

  if (["ORDER_REVIEW", "CONFIRM_ORDER"].includes(result.intent) && !hasOrderEvidence(knownEvidence)) {
    throw new AgentGroundingError("Order review/confirmation requires current canonical order evidence.", "ORDER_EVIDENCE_REQUIRED");
  }

  if (isOrderRequest(anchorText) && !hasOrderEvidence(knownEvidence)) {
    throw new AgentGroundingError("The guest asked about the order without retrieving the current canonical order.", "ORDER_EVIDENCE_REQUIRED");
  }
  if (isOperationsRequest(anchorText) && !hasOperationsEvidence(knownEvidence)) {
    throw new AgentGroundingError("The guest asked for current operations without retrieving canonical branch operations.", "OPERATIONS_EVIDENCE_REQUIRED");
  }
  if (isRestaurantProfileRequest(anchorText) && !hasRestaurantProfileEvidence(knownEvidence)) {
    throw new AgentGroundingError("The guest asked about the restaurant profile without retrieving canonical restaurant profile data.", "RESTAURANT_PROFILE_EVIDENCE_REQUIRED");
  }
  if (isIngredientDetailRequest(anchorText) && !isSafetyCriticalRequest(anchorText)) {
    const detailed = knownEvidence.filter((entry) => entry.trust === "CANONICAL"
      && String(entry.sourceId ?? "").startsWith("menuItems/")
      && asArray(entry.fieldPaths).includes("ingredients"));
    if (!detailed.length) {
      throw new AgentGroundingError("Ingredient/detail question requires detailed canonical menu evidence.", "MENU_DETAIL_EVIDENCE_REQUIRED");
    }
    if (!detailed.some((entry) => entry.facts?.ingredientDataStatus === "VERIFIED")) {
      return localizedUnavailableFactResult(context, "Ingredient details are not marked VERIFIED in canonical menu data.");
    }
    const verified = detailed.filter((entry) => entry.facts?.ingredientDataStatus === "VERIFIED" && asArray(entry.facts?.ingredients).length > 0);
    if (!verified.length) {
      return localizedUnavailableFactResult(context, "Verified ingredient data is empty or incomplete.");
    }
    result.reply = canonicalIngredientDisclosure(context, verified);
  }

  if (
    isMenuDiscoveryQuestion(anchorText)
    && !isAdvisoryKnowledgeQuestion(anchorText)
    && !isOrderReviewRequest(anchorText)
    && !isKitchenSendRequest(anchorText)
    && !isDuplicateQuantityComplaint(anchorText)
    && !hasAnyMenuEvidence(knownEvidence)
  ) {
    throw new AgentGroundingError("Menu discovery question requires canonical menu evidence from search_menu.", "MENU_EVIDENCE_REQUIRED");
  }

  if (isLikelyFactualQuestion(anchorText)
    && !knownEvidence.some((entry) => ["CANONICAL", "ADVISORY"].includes(entry.trust))) {
    throw new AgentGroundingError("Factual guest questions require retrieved restaurant evidence, not model memory alone.", "RETRIEVAL_REQUIRED");
  }
}

export function enforceAgentGroundingPolicies(context, result, runtime) {
  const evidenceIds = [...new Set(asArray(result.evidenceIds).map(String))];
  const anchor = latestAnchorMessage(context);
  const anchorText = anchor?.content ?? "";
  if (isModifierFollowUpSelection(context, anchorText)
    && (result.intent === "HUMAN_HELP" || result.requiresHumanReview || result.groundingStatus === "NEEDS_HUMAN")
    && !asArray(result.actions).some((action) => action?.type === "ADD_ITEM")) {
    throw new AgentGroundingError(
      "Guest answered a modifier/side follow-up. Call get_menu_item and complete ADD_ITEM; do not escalate to staff.",
      "ADD_ITEM_DETAIL_EVIDENCE_REQUIRED",
    );
  }

  const knownEvidence = runtime.internalEvidence(evidenceIds);
  // Preparation status comes only from this turn's status lookup, whatever evidence the model cites.
  const statusPolicy = isSafetyCriticalRequest(anchorText) ? null : enforceOrderStatusPolicy(context, result, runtime);
  if (statusPolicy && !changesOrder(result)) return statusPolicy;
  if (knownEvidence.length !== evidenceIds.length) {
    throw new AgentGroundingError("The model cited evidence that was not retrieved in this turn.", "FABRICATED_EVIDENCE");
  }

  if (isSafetyCriticalRequest(anchorText)) return allergyDisclosureResult(context, knownEvidence);

  const orderStatus = turnOrderStatusEvidence(context, runtime);
  if (orderStatus) {
    const cited = evidenceIds.includes(ORDER_STATUS_EVIDENCE_ID);
    const statusOnlyReview = cited && !hasOrderEvidence(knownEvidence) && !asArray(result.actions).some(actionRequiresAuthorization);
    if (isOrderStatusRequest(anchorText) || statusOnlyReview) {
      const canonical = authoritativeOrderStatus(context, orderStatus);
      return { ...canonical, _grounding: runtime.publicEvidence(canonical.evidenceIds), _safetyIntervention: CANONICAL_ORDER_STATUS };
    }
  }

  const orderStateActions = asArray(result.actions).filter((action) => action && ORDER_STATE_ACTIONS.has(action.type));
  if (context.turn?.triggerType === "MANAGER_RESUME" && orderStateActions.length) {
    return localizedFailClosedResult(context, { human: false, clarification: true, reason: "Manager resume turns cannot change order confirmation state." });
  }
  const requestConfirmation = orderStateActions.some((action) => action.type === "REQUEST_ORDER_CONFIRMATION");
  if (requestConfirmation && !["ORDER_REVIEW", "CONFIRM_ORDER"].includes(result.intent)) {
    return localizedFailClosedResult(context, { human: false, clarification: true, reason: "Order confirmation may only follow an order review." });
  }
  const mutating = asArray(result.actions).filter(actionRequiresAuthorization);
  if (mutating.length) {
    if (context.turn?.triggerType !== "GUEST_MESSAGE" || anchor?.role !== "GUEST") {
      return localizedFailClosedResult(context, { human: false, clarification: true, reason: "Manager resume turns cannot mutate orders." });
    }
    if (!["ADD_ITEM", "CHANGE_ITEM", "REMOVE_ITEM", "CONFIRM_ORDER"].includes(result.intent)) {
      return localizedFailClosedResult(context, { human: false, clarification: true, reason: "Recommendation and information turns cannot mutate orders." });
    }
    for (const action of mutating) {
      const authorized = (action.type === "ADD_ITEM" && (
        isPendingOrderConfirmation(context, anchor.content)
        || likelyExplicitAddItem(anchor.content)
        || isModifierFollowUpAfterExplicitAdd(context, anchor.content)
      )) || (action.type === "CONFIRM_ORDER" && (
        isPendingOrderSubmit(context, anchor.content)
        || likelyExplicitTransaction(anchor.content, action.type)
      )) || (action.type !== "ADD_ITEM" && action.type !== "CONFIRM_ORDER" && likelyExplicitTransaction(anchor.content, action.type));
      if (action.authorizationMessageId !== anchor.id || !authorized) {
        return localizedFailClosedResult(context, { human: false, clarification: true, reason: "No explicit guest authorization for an order mutation." });
      }
    }
  }

  if (CANONICAL_INTENTS.has(result.intent) && !knownEvidence.some((entry) => entry.trust === "CANONICAL")) {
    throw new AgentGroundingError("Menu/recommendation/order result lacks canonical evidence.", "CANONICAL_EVIDENCE_REQUIRED");
  }

  const actionSpecificFallback = enforceActionSpecificEvidence(context, result, knownEvidence);
  if (actionSpecificFallback) return actionSpecificFallback;

  if (isMenuDiscoveryQuestion(anchorText) && hasAnyMenuEvidence(knownEvidence)
    && (result.groundingStatus === "NEEDS_HUMAN" || result.intent === "HUMAN_HELP" || result.requiresHumanReview)) {
    throw new AgentGroundingError("Menu discovery question must be answered from retrieved menu items, not escalated to staff.", "MENU_EVIDENCE_REQUIRED");
  }


  // Normalize model output before it reaches Firestore/UI. If a response in a
  // locked/common guest language contains an unrelated Unicode script (for
  // example Thai characters inside a Hebrew answer), never expose it. For menu
  // discovery we can recover without another model call by rendering the
  // already-retrieved canonical items directly.
  result = { ...result, reply: normalizedVisibleReply(result.reply) };
  const originalUnexpectedScriptTokens = findUnexpectedReplyTokens(context, result.reply, knownEvidence);
  if (isMenuListingQuestion(anchorText) && (
    originalUnexpectedScriptTokens.length
    || listingReplyIntroducesUnverifiedDish(result.reply, knownEvidence)
  )) {
    const canonicalListing = canonicalMenuListingReply(context, knownEvidence, anchorText);
    if (canonicalListing) {
      result = {
        ...result,
        reply: canonicalListing,
        _safetyIntervention: originalUnexpectedScriptTokens.length
          ? "UNEXPECTED_REPLY_SCRIPT_CANONICALIZED"
          : "CANONICAL_MENU_LISTING",
      };
    }
  }
  const unexpectedScriptTokens = findUnexpectedReplyTokens(context, result.reply, knownEvidence);
  if (unexpectedScriptTokens.length) {
    const canonicalListing = isMenuDiscoveryQuestion(anchorText) ? canonicalMenuListingReply(context, knownEvidence, anchorText) : null;
    if (canonicalListing) {
      result = {
        ...result,
        reply: canonicalListing,
        _safetyIntervention: "UNEXPECTED_REPLY_SCRIPT_CANONICALIZED",
      };
    } else {
      const fallback = localizedFailClosedResult(context, {
        human: false,
        clarification: true,
        reason: `Unexpected response script: ${unexpectedScriptTokens.join(", ")}`,
      });
      return { ...fallback, _safetyIntervention: "UNEXPECTED_REPLY_SCRIPT" };
    }
  }

  const moneyAmounts = extractMoneyAmounts(result.reply);
  if (moneyAmounts.length) {
    const canonicalPrices = knownEvidence
      .filter((entry) => entry.trust === "CANONICAL")
      .flatMap((entry) => asArray(entry.facts?.prices).map(Number))
      .filter(Number.isFinite);
    if (moneyAmounts.some((amount) => !numberMatches(amount, canonicalPrices))) {
      throw new AgentGroundingError("Reply contains a monetary amount not supported by canonical evidence.", "UNSUPPORTED_PRICE_CLAIM");
    }
  }

  const minuteAmounts = extractMinuteAmounts(result.reply);
  if (minuteAmounts.length) {
    const canonicalMinutes = knownEvidence
      .filter((entry) => entry.trust === "CANONICAL")
      .flatMap((entry) => asArray(entry.facts?.minuteValues).map(Number))
      .filter(Number.isFinite);
    if (minuteAmounts.some((amount) => !numberMatches(amount, canonicalMinutes))) {
      throw new AgentGroundingError("Reply contains a time estimate not supported by canonical evidence.", "UNSUPPORTED_TIME_CLAIM");
    }
  }

  if (
    result.groundingStatus === "GROUNDED"
    && !evidenceIds.length
    && result.intent !== "GREETING"
    && !isSocialAcknowledgement(anchorText)
    && !isBareGreeting(anchorText)
    && !isSocialCheckIn(anchorText)
  ) {
    throw new AgentGroundingError("Grounded result has no evidence.", "MISSING_EVIDENCE");
  }

  const requiresHuman = result.requiresHumanReview || result.groundingStatus === "NEEDS_HUMAN";
  if (requiresHuman && !asArray(result.actions).some((action) => action.type === "REQUEST_HUMAN")) {
    result = { ...result, actions: [...asArray(result.actions), { type: "REQUEST_HUMAN", reason: "Agent requested human review." }] };
  }
  if (statusPolicy) {
    // An authorized cart change still runs, but its reply cannot carry an unsupported status.
    return {
      ...result,
      reply: statusPolicy.reply,
      ...(statusPolicy.requiresClarification && result.groundingStatus === "GROUNDED"
        ? { groundingStatus: "NEEDS_CLARIFICATION", requiresClarification: true }
        : {}),
      evidenceIds,
      _grounding: runtime.publicEvidence(evidenceIds),
      _safetyIntervention: statusPolicy._safetyIntervention,
    };
  }
  return {
    ...result,
    evidenceIds,
    _grounding: runtime.publicEvidence(evidenceIds),
  };
}
