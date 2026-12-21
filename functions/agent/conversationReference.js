import { assistantAskedToConfirmOrder, isPendingOrderConfirmation, isPendingOrderSubmit } from "./modifierFollowUp.js";
import { isDuplicateQuantityComplaint, isKitchenSendRequest } from "./orderReview.js";
import { normalizeMenuText } from "./menuSearch.js";
import { languageFromGuestText, localizedNameValues, menuDisplayName } from "./menuNames.js";
import { splitDishCount, uncertainOrder } from "./orderUtterance.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function cleanString(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function menuItemIdFromEvidence(entry) {
  const sourceId = String(entry?.sourceId ?? "");
  const match = sourceId.match(/^menuItems\/(.+)$/u);
  return match ? String(match[1]).trim() : null;
}

function uniqueCandidates(rows) {
  const seen = new Set();
  const candidates = [];
  for (const row of rows) {
    const menuItemId = cleanString(row?.menuItemId);
    if (!menuItemId || seen.has(menuItemId)) continue;
    seen.add(menuItemId);
    candidates.push({
      menuItemId,
      name: cleanString(row?.name) ?? "",
    });
    if (candidates.length >= 8) break;
  }
  return candidates;
}

const IDENTITY_EQUIVALENCE_GROUPS = [
  ["salmon", "סלמון"],
  ["tuna", "טונה"],
  ["burger", "hamburger", "המבורגר"],
  ["pasta", "פסטה"],
  ["salad", "סלט"],
  ["fish", "דג", "דגים"],
  ["chicken", "עוף"],
  ["schnitzel", "שניצל"],
  ["steak", "סטייק"],
  ["dessert", "קינוח", "קינוחים"],
  ["pizza", "פיצה"],
  ["fries", "chips", "ציפס", "צ'יפס"],
];

const IDENTITY_EQUIVALENTS = new Map();
for (const group of IDENTITY_EQUIVALENCE_GROUPS) {
  const canonical = group[0];
  for (const value of group) IDENTITY_EQUIVALENTS.set(normalizeMenuText(value), canonical);
}

const IDENTITY_STOP_WORDS = new Set([
  "את", "לי", "לנו", "בבקשה", "להזמנה", "שלי", "שלנו",
  "the", "a", "an", "my", "our", "please", "order", "to",
]);

function normalizeIdentityToken(value) {
  let token = normalizeMenuText(value).replace(/[^\p{L}\p{N}'’-]+/gu, "");
  if (!token) return token;
  // Prefer the full token first so phrases like "המבורגר" stay intact.
  if (IDENTITY_EQUIVALENTS.has(token)) return IDENTITY_EQUIVALENTS.get(token);
  // Hebrew definite article: "הפילה" must match dish tokens like "פילה".
  if (token.startsWith("ה") && token.length > 2) {
    const bare = token.slice(1);
    return IDENTITY_EQUIVALENTS.get(bare) ?? bare;
  }
  return token;
}

function identityTokens(value) {
  return normalizeMenuText(value)
    .replace(/[^\p{L}\p{N}'’-]+/gu, " ")
    .split(/\s+/u)
    .map(normalizeIdentityToken)
    .filter((token) => token && !IDENTITY_STOP_WORDS.has(token));
}

function itemIdentityTokens(item) {
  return new Set([
    ...identityTokens(item?.name),
    ...localizedNameValues(item?.localizedNames).flatMap(identityTokens),
    ...asArray(item?.aliases).flatMap(identityTokens),
  ]);
}

function identityPhrase(value) {
  return identityTokens(value).join(" ");
}

function namedTargetMatches(target, catalog) {
  const targetTokens = [...new Set(identityTokens(target))];
  if (!targetTokens.length) return [];
  return asArray(catalog).filter((item) => {
    const itemTokens = itemIdentityTokens(item);
    return targetTokens.every((token) => itemTokens.has(token));
  });
}

/** A full name or alias equals the guest's phrase, so "פפסי" does not select "פפסי מקס". */
export function exactNamedTargetMatches(target, catalog) {
  const phrase = identityPhrase(target);
  if (!phrase) return [];
  return asArray(catalog).filter((item) => {
    const phrases = [item?.name, ...localizedNameValues(item?.localizedNames), ...asArray(item?.aliases)].map(identityPhrase).filter(Boolean);
    return phrases.includes(phrase);
  });
}

/**
 * Canonicalize a spoken add name. Exact identity wins; otherwise a unique
 * token match is allowed so "טרטר" can select "טרטר דג ים" when that dish
 * is the only catalog hit. Ambiguous fragments stay unresolved.
 */
export function canonicalNamedTargetMatches(target, catalog) {
  const exact = exactNamedTargetMatches(target, catalog);
  if (exact.length) return exact;
  return namedTargetMatches(target, catalog);
}

const DEICTIC_OR_ADD_ONLY_TARGETS = new Set([
  "זה", "אותו", "אותה", "אחד כזה", "אחת כזאת", "כזה", "כזאת", "להזמנה", "להוסיף",
  "it", "this", "that", "one", "this one", "that one", "to my order", "to the order", "add", "order",
  "это", "его", "её",
]);

const SHORT_FILLER_RE = /^(?:רגע|רגע אחד|שניה|שנייה|חכה|חכי|חכו|wait|wait a sec|one sec|one moment|hold on|hmm+|um+|uh+|אוקיי|okay|ok|טוב)[.!?]*$/u;
const SOCIAL_ACKNOWLEDGEMENT_RE = /^(?:תודה(?:\s+רבה)?(?:\s+(?:לך|לכם|לכן))?|thanks(?:\s+(?:a\s+lot|so\s+much|you(?:\s+(?:so|very)\s+much)?))?|thank\s+you(?:\s+(?:so|very)\s+much)?|thx|ty|спасибо(?:\s+большое)?)(?:\s*[.!?…]+)?$/u;
const BARE_GREETING_RE = /^(?:שלום|היי|הי|hello|hi(?:\s+there)?|hey(?:\s+there)?|good\s+(?:morning|afternoon|evening)|bonjour|привет|здравствуйте)(?:\s*[.!?…]+)?$/u;
const SOCIAL_CHECK_IN_RE = /^(?:מה\s+נשמע|מה\s+שלומ(?:ך|כם|כן)|איך\s+את(?:ה|ם|ן)|הכל\s+טוב|how(?:'s|\s+is|\s+are)?\s+(?:it\s+going|you(?:\s+doing)?)|what(?:'s|\s+is)\s+up|how\s+goes\s+it|как\s+дела|как\s+вы)(?:\s*[.!?…]+)?$/u;

function isShortFiller(text) {
  return SHORT_FILLER_RE.test(normalizeMenuText(text));
}

/** Bare thanks / you're-welcome turns are social, not menu or order facts. */
export function isSocialAcknowledgement(text) {
  return SOCIAL_ACKNOWLEDGEMENT_RE.test(normalizeMenuText(text)) || /^(?:merci|gracias|شكرا|شكرًا)[!.]*$/iu.test(text);
}

/** Bare hello/hi turns are greetings, not menu or order facts. */
export function isBareGreeting(text) {
  return BARE_GREETING_RE.test(normalizeMenuText(text)) || /^(?:hola|مرحبا|مرحبًا|السلام عليكم)[!.]*$/iu.test(text);
}

/** Casual "how's it going?" turns are social check-ins, not menu or order facts. */
export function isSocialCheckIn(text) {
  return SOCIAL_CHECK_IN_RE.test(normalizeMenuText(text));
}

function isServerResolvedSocialTurn(text) {
  return isSocialAcknowledgement(text) || isBareGreeting(text) || isSocialCheckIn(text);
}

function guestAnchorText(context) {
  return String(
    context?.turn?.anchorText
    ?? asArray(context?.recentMessages).find((message) => message.id === context?.turn?.anchorMessageId)?.content
    ?? "",
  ).trim();
}

function looksLikeQuestionOrDiscovery(value) {
  const normalized = normalizeMenuText(value);
  return /[?]/.test(String(value ?? ""))
    || /(?:לדעת|לשמוע|לשאול|איזה |מה יש|בתפריט)/u.test(normalized)
    || /\b(?:what|which|do you have|to know|to hear)\b/u.test(normalized);
}

function cleanNamedTarget(value) {
  let target = String(value ?? "").trim();
  target = target.replace(/^[,.:;!\-\s]+|[,.:;!?\-\s]+$/gu, "");
  target = target.replace(/^(?:לי|לנו)\s+/u, "");
  target = target.replace(/^את\s+/u, "");
  target = target.replace(/\s+להזמנה$/u, "");
  target = target.replace(/\s+(?:to\s+(?:my|the|our)\s+order)$/u, "");
  target = target.replace(/^(?:the|a|an)\s+/u, "");
  target = target.replace(/\s+please$/u, "");
  // "פפסי אחד" names Pepsi. The count is not part of the dish.
  target = target.replace(/(?:^|\s)(?:אחד|אחת|one)(?=\s|$)/gu, " ").replace(/\s+/g, " ").trim();
  const normalized = normalizeMenuText(target);
  if (!target || DEICTIC_OR_ADD_ONLY_TARGETS.has(normalized)) return null;
  if (/^(?:להוסיף|add|order)\b/u.test(normalized)) return null;
  return target;
}

function extractNamedAdd(text) {
  const value = normalizeMenuText(text);
  if (!value || uncertainOrder(text) || looksLikeQuestionOrDiscovery(value)) return null;
  const patterns = [
    /^(?:אוקיי[,.!\s-]*)?(?:תוסיף|תוסיפי|תוסיפו|תביא|תביאי|תביאו|תזמין|תזמיני|תזמינו)\s+(.+)$/u,
    /^(?:אוקיי[,.!\s-]*)?(?:אקח|ניקח)\s+(.+)$/u,
    /^(?:אני\s+אקח|אנחנו\s+ניקח)\s+(.+)$/u,
    /^(?:אני|אנחנו)\s+רוצ(?:ה|ים|ות)\s+להוסיף\s+(.+)$/u,
    /^(?:אוקיי[,.!\s-]*)?(?:אני|אנחנו)\s+רוצ(?:ה|ים|ות)\s+(?:את\s+)?(.+)$/u,
    /^(?:(?:ok(?:ay)?|please)[,.!\s-]*)?(?:add|order|ajoute|ajoutez|añade|agrega|أضف)\s+(.+)$/u,
    /^(?:ok(?:ay)?[,.!\s-]*)?(?:get|give)\s+me\s+(.+)$/u,
    /^(?:i|we)(?:'|’)ll\s+(?:have|take)\s+(.+)$/u,
    /^(?:i|we)\s+will\s+(?:have|take)\s+(.+)$/u,
    /^(?:ok(?:ay)?[,.!\s-]*)?(?:i|we)\s+(?:want|would like)\s+(.+)$/u,
    /^(?:i|we)(?:'|’)d\s+like\s+(.+)$/u,
    /^(?:хорошо[,.!\s-]*)?(?:добавь|добавьте|закажи|закажите|принеси|принесите)\s+(.+)$/u,
    /^(?:я\s+возьму|мы\s+возьмем)\s+(.+)$/u,
    /^(?:я|мы)\s+хоч(?:у|им)\s+(.+)$/u,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (!match) continue;
    const target = cleanNamedTarget(match[1]);
    if (target) return splitDishCount(target);
  }
  return null;
}

const DETAIL_GENERIC_TARGETS = new Set([
  "מסעדה", "המסעדה", "מקום", "המקום", "תפריט", "התפריט",
  "restaurant", "the restaurant", "menu", "the menu",
  "ресторан", "меню",
]);

function stripLeadingHebrewArticle(value) {
  return String(value ?? "").replace(/^ה(?=\p{L})/u, "");
}

/**
 * "ספר לי על הטרטר" / "tell me about the tartare" names one dish.
 * Restaurant and menu questions stay on their own paths.
 */
function extractNamedDetailTarget(text) {
  const value = normalizeMenuText(text);
  if (!value || value.length > 180) return null;
  const patterns = [
    /^(?:כן[,.!\s]*)?(?:ספר|ספרי|תספר|תספרי|ספרו|תספרו)\s+(?:לי\s+)?על\s+(.+)$/u,
    /^(?:כן[,.!\s]*)?(?:פרטים|פירוט)\s+על\s+(.+)$/u,
    /^(?:yes[,.!\s]*)?(?:tell me about|what(?:'|’)s in|what is in|describe)\s+(?:the\s+)?(.+)$/u,
    /^(?:да[,.!\s]*)?(?:расскажи(?:те)?\s+(?:про|о)|что\s+в)\s+(.+)$/u,
  ];
  for (const pattern of patterns) {
    const match = value.match(pattern);
    if (!match) continue;
    const rawTarget = cleanNamedTarget(match[1]);
    if (!rawTarget) return null;
    const target = stripLeadingHebrewArticle(rawTarget);
    const normalizedTarget = normalizeMenuText(target);
    if (
      !target
      || DETAIL_GENERIC_TARGETS.has(normalizeMenuText(rawTarget))
      || DETAIL_GENERIC_TARGETS.has(normalizedTarget)
      || !identityTokens(target).length
    ) {
      return null;
    }
    return target;
  }
  return null;
}

function extractBareNamedDish(text) {
  const raw = String(text ?? "").trim();
  let value = normalizeMenuText(raw);
  // "כן פילה" after a menu listing is a short named follow-up, not a bare yes.
  value = value.replace(/^(?:כן|yes|yep|sure|ok(?:ay)?)[,.!\s]+/u, "").trim();
  if (!value || value.length > 48 || looksLikeQuestionOrDiscovery(raw)) return null;
  const wordCount = value.split(/\s+/).filter(Boolean).length;
  if (wordCount < 1 || wordCount > 4) return null;
  if (isShortFiller(value) || isServerResolvedSocialTurn(value) || /^(?:כן|לא|yes|no|yep|sure)$/u.test(value)) return null;
  const target = cleanNamedTarget(value);
  if (!target || !identityTokens(target).length) return null;
  return target;
}

/** Normalize the optional Firestore conversation focus into a safe server shape. */
export function mapConversationFocus(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidates = uniqueCandidates(asArray(value.candidates));
  const primaryMenuItemId = cleanString(value.primaryMenuItemId);
  const primaryMenuItemName = cleanString(value.primaryMenuItemName);
  const sourceAssistantMessageId = cleanString(value.sourceAssistantMessageId);

  if (primaryMenuItemId && !candidates.some((candidate) => candidate.menuItemId === primaryMenuItemId)) {
    candidates.unshift({ menuItemId: primaryMenuItemId, name: primaryMenuItemName ?? "" });
  }
  const trimmed = candidates.slice(0, 8);
  if (!trimmed.length || !sourceAssistantMessageId) return null;

  return {
    primaryMenuItemId: primaryMenuItemId && trimmed.some((candidate) => candidate.menuItemId === primaryMenuItemId)
      ? primaryMenuItemId
      : (trimmed.length === 1 ? trimmed[0].menuItemId : null),
    primaryMenuItemName: primaryMenuItemId
      ? (primaryMenuItemName ?? trimmed.find((candidate) => candidate.menuItemId === primaryMenuItemId)?.name ?? "")
      : (trimmed.length === 1 ? trimmed[0].name : null),
    candidates: trimmed,
    sourceAssistantMessageId,
    updatedAt: value.updatedAt ?? null,
  };
}
/**
 * Derive the next conversational menu focus from the canonical evidence cited by
 * the assistant. No menu evidence means the previous focus is deliberately
 * cleared so a later "add it" cannot accidentally refer to a stale dish.
 */
export function deriveConversationFocus(result, assistantMessageId) {
  const assistantId = cleanString(assistantMessageId);
  if (!assistantId) return null;

  const evidenceCandidates = asArray(result?._grounding).flatMap((entry) => {
    const menuItemId = menuItemIdFromEvidence(entry);
    if (!menuItemId) return [];
    return [{ menuItemId, name: String(entry?.label ?? "").trim() }];
  });

  const actionIds = asArray(result?.actions)
    .filter((action) => action?.type === "ADD_ITEM" && cleanString(action?.menuItemId))
    .map((action) => String(action.menuItemId));

  const candidates = uniqueCandidates(evidenceCandidates);
  if (!candidates.length) return null;

  let primaryMenuItemId = null;
  const uniqueActionIds = [...new Set(actionIds)];
  if (uniqueActionIds.length === 1 && candidates.some((candidate) => candidate.menuItemId === uniqueActionIds[0])) {
    primaryMenuItemId = uniqueActionIds[0];
  } else if (candidates.length === 1) {
    primaryMenuItemId = candidates[0].menuItemId;
  }

  const primary = candidates.find((candidate) => candidate.menuItemId === primaryMenuItemId) ?? null;
  return {
    primaryMenuItemId,
    primaryMenuItemName: primary?.name ?? null,
    candidates,
    sourceAssistantMessageId: assistantId,
  };
}

function focusIsFresh(context, focus) {
  if (!focus?.sourceAssistantMessageId) return false;
  const messages = asArray(context?.recentMessages);
  const anchorId = cleanString(context?.turn?.anchorMessageId);
  const anchorIndex = messages.findIndex((message) => message.id === anchorId);
  if (anchorIndex < 0) return false;
  for (let index = anchorIndex - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "ASSISTANT" && message.id === focus.sourceAssistantMessageId) return true;
    if (message?.role === "ASSISTANT" && assistantAskedToConfirmOrder(message.content)) continue;
    if (message?.role === "ASSISTANT" || message?.role === "STAFF") return false;
    if (message?.role === "GUEST" && !isShortFiller(message.content)) return false;
  }
  return false;
}

/**
 * Detect short, deictic follow-ups that naturally refer to the immediately
 * preceding dish discussion. Keep this intentionally conservative: generic
 * "I want..." without a pronoun/add-to-order phrase is not enough.
 */
export function detectConversationReferenceIntent(text) {
  const value = normalizeMenuText(text);
  if (!value || value.length > 180) return null;
  if (isServerResolvedSocialTurn(value) || isShortFiller(value)) return null;

  const namedTarget = extractNamedAdd(value)?.target;
  if (namedTarget) return { directAdd: true, namedTarget };

  const directAddPatterns = [
    /(?:^|\s)(?:תוסיף|תוסיפי|תוסיפו)(?:\s+(?:לי|לנו))?(?:\s+(?:את\s+)?(?:זה|אותו|אותה|אחד\s+כזה|אחת\s+כזאת))?(?:\s+להזמנה)?(?:$|[.!?])/u,
    /(?:אני|אנחנו)\s+רוצ(?:ה|ים|ות)\s+להוסיף(?:\s+(?:את\s+)?(?:זה|אותו|אותה))?\s+להזמנה/u,
    /(?:אקח|ניקח)(?:\s+(?:את\s+)?(?:זה|אותו|אותה|אחד\s+כזה|אחת\s+כזאת))(?=$|[.!?\s])/u,
    /\b(?:add|put)\s+(?:it|this|that)(?:\s+to\s+(?:my|the)\s+order)?\b/u,
    /\b(?:i(?:'|’)ll|we(?:'|’)ll)\s+(?:have|take)\s+(?:it|this|that|one)\b/u,
    /\b(?:add|put)\s+(?:this|that)\s+(?:in|on)\s+(?:my|the)\s+order\b/u,
    /^(?:добавь|добавьте)(?:\s+(?:это|его|её))?(?:\s+в\s+заказ)?[.!?]*$/u,
    /(?:я\s+возьму|мы\s+возьмем|возьму)(?:\s+(?:это|его|её))\b/u,
  ];
  if (directAddPatterns.some((pattern) => pattern.test(value))) return { directAdd: true };

  const referenceOnlyPatterns = [
    /^(?:כן[,.!\s]*)?(?:את\s+זה|אותו|אותה|אחד\s+כזה|אחת\s+כזאת|כזה|כזאת)[.!?]*$/u,
    /(?:אני|אנחנו)\s+רוצ(?:ה|ים|ות)\s+(?:את\s+זה|אותו|אותה|אחד\s+כזה|אחת\s+כזאת)/u,
    /\b(?:i|we)\s+(?:want|would like)\s+(?:it|this|that|one)\b/u,
    /^(?:yes[,!\s]*)?(?:it|this|that|that one|one of those)[.!?]*$/u,
    /(?:я|мы)\s+хоч(?:у|им)\s+(?:это|его|её)/u,
  ];
  if (referenceOnlyPatterns.some((pattern) => pattern.test(value))) return { directAdd: false };

  const detailTarget = extractNamedDetailTarget(value);
  if (detailTarget) return { directAdd: false, namedTarget: detailTarget, detail: true };

  const bareTarget = extractBareNamedDish(value);
  if (bareTarget) {
    // "כן פילה" after a listing is an add confirmation, not a menu-detail ask.
    const affirmed = /^(?:כן|yes|yep|sure|ok(?:ay)?)[,.!\s]+/u.test(value);
    return { directAdd: affirmed, namedTarget: bareTarget };
  }
  return null;
}

/**
 * Menu items whose name/alias literally appears in assistant text.
 * Longer labels win over shorter nested ones ("חומוס הבית" over "חומוס").
 */
export function catalogItemsMentionedInText(text, catalog) {
  const haystack = normalizeMenuText(text);
  if (!haystack) return [];

  const hits = [];
  for (const item of asArray(catalog)) {
    const labels = [cleanString(item?.name), ...asArray(item?.aliases).map(cleanString)]
      .filter(Boolean)
      .map((label) => normalizeMenuText(label))
      .filter((label) => label.length >= 3);
    const matchedLabel = labels
      .filter((label) => haystack.includes(label))
      .sort((left, right) => right.length - left.length)[0];
    if (matchedLabel) hits.push({ item, matchedLabel });
  }

  return hits
    .filter((hit) => {
      const longerLabels = hits
        .filter((other) => other !== hit
          && other.matchedLabel.length > hit.matchedLabel.length
          && other.matchedLabel.includes(hit.matchedLabel))
        .map((other) => other.matchedLabel);
      if (!longerLabels.length) return true;
      // "פפסי או פפסי מקס" names both. "פפסי מקס" alone does not also name "פפסי".
      let remainder = haystack;
      for (const longer of longerLabels) remainder = remainder.split(longer).join("\u0000");
      return remainder.includes(hit.matchedLabel);
    })
    .map((hit) => hit.item);
}

function precedingAssistantMessage(context) {
  const messages = asArray(context?.recentMessages);
  const anchorId = cleanString(context?.turn?.anchorMessageId);
  const anchorIndex = messages.findIndex((message) => message.id === anchorId);
  if (anchorIndex < 0) return null;
  for (let index = anchorIndex - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "ASSISTANT") {
      return {
        id: cleanString(message.id),
        content: String(message.content ?? "").trim(),
      };
    }
    if (message?.role === "STAFF") return null;
    if (message?.role === "GUEST" && !isShortFiller(message.content)) return null;
  }
  return null;
}

/**
 * Resolve "add it / I want that" against the immediately preceding canonical
 * menu focus before asking Gemini to reason about the reference.
 */
export async function prefetchConversationReference(context, { execute, getCatalog }) {
  const guestText = guestAnchorText(context);
  if (isServerResolvedSocialTurn(guestText)) return null;
  if (
    isPendingOrderSubmit(context, guestText)
    || isKitchenSendRequest(guestText)
    || isDuplicateQuantityComplaint(guestText)
  ) {
    return null;
  }
  const pendingAdd = isPendingOrderConfirmation(context, guestText);
  const detectedIntent = detectConversationReferenceIntent(guestText);
  // "תוסיפי פפסי אחד" during a yes/add prompt still names Pepsi. A bare "כן" or "תוסיפי" does not.
  const intent = detectedIntent?.namedTarget
    ? { ...detectedIntent, directAdd: detectedIntent.directAdd === true || pendingAdd }
    : pendingAdd
      ? { directAdd: true }
      : detectedIntent;
  if (!intent) return null;

  const focus = mapConversationFocus(context?.session?.conversationFocus);
  const freshFocus = focus && (pendingAdd || focusIsFresh(context, focus)) ? focus : null;
  if (!guestText) return null;

  const catalog = await getCatalog();
  const priorAssistant = precedingAssistantMessage(context);
  let sourceAssistantMessageId = freshFocus?.sourceAssistantMessageId ?? priorAssistant?.id ?? null;

  async function resolved(menuItemId, fallbackName = "") {
    const menuDetail = await execute("get_menu_item", { menuItemId });
    if (!menuDetail?.found || !menuDetail.item) return null;
    return {
      kind: "CONVERSATION_REFERENCE_RESOLVED",
      directAdd: intent.directAdd,
      detail: intent.detail === true,
      namedTarget: intent.namedTarget ?? null,
      sourceAssistantMessageId,
      menuItemId,
      menuItemName: menuDetail.item.name || fallbackName || "",
      menuDetail,
    };
  }

  async function ambiguous(candidates) {
    const candidateDetails = [];
    for (const candidate of candidates.slice(0, 6)) {
      const menuItemId = cleanString(candidate?.menuItemId ?? candidate?.id);
      if (!menuItemId) continue;
      const detail = await execute("get_menu_item", { menuItemId });
      if (!detail?.found || !detail.item) continue;
      candidateDetails.push({
        menuItemId,
        name: detail.item.name || candidate.name || "",
        available: detail.item.available !== false,
        evidenceId: detail.evidenceId,
      });
    }
    if (candidateDetails.length === 1) {
      return resolved(candidateDetails[0].menuItemId, candidateDetails[0].name);
    }
    if (candidateDetails.length < 2) return null;
    return {
      kind: "CONVERSATION_REFERENCE_AMBIGUOUS",
      directAdd: intent.directAdd,
      detail: intent.detail === true,
      namedTarget: intent.namedTarget ?? null,
      sourceAssistantMessageId,
      candidates: candidateDetails,
    };
  }

  // Explicitly named order commands ("תוסיף את הסלמון", "add the salmon")
  // are resolved deterministically. Prefer the immediately preceding canonical
  // focus when it matches the named target; otherwise search menu identities
  // (name + aliases) only. Never use descriptions/categories for identity
  // matching because that can turn "salmon" into an unrelated fish dish.
  if (intent.namedTarget) {
    const exactMatches = exactNamedTargetMatches(intent.namedTarget, catalog);
    if (exactMatches.length === 1) {
      return resolved(String(exactMatches[0].id), String(exactMatches[0].name ?? ""));
    }
    if (exactMatches.length > 1) return ambiguous(exactMatches);

    if (freshFocus) {
      const focusIds = new Set(freshFocus.candidates.map((candidate) => candidate.menuItemId));
      const focusCatalog = asArray(catalog).filter((item) => focusIds.has(String(item?.id ?? "")));
      const focusMatches = namedTargetMatches(intent.namedTarget, focusCatalog);
      if (focusMatches.length === 1) {
        return resolved(String(focusMatches[0].id), freshFocus.candidates.find((row) => row.menuItemId === String(focusMatches[0].id))?.name ?? "");
      }
      if (focusMatches.length > 1) {
        return ambiguous(focusMatches);
      }
    }

    // Guest menu threads do not persist conversationFocus. Prefer dishes the
    // previous assistant turn literally listed before searching the whole catalog.
    if (priorAssistant?.content) {
      const mentioned = catalogItemsMentionedInText(priorAssistant.content, catalog);
      if (mentioned.length) {
        const mentionMatches = namedTargetMatches(intent.namedTarget, mentioned);
        if (mentionMatches.length === 1) {
          sourceAssistantMessageId = priorAssistant.id;
          return resolved(String(mentionMatches[0].id), String(mentionMatches[0].name ?? ""));
        }
        if (mentionMatches.length > 1) {
          sourceAssistantMessageId = priorAssistant.id;
          return ambiguous(mentionMatches);
        }
      }
    }

    const matches = namedTargetMatches(intent.namedTarget, catalog);
    if (matches.length === 1) return resolved(String(matches[0].id), String(matches[0].name ?? ""));
    if (matches.length > 1) return ambiguous(matches);
    return null;
  }

  // Pure deictic references ("add it", "תוסיף את זה") prefer stored canonical
  // focus. When a KB/advisory reply named a menu dish without writing focus
  // (signature dish → חומוס הבית), infer from the preceding assistant text.
  if (!freshFocus) {
    if (!priorAssistant?.content) return null;
    const mentioned = catalogItemsMentionedInText(priorAssistant.content, catalog);
    if (mentioned.length === 1) {
      sourceAssistantMessageId = priorAssistant.id;
      return resolved(String(mentioned[0].id), String(mentioned[0].name ?? ""));
    }
    if (mentioned.length > 1) {
      sourceAssistantMessageId = priorAssistant.id;
      return ambiguous(mentioned);
    }
    return null;
  }

  if (freshFocus.primaryMenuItemId) {
    return resolved(freshFocus.primaryMenuItemId, freshFocus.primaryMenuItemName ?? "");
  }

  return ambiguous(freshFocus.candidates);
}

function requiredModifiersMissing(modifierGroups) {
  return asArray(modifierGroups).filter((group) => {
    const min = Number(group?.minSelections ?? 0);
    return group?.required === true || min > 0;
  });
}

/**
 * When the server already resolved a yes/add-it phrase to one canonical dish
 * with no missing required modifiers, complete ADD_ITEM without another model hop.
 */
export function buildResolvedDirectAddResult(context, prefetch) {
  if (prefetch?.kind !== "CONVERSATION_REFERENCE_RESOLVED" || prefetch.directAdd !== true) return null;
  const item = prefetch.menuDetail?.item;
  const menuItemId = cleanString(item?.menuItemId ?? prefetch.menuItemId);
  const evidenceId = cleanString(prefetch.menuDetail?.evidenceId);
  const anchorId = cleanString(context?.turn?.anchorMessageId);
  if (!item || !menuItemId || !evidenceId || !anchorId || item.available === false) return null;
  if (requiredModifiersMissing(item.modifierGroups).length) return null;
  const anchor = guestAnchorText(context);
  if (uncertainOrder(anchor)) return null;
  const quantity = extractNamedAdd(anchor)?.quantity ?? 1;
  if (quantity < 1 || quantity > 20) return null;

  const language = String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
  const name = menuDisplayName(item.name ?? prefetch.menuItemName, item.localizedNames, language) || (language.startsWith("he") ? "המנה" : "the dish");
  const reply = language.startsWith("ru")
    ? `Добавил ${name} в заказ.`
    : language.startsWith("en")
      ? `I've added ${name} to your order.`
      : `בשמחה, הוספתי את ${name} להזמנה.`;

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
      modifierOptionIds: [],
      specialInstructions: "",
      authorizationMessageId: anchorId,
    }],
    summaryPatch: {},
  };
}
function dishDetailLanguage(context) {
  return String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
}

function formatDishPrice(price, currency, language) {
  const amount = Number(price);
  if (!Number.isFinite(amount)) return "";
  const code = String(currency ?? "ILS").toUpperCase();
  if (code === "ILS") return language.startsWith("he") ? `${amount} ₪` : `₪${amount}`;
  return `${amount} ${code}`;
}

/**
 * Answer "tell me about <dish>" from the canonical name, price, and description.
 * Missing description stays honest. Never invent ingredients.
 */
export function buildResolvedDishDetailResult(context, prefetch) {
  if (prefetch?.kind !== "CONVERSATION_REFERENCE_RESOLVED" || prefetch.detail !== true) return null;
  const item = prefetch.menuDetail?.item;
  const evidenceId = cleanString(prefetch.menuDetail?.evidenceId);
  if (!item || !evidenceId || item.available === false) return null;
  const language = dishDetailLanguage(context);
  const name = menuDisplayName(item.name ?? prefetch.menuItemName, item.localizedNames, language);
  if (!name) return null;
  const description = cleanString(item.description);
  const priceText = formatDishPrice(item.price, item.currency, language);
  const heading = priceText ? `${name} — ${priceText}` : name;
  let reply;
  if (language.startsWith("ru")) {
    reply = description
      ? `${heading}. ${description}`
      : `${heading}. В меню нет дополнительного описания этого блюда.`;
  } else if (language.startsWith("en")) {
    reply = description
      ? `${heading}. ${description}`
      : `${heading}. This menu item has no extra description.`;
  } else {
    reply = description
      ? `${heading}. ${description}`
      : `${heading}. אין תיאור נוסף למנה הזאת בתפריט.`;
  }
  return {
    reply,
    intent: "MENU_QUESTION",
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: [evidenceId],
    actions: [{ type: "NOOP" }],
    summaryPatch: {},
  };
}

export function buildAmbiguousDishDetailResult(context, prefetch) {
  if (prefetch?.kind !== "CONVERSATION_REFERENCE_AMBIGUOUS" || prefetch.detail !== true) return null;
  const candidates = asArray(prefetch.candidates).filter((candidate) => cleanString(candidate?.name) && cleanString(candidate?.evidenceId));
  if (candidates.length < 2) return null;
  const language = dishDetailLanguage(context);
  const names = candidates.map((candidate) => candidate.name).join(", ");
  const reply = language.startsWith("ru")
    ? `Под это название подходит несколько блюд: ${names}. О каком рассказать?`
    : language.startsWith("en")
      ? `A few dishes match that: ${names}. Which one should I describe?`
      : `יש כמה מנות שמתאימות: ${names}. על איזו מהן לספר?`;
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

function socialReplyLanguage(context, guestText) {
  return languageFromGuestText(guestText, context?.session?.currentGuestLanguage || context?.session?.language)
    || String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
}

/**
 * Thanks / polite closers, bare greetings, and casual check-ins must not go
 * through the model. Gemini often times out on concurrent social turns, and
 * "you're welcome" is frequently marked GROUNDED with no evidence so safety
 * fail-closes.
 */
export function buildSocialAcknowledgementResult(context) {
  const guestText = guestAnchorText(context);
  const language = socialReplyLanguage(context, guestText);
  const greeting = isBareGreeting(guestText);
  const checkIn = isSocialCheckIn(guestText);
  if (!greeting && !checkIn && !isSocialAcknowledgement(guestText)) return null;

  const localized = {
    es: ["¡Hola! ¿En qué puedo ayudarte?", "¡Muy bien, gracias! ¿En qué puedo ayudarte?", "¡De nada!"],
    fr: ["Bonjour ! Comment puis-je vous aider ?", "Très bien, merci ! Comment puis-je vous aider ?", "Avec plaisir !"],
    ar: ["أهلًا! كيف يمكنني المساعدة؟", "بخير، شكرًا! كيف يمكنني المساعدة؟", "على الرحب والسعة!"],
  };
  const reply = localized[language]?.[greeting ? 0 : checkIn ? 1 : 2] ?? (greeting
    ? (language.startsWith("ru")
      ? "Здравствуйте! Чем могу помочь сегодня?"
      : language.startsWith("en")
        ? "Hello and welcome! How can I help you today?"
        : "שלום וברוכים הבאים! איך אפשר לעזור לכם היום?")
    : checkIn
      ? (language.startsWith("ru")
        ? "Всё хорошо, спасибо! Чем могу помочь сегодня?"
        : language.startsWith("en")
          ? "All good, thanks! How can I help you today?"
          : "הכל טוב, תודה! איך אפשר לעזור לכם היום?")
      : (language.startsWith("ru")
        ? "Пожалуйста! Если захотите что-то ещё из меню — скажите."
        : language.startsWith("en")
          ? "You're welcome! If you'd like anything else from the menu, just say."
          : "בשמחה! אם תרצו עוד משהו מהתפריט — תרגישו חופשי להגיד."));

  return {
    reply,
    intent: "GREETING",
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds: [],
    actions: [{ type: "NOOP" }],
    summaryPatch: {},
  };
}