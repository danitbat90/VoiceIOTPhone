import { languageBaseCode, languageFromGuestText } from "./menuNames.js";
import { isDuplicateQuantityComplaint, isKitchenSendRequest } from "./orderReview.js";
import { formatOrderStatusReply, isOrderStatusRequest, ORDER_STATUS_TOOL } from "./orderStatus.js";
import { orderStatusClaims } from "./orderStatusPolicy.js";
import { restaurantInfoAnswer } from "./restaurantInfo.js";

export { ORDER_STATUS_TOOL };

/** Questions the typed-chat flow answers from the status lookup without calling a model. */
export const LIVE_STATUS_QUESTIONS = {
  en: "Where is my order?",
  he: "איפה ההזמנה שלי?",
  ru: "Где мой заказ?",
  ar: "أين طلبي؟",
  es: "¿Dónde está mi pedido?",
  fr: "Où est ma commande ?",
};

function normalize(value) {
  return String(value ?? "").toLocaleLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, " ").trim();
}

function statusLanguage(text, language) {
  const code = languageFromGuestText(text, language) || languageBaseCode(language);
  return LIVE_STATUS_QUESTIONS[code] ? code : "en";
}

// Mirrors the server's allergy check, which takes precedence over the status lookup.
const ALLERGY = /allerg|intoler|anaphyl|peanut|tree nut|nut allergy|gluten|celiac|coeliac|lactose|cacahuète|arachide|noix|cœlia|celiaqu|alerg|cacahuete|cacahuate|maní|mani |frutos secos|حساسية|حساسيه|تحسس|مسبب الحساسية|فول سوداني|غلوتين|جلوتين|لاكتوز|مكسرات|سيلياك|אלרג|רגישות|בוטנ|אגוז|גלוטן|צליאק|לקטוז|аллерг|неперенос|арахис|орех|глютен|целиак|лактоз/u;

const NOT_STATUS = /(?:\b(?:add|remove|delete|cancel|change|modify|replace|increase|decrease|i want|i'd like|i would like|i'll have|get me|give me|bring me|cart|basket|draft|bill|pay|payment|price|cost|how much|total|table|waiter|receipt|menu|recommend)\b|תוסיף|להוסיף|הוסף|תוריד|להוריד|תסיר|להסיר|תבטל|לבטל|תשנה|לשנות|תחליף|להחליף|אני רוצה|אנחנו רוצים|תביא|תזמין|עגלה|חשבון|לשלם|תשלום|מחיר|עולה|שולחן|מלצר|תפריט|корзин|сч[её]т|оплат|добав|cesta|carrito|cuenta|panier|addition|السلة|الحساب)/u;

const MENU_STYLE = /(?:\bserved\s+(?:with|without|on|in|hot|cold|warm|chilled|at|until|from)\b|\bready\s+(?:to|for)\s+(?:send|order|confirm|review|be sent|confirmation)\b|מוגש|מוגשת|מוגשים|מוכן(?:ה|ים|ות)?\s+ל(?:שליחה|שלוח|אישור|הזמין))/u;

const POSSIBLE = [
  // English
  /\b(?:is|are|was|were|has|have)\s+(?!(?:you|we|i|everyone|everybody)\b)[\p{L}\p{N}' -]{1,40}?\s+(?:been\s+|already\s+|still\s+|almost\s+|nearly\s+)?(?:ready|served|sent|submitted|approved|cancell?ed|rejected|being (?:prepared|made|cooked)|in preparation|on (?:its|the|their) way|on track|coming|done yet)\b/u,
  /\bwhere(?:'s| is| are)\s+(?:my|our)\b/u,
  /\b(?:what|everything|anything|stuff|things|dishes|food)\s+(?:that\s+)?(?:i|we)\s+(?:sent|ordered|submitted)\b/u,
  /\b(?:any\s+)?(?:update|news|progress)\s+(?:on|about|for)\s+(?:my|our|the)\b/u,
  /\b(?:how long|when)\b.*\b(?:my|our)\s+(?!bill\b)[\p{L}\p{N}' -]{1,30}?\s+(?:arrive|come|be ready|ready|be served|take|get here)\b/u,
  /\bhow long\s+(?:until|till|before|for)\s+(?:my|our|the)\s+(?:order|food|meal|dishes|drinks?)\b/u,
  /\b(?:did|has)\s+(?:my|our|the)\s+order\s+(?:go|gone|went)\b/u,
  /\b(?:did|have)\s+(?:the\s+)?(?:kitchen|bar|staff)\s+(?:get|got|receive|received|start|started|approve|approved)\b/u,
  /\b(?:taking so long|still waiting|been waiting)\b.*\b(?:order|food|meal|dish|drink|soup|my|our)\b|\b(?:order|food|meal|my|our)\b.*\b(?:taking so long|still waiting)\b/u,
  /\bwhat(?:'s| is) (?:up|happening|going on)\s+with\s+(?:my|our)\s+[\p{L}\p{N}' -]{1,30}$/u,
  /^(?:is it|are they|it|they)\s+(?:ready|done|coming|served)\b/u,
  // Hebrew
  /(?:^|\s)(?:מה|הכל|הכול|כל מה|הדברים|המנות)\s+ש(?:שלחתי|שלחנו|הזמנתי|הזמנו)/u,
  /(?:^|\s)(?:האם\s+)?(?!(?:את|אתה|אתם|אני|אנחנו|כולם)\s)[\p{L}\p{N}' -]{1,40}?\s+(?:כבר\s+|עדיין\s+|כמעט\s+)?(?:מוכן|מוכנה|מוכנים|מוכנות|הוגש|הוגשה|הוגשו|נשלח|נשלחה|נשלחו|אושר|אושרה|אושרו|בוטל|בוטלה|בוטלו|נדחה|נדחתה|בהכנה|בדרך)(?:\s|$)/u,
  /(?:איפה|היכן)\s+[\p{L}\p{N}' -]{1,30}?\s+(?:שלי|שלנו)(?:\s|$)/u,
  /מתי\s+(?:זה|הם|היא|הוא)\s+(?:יגיע|תגיע|יגיעו|מגיע|מגיעה|מגיעים|יהיה מוכן|תהיה מוכנה)/u,
  /מתי\s+(?:יגיע|תגיע|יגיעו|מגיע|מגיעה|מגיעים)\s+[\p{L}\p{N}' -]{1,30}?\s+(?:שלי|שלנו)/u,
  /(?:מה\s+)?(?:קורה|נשמע|הולך|מתקדם)\s+עם\s+[\p{L}\p{N}' -]{1,30}?\s+(?:שלי|שלנו)/u,
  /(?:יש\s+)?(?:עדכון|חדשות)\s+(?:על|לגבי|בקשר ל)\s*(?:ה)?(?:הזמנה|אוכל|מנה|מנות)/u,
  /(?:כמה זמן)\s+(?:עד|לוקח)\s+.*(?:שלי|שלנו|ההזמנה|האוכל)/u,
  /(?:המטבח|הצוות|הבר)\s+(?:כבר\s+)?(?:קיבל|קיבלו|אישר|אישרו|התחיל|התחילו)/u,
  /(?:מחכים|מחכה|ממתינים)\s+(?:כבר\s+)?(?:הרבה זמן|לאוכל|להזמנה)/u,
  // Russian, Spanish, French, Arabic
  /(?:уже\s+)?(?:готов|готова|готово|готовы|подан|подали|отправлен|готовится)(?:\s|$)/u,
  /(?:est[aá]n?|ya est[aá]n?)\s+list[oa]s?|se est[aá]n? preparando|d[oó]nde est[aá]n?\s+(?:mi|mis|nuestr)/u,
  /(?:est|sont)(?:-elle|-il|-ils|-elles)?\s+(?:d[eé]j[aà]\s+)?pr[eê]te?s?|en cours de pr[eé]paration|o[uù]\s+(?:est|sont)\s+(?:ma|mon|mes|notre|nos)/u,
  /(?:جاهز|جاهزة|قيد التحضير|تم إرسال|تم تقديم|أين\s+\S+ي)/u,
];

const PERSON_READY = /(?:\b(?:are|am)\s+(?:you|we|i)\s+(?:all\s+)?ready\b|\b(?:you|we|i)(?:'re|'m| are| am)\s+(?:all\s+)?ready\b|(?:^|\s)(?:את|אתה|אתם|אני|אנחנו|כולם)\s+(?:כבר\s+)?מוכ|(?:^|\s)(?:вы|ты|я|мы)\s+(?:уже\s+)?готов|(?:est[aá]s|estoy|estamos)\s+list|(?:es-tu|êtes-vous|je suis|vous êtes)\s+pr[eê]t|(?:أنا|أنت|أنتم|نحن)\s+جاهز)/u;

/** A question that may be asking about preparation status but is not a recognized status phrase. */
export function mayAskOrderStatus(value) {
  const question = normalize(value).replace(/[?؟.!]+$/u, "").trim();
  if (!question || question.length > 200) return false;
  if (NOT_STATUS.test(question) || MENU_STYLE.test(question) || PERSON_READY.test(question)) return false;
  if (isKitchenSendRequest(question) || isDuplicateQuantityComplaint(question)) return false;
  return POSSIBLE.some((pattern) => pattern.test(question));
}

/** The question to send to the typed-chat status flow for this guest utterance. */
export function liveStatusQuestion(guestText, language) {
  const text = String(guestText ?? "").replace(/\s+/g, " ").trim();
  const fallback = LIVE_STATUS_QUESTIONS[statusLanguage(text, language)];
  if (!isOrderStatusRequest(text)) return fallback;
  if (ALLERGY.test(normalize(text)) || restaurantInfoAnswer(text, {}, "en")) return fallback;
  return text;
}

/** Whether this guest utterance must be answered by the verified status flow. */
export function liveStatusRoute(guestText, language) {
  const text = normalize(guestText);
  if (ALLERGY.test(text) || MENU_STYLE.test(text)) return null;
  if (isOrderStatusRequest(guestText) || mayAskOrderStatus(guestText)) return liveStatusQuestion(guestText, language);
  return null;
}

/** Whether a Live reply asserts a preparation status that this turn's own cart action does not explain. */
export function liveStatusClaim(reply, { sent = false, removed = false } = {}) {
  return orderStatusClaims(reply).some((kind) => !((kind === "SENT" && sent) || (kind === "CANCELLED" && removed)));
}

export function liveStatusUnavailable(language) {
  return formatOrderStatusReply({ verified: false }, statusLanguage("", language));
}
