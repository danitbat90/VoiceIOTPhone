import { guestLanguageCode } from "./menuNames.js";
import {
  formatOrderStatusReply,
  guestOrderStatusScope,
  ORDER_STATUS_EVIDENCE_ID,
  orderStatusTurnResult,
} from "./orderStatus.js";

export const CANONICAL_ORDER_STATUS = "CANONICAL_ORDER_STATUS";
export const UNVERIFIED_ORDER_STATUS_CLAIM = "UNVERIFIED_ORDER_STATUS_CLAIM";

const ORDER_CHANGES = new Set(["ADD_ITEM", "REMOVE_ITEM", "UPDATE_QUANTITY", "SET_GUEST_NOTES", "REQUEST_ORDER_CONFIRMATION", "CONFIRM_ORDER"]);

const L = "(?<![\\p{L}\\p{N}])";
const R = "(?![\\p{L}\\p{N}])";
const re = (source) => new RegExp(source.replaceAll("<", L).replaceAll(">", R), "u");

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function normalize(value) {
  return String(value ?? "")
    .normalize("NFC")
    .replace(/[\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\u0591-\u05C7\u064B-\u065F]/gu, "")
    .toLocaleLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/ё/g, "е")
    .replace(/[*_]+/g, "");
}

/** Splits a reply into short clauses so a cart phrase does not excuse a status claim next to it. */
function clauses(text) {
  const out = [];
  for (const sentence of text.split(/(?<=[.!?؟;\n])/u)) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/[,،]\s*|\s+(?:and|but|while|whereas|а|но|pero|mais)\s+/u);
    parts.forEach((part, index) => {
      const clause = part.replace(/^[•\-\s]+/u, "").replace(/[.!?؟;]+$/u, "").replace(/\s+/g, " ").trim();
      const question = index === parts.length - 1 && /[?؟]$/u.test(trimmed);
      if (clause) out.push({ clause, question });
    });
  }
  return out;
}

// English ---------------------------------------------------------------------------------------
const EN_ADV = "(?:(?:now|already|just|almost|nearly|still|all|both|finally|currently|also|actually|successfully|not|yet|been|being)\\s+)*";
const EN_BE = "(?:\\b(?:is|are|was|were|has|have|had|got|gets|get|isn't|aren't|wasn't|weren't|hasn't|haven't|will be|'ll be|should be|must be|seems|looks)|'s|'re|'ve)\\s+";
const EN_OTHER_SUBJECT = /\b(?:table|bill|payment|receipt|request|requests|waiter|staff member|seat|cart|basket|menu|reservation|booking|invoice|complaint|message|restaurant|check|photo|image|selection|choice|draft)\s+(?:is|are|was|were|has|have|isn't|wasn't|hasn't|will|should|looks|seems)\b/u;
const EN_PERSON = /\b(?:i|i'm|i am|we|we're|we are|you|you're|you are|are you|is everyone|everyone)\s+(?:(?:am|are|is|now|all|almost|not|still|fully|totally)\s+)*ready\b/u;
const EN_CONDITIONAL = /\b(?:if|when|whenever|once|until|before|as soon as|unless|after)\b/u;
const EN_YOUR = /\b(?:your|yours|the order|order|food|meal|everything|it|they|both)\b/u;

function englishClaims(clause, question, found, bareAllowed) {
  if (EN_OTHER_SUBJECT.test(clause) && !/\b(?:your order|order)\b/u.test(clause)) return;
  const conditional = (index) => EN_CONDITIONAL.test(clause.slice(0, index));
  const hit = (kind, pattern, accept = () => true) => {
    const match = pattern.exec(clause);
    if (match && !conditional(match.index) && accept(match)) found.add(kind);
  };

  hit("READY", new RegExp(`${EN_BE}${EN_ADV}ready\\b(.*)$`, "u"), (m) => {
    const rest = m[1];
    if (EN_PERSON.test(clause) || question) return false;
    if (/\b(?:kitchen|bar|staff|team|chef|we|i|you)\s*$/u.test(clause.slice(0, m.index))) return false;
    if (/^-(?:made|to)/u.test(rest)) return false;
    const after = rest.replace(/^\s+(?:now|already|right now)(?=\s)/u, "");
    if (/^\s+to\s+(?:be\s+)?(?:send|sent|submit|submitted|order|ordered|review|reviewed|confirm|confirmed|check|checked|add|added|place|placed|help|assist|take|proceed|finalize|finalise|go over|look|start|begin|choose|pick|decide|checkout|check out|pay)\b/u.test(after)) return false;
    if (/^\s+for\s+(?:your\s+|the\s+|a\s+)?(?:confirmation|review|submission|sending|checkout|payment|approval|final|ordering|you to (?:confirm|review|send|check))\b/u.test(after)) return false;
    if (/^\s+when(?:ever)?\s+you(?:\s+are|'re)\b/u.test(after)) return false;
    if (/^\s+in\s+(?:(?:about|around|just|under|only)\s+)?(?:\d|minutes\b|moments\b|seconds\b|no time\b|a few\b|a couple\b|a moment\b|a minute\b)/u.test(rest)
      && !/\b(?:your|order)\b/u.test(clause) && !/(?:will|'ll|should|must) be\s/u.test(m[0])) return false;
    return true;
  });
  hit("READY", /\b(?:your|the)\s+(?:order|food|meal|dishes|drinks?)\s+(?:is|are|'s|'re)\s+(?:now\s+|already\s+)?(?:done|finished|complete|completed)\b/u, () => !question);
  hit("READY", /\b(?:all|everything)\s+(?:is\s+)?(?:done|set)\s+(?:in|at)\s+the\s+kitchen\b/u);

  const menuServed = /^\s*(?:with|without|on|in|alongside|beside|at(?!\s+your\s+table\b)|from|until|till|between|daily|every|each|hot|cold|warm|chilled|fresh|as|for|by|during|only|over|under|topped|garnished|together|separately|immediately|straight|plain|inside|around|throughout|all day|to share)\b/u;
  hit("SERVED", /\b(?:was|were|has been|have been|had been|got|gotten|been)\s+(?:already\s+|just\s+|now\s+)?served\b(.*)$/u, (m) => !question && !menuServed.test(m[1]));
  hit("SERVED", new RegExp(`${EN_BE}${EN_ADV}served\\b(.*)$`, "u"), (m) => {
    if (question || menuServed.test(m[1])) return false;
    if (/\b(?:breakfast|lunch|dinner|brunch|happy hour|dessert menu)\b/u.test(clause)) return false;
    return EN_YOUR.test(clause) || /\b(?:already|now|being|will be)\b/u.test(m[0]) || m[1].trim() === "";
  });
  hit("SERVED", /\b(?:we|i|they|staff|the waiter|the server)(?:'ve| have| has)?\s+(?:already\s+|just\s+)?(?:served|brought|delivered)\s+(?:you\s+)?(?:your|the|it|them)\b/u, () => !question);
  hit("SERVED", new RegExp(`${EN_BE}${EN_ADV}(?:delivered|brought out|arrived)\\b`, "u"), () => !question && EN_YOUR.test(clause));
  hit("SERVED", /\b(?:has|have)\s+(?:already\s+|just\s+)?arrived\b/u, () => !question && EN_YOUR.test(clause));

  hit("PREPARING", /\b(?:being|getting)\s+(?:prepared|cooked|made|grilled|baked|fried|assembled|plated|finished)\b/u, (m) => !question && !/^\s+(?:with|from|using|in a|on a|by hand|fresh|daily|every day|each day|every morning)\b/u.test(clause.slice(m.index + m[0].length)));
  hit("PREPARING", /\b(?:in|under)\s+(?:the\s+)?(?:process of\s+)?preparation\b/u, () => !question);
  hit("PREPARING", /\b(?:in progress|underway|under way)\b/u, () => !question && EN_YOUR.test(clause));
  hit("PREPARING", /\b(?:kitchen|chef|chefs|cook|cooks|bar|bartender|staff|team|they)\s+(?:is|are|'s|'re|has started|have started|started)\s+(?:now\s+|already\s+|currently\s+|still\s+)?(?:preparing|cooking|making|working on|getting|firing|grilling|plating|to prepare|to cook)\b/u, () => !question);
  hit("PREPARING", /\b(?:on (?:its|their|the) way|coming (?:soon|shortly|right up|up|out)|heading (?:to|your way)|will be (?:out|here|with you)|arriving (?:soon|shortly)|be out (?:soon|shortly))\b/u, () => !question && EN_YOUR.test(clause));
  hit("PREPARING", /\byour\s+[\p{L}\p{N}' -]{2,40}?\s+(?:is|are)\s+(?:now\s+|already\s+|still\s+)?(?:in|with|at)\s+the\s+(?:kitchen|bar|station)\b/u, () => !question);
  hit("PREPARING", /\b(?:your\s+[\p{L}\p{N}' -]{2,40}?|everything|it)\s+(?:is|are|'s)\s+(?:on track|cooking|progressing|coming along)\b/u, () => !question);

  const negated = /\b(?:not|never|no|nothing|none|yet to|unsent|isn't|aren't|wasn't|weren't|hasn't|haven't|won't|will|would|can|could|should|may|might|to be)\b/u;
  const habitualSent = (m) => /^(?:is|are)\s/u.test(m[0]) && !/\b(?:already|now|just)\b/u.test(m[0]) && !/\b(?:your|order|everything)\b/u.test(clause);
  hit("SENT", /\b(?:was|were|is|are|has been|have been|had been|got|'s been|'ve been)\s+(?:already\s+|just\s+|now\s+|successfully\s+)?(?:sent|submitted|placed|dispatched|forwarded)\b/u, (m) => !question && !habitualSent(m) && !negated.test(clause.slice(0, m.index + m[0].length)));
  hit("SENT", /\b(?:i|we|you)(?:'ve|'d| have| had)?\s+(?:already\s+|just\s+)?(?:sent|submitted|placed)\s+(?:your|the|it|them|this|that|everything|all)\b/u, (m) => !question && !negated.test(clause.slice(0, m.index)));
  hit("SENT", /\b(?:sent|submitted|dispatched)\s+(?:off\s+)?to\s+(?:the\s+)?(?:kitchen|bar|station)\b/u, (m) => !question && !negated.test(clause.slice(0, m.index))
    && !(/\b(?:is|are)\s+$/u.test(clause.slice(0, m.index)) && !/\b(?:your|order|everything)\b/u.test(clause)));
  hit("SENT", /\b(?:went|has gone|have gone|'s gone)\s+(?:off\s+|through\s+|out\s+)?to\s+(?:the\s+)?(?:kitchen|bar|station)\b/u, (m) => !question && !negated.test(clause.slice(0, m.index)));
  hit("SENT", /\b(?:kitchen|bar|station)\s+(?:has\s+)?(?:received|got|accepted)\b/u, () => !question);
  hit("SENT", /\byour\s+order\s+(?:was|has been|is)\s+(?:now\s+|already\s+)?(?:confirmed|received|accepted)\b/u, () => !question);

  hit("APPROVAL", /\b(?:waiting for|awaiting|pending|on hold for)\s+(?:the\s+|an?\s+)?(?:staff(?:'s)?|kitchen(?:'s)?|manager(?:'s)?|restaurant(?:'s)?|team(?:'s)?|waiter(?:'s)?|employee(?:'s)?)\s+(?:approval|confirmation|authorization|review)\b/u, () => !question);
  hit("APPROVAL", /\b(?:waiting for|awaiting|pending)\s+approval\b(?!\s+(?:from you|by you))/u, () => !question && !/\b(?:cart|basket|draft|your confirmation)\b/u.test(clause));
  hit("APPROVAL", /\b(?:was|were|has been|have been)\s+(?:already\s+)?approved\b/u, () => !question && !/\bby you\b/u.test(clause));
  hit("APPROVAL", /\b(?:staff|kitchen|manager)\s+(?:has\s+|have\s+)?(?:already\s+)?approved\b/u, () => !question);

  hit("CANCELLED", /\b(?:was|were|is|are|has been|have been|got|been)\s+(?:already\s+|just\s+)?(?:rejected|cancell?ed|declined|refused|voided|not approved)\b/u, () => !question);
  hit("CANCELLED", /\b(?:staff|kitchen|manager|restaurant|they)\s+(?:has\s+|have\s+)?(?:rejected|cancell?ed|declined|refused|did not approve|didn't approve)\b/u, () => !question);

  if (!question) {
    const listed = /(?:\s[—–-]\s|:\s*)(ready|served|sent|submitted|in preparation|being prepared|preparing|in progress|waiting for (?:staff )?approval|awaiting (?:staff )?approval|pending approval|cancell?ed|rejected|declined)$/u.exec(clause);
    const bare = /^(?:yes\s+)?(?:(?:it's|it is|they're|they are|that's)\s+)?(?:already\s+|now\s+)?(ready|served|sent|submitted|in preparation|being prepared|cancell?ed|rejected)$/u.exec(clause);
    if (bare && !listed && !bareAllowed) return;
    const word = listed?.[1] ?? bare?.[1];
    if (word) found.add(labelKind(word));
  }
}

function labelKind(word) {
  if (/ready|מוכן|готов|جاهز|list|prêt/u.test(word)) return "READY";
  if (/served|הוגש|подан|تقديم|serv/u.test(word)) return "SERVED";
  if (/sent|submitted|נשלח|отправ|إرسال|envi|envoy/u.test(word)) return "SENT";
  if (/approval|אישור|подтвержд|موافق|aprob|validation/u.test(word)) return "APPROVAL";
  if (/cancel|reject|declin|בוטל|נדחה|отмен|отклон|ألغ|الغي|anul|rechaz|annul|refus/u.test(word)) return "CANCELLED";
  return "PREPARING";
}

// Hebrew ----------------------------------------------------------------------------------------
const HE_OTHER = re("<(?:ה)?(?:שולחן|חשבון|תשלום|קבלה|בקשה|מלצר|תפריט|עגלה|סל|תלונה|הודעה|תמונה|מסעדה)>");
const HE_COND = re("(?:אם>|כאשר>|ברגע ש|לפני ש|עד ש|אחרי ש|כש|לכש)");

function hebrewClaims(clause, question, found) {
  if (question || !/[\u05D0-\u05EA]/u.test(clause)) return;
  const other = HE_OTHER.test(clause) && !/הזמנה|אוכל|מנה|מנות/u.test(clause);
  if (other) return;
  const conditional = (index) => HE_COND.test(clause.slice(0, index))
    || /(?:^|\s)(?:לפני|עד|אחרי|ברגע|כדי|אם|כאשר)\s*$/u.test(clause.slice(0, index));
  const hit = (kind, pattern, accept = () => true) => {
    const match = pattern.exec(clause);
    if (match && !conditional(match.index) && accept(match)) found.add(kind);
  };

  hit("READY", re("(?:^|\\s)(?:ש|ו)?מוכ(?:ן|נה|נים|נות)>(.*)$"), (m) => {
    const before = clause.slice(0, m.index).trim();
    const rest = m[1];
    if (/(?:^|\s)(?:אני|אנחנו|אתם|אתן|אתה|את|כולם|כולנו|תהיו|תהיה|תהיי|אהיה|נהיה|היו|הייתם)$/u.test(before)) return false;
    const after = rest.replace(/^\s*(?:כעת|עכשיו|כבר|כרגע)(?=\s)/u, "");
    if (/^\s*ל(?!הגשה|אכילה|איסוף|שולחן|(?:ך|כם|כן|נו|י)(?:\s|$))[\u05D0-\u05EA]/u.test(after)) return false;
    if (/^\s*(?:במקום|מראש|טרי|טריה|טרייה|טריים|בבית|במטבח שלנו|בעבודת יד|עם|מ(?!מש|זמן|יד)[\u05D0-\u05EA]{2,}|על ה|בתנור|בטאבון|בגריל|במחבת|באהבה|ידנית|אצלנו|כל (?:יום|בוקר|ערב)|מדי (?:יום|בוקר|ערב)|לפי הזמנה|בזמן ההזמנה|באופן)/u.test(rest)) return false;
    if (/^\s*(?:(?:תוך|בתוך|בעוד|ב-?)\s*\d|במהירות|מהר(?:\s|$)|תוך (?:כמה|מספר|דקות))/u.test(rest)
      && !/שלך|שלכם|שלכן|הזמנה/u.test(clause) && !/(?:יהיה|תהיה|יהיו)$/u.test(before)) return false;
    if (/(?:^|\s)(?:המטבח|השף|הבר)$/u.test(before)) return false;
    return true;
  });
  hit("READY", re("<(?:ההזמנה|האוכל|המנה|המנות)(?:\\s+של(?:ך|כם|כן))?\\s+(?:כבר\\s+)?(?:גמור|גמורה|גמורים|הושלם|הושלמה|הושלמו)>"));

  hit("SERVED", re("<(?:ש|ו)?הוגש(?:ה|ו)?>(.*)$"), (m) => !/^\s*(?:עם|לצד|על|בתוך|חם|קר)\s/u.test(m[1]));
  hit("SERVED", re("<(?:הגישו|הגיש|הגישה|הבאנו|הביאו|הבאתי)\\s+(?:לכם\\s+|לך\\s+|כבר\\s+)?את>"));
  hit("SERVED", re("<(?:הגיע|הגיעה|הגיעו)\\s+(?:כבר\\s+)?(?:לשולחן|אליכם|אליך)>"));
  hit("SERVED", re("<(?:ההזמנה|האוכל|המנה|המנות)(?:\\s+של(?:ך|כם|כן))?\\s+(?:כבר\\s+)?הגיע(?:ה|ו)?>"));
  hit("SERVED", re("<(?:יוגש|תוגש|יוגשו)\\s+(?:בקרוב|עוד מעט|מיד|עכשיו|בעוד)>"));

  hit("PREPARING", re("<(?:ש|ו)?(?:בהכנה|בהכנות|בבישול|מתבשל|מתבשלת|מתבשלים|מתבשלות|נמצא בהכנה|בתהליך הכנה|בתהליך ההכנה)>"));
  hit("PREPARING", re("<(?:המטבח|השף|השפית|הבר|הצוות|הם)\\s+(?:כבר\\s+|עכשיו\\s+|כרגע\\s+)?(?:מכין|מכינה|מכינים|מבשל|מבשלת|מבשלים|עובד על|עובדים על|התחיל להכין|התחילו להכין)>"));
  hit("PREPARING", re("<(?:מכינים|מבשלים)\\s+(?:כבר\\s+|עכשיו\\s+|כרגע\\s+)?את\\s+(?:ההזמנה|(?:[\\p{L}\\p{N}'-]+\\s+){1,4}של(?:ך|כם|כן))>"));
  hit("PREPARING", re("<בדרך(?!\\s+כלל)(?:\\s+(?:אליכם|אליך|אלייך|לשולחן))?>"), (m) => /אליכם|אליך|אלייך|לשולחן/u.test(m[0]) || /הזמנה|אוכל|מנה|מנות|שלך|שלכם|שלכן|זה|הוא|היא/u.test(clause));
  hit("PREPARING", re("<(?:יגיע|תגיע|יגיעו|מגיע|מגיעה|מגיעים)\\s+(?:בקרוב|עוד מעט|מיד|תיכף)>"));
  hit("PREPARING", re("<(?:יהיה מוכן|תהיה מוכנה|יהיו מוכנים|יהיו מוכנות)>"));
  hit("PREPARING", re("<(?:שלך|שלכם|שלכן|ההזמנה|האוכל)\\s+(?:כבר\\s+|עדיין\\s+|נמצא\\s+|נמצאת\\s+)?במטבח>"));

  const negatedBefore = (m) => /(?:^|\s)(?:לא|טרם|שלא|ולא|אין|שום דבר לא)\s*(?:עדיין\s*)?$/u.test(clause.slice(0, m.index));
  hit("SENT", re("<(?:ש|ו)?נשלח(?:ה|ו)?>"), (m) => !negatedBefore(m) && !m[0].startsWith("שלא"));
  hit("SENT", re("<(?:שלחתי|שלחנו|שלחת|שלחתם)\\s+(?:כבר\\s+)?(?:את|זה|אותה|אותו|אותם|למטבח|לבר)>"), (m) => !negatedBefore(m));
  hit("SENT", re("<(?:המטבח|הבר)\\s+(?:כבר\\s+)?קיבל>"));
  hit("SENT", re("<(?:ההזמנה|הזמנתך|הזמנתכם)(?:\\s+של(?:ך|כם|כן))?\\s+(?:כבר\\s+)?(?:התקבלה|נקלטה|אושרה)>"));

  hit("APPROVAL", re("<(?:ממתין|ממתינה|ממתינים|ממתינות|מחכה|מחכים|מחכות)\\s+(?:ל)?(?:אישור|שהצוות יאשר|שהמנהל יאשר)(.*)$"), (m) => !/^\s*(?:שלך|שלכם|שלכן|ממך|מכם|כם|ך)/u.test(m[1]) && !/עגלה/u.test(clause));
  hit("APPROVAL", re("<(?:אושר|אושרה|אושרו)\\s+(?:על ידי|ע\"י|בידי)\\s+(?:ה)?(?:צוות|מנהל|מטבח|מלצר)>"));
  hit("APPROVAL", re("<(?:הצוות|המנהל|המטבח)\\s+(?:כבר\\s+)?אישר(?:ו)?>"));

  hit("CANCELLED", re("<(?:ש|ו)?(?:בוטל|בוטלה|בוטלו|נדחה|נדחתה|נדחו)>"), (m) => !negatedBefore(m));
  hit("CANCELLED", re("<לא\\s+(?:אושר|אושרה|אושרו)>"));
  hit("CANCELLED", re("<(?:הצוות|המנהל|המטבח)\\s+(?:ביטל|ביטלו|דחה|דחו)>"));
}

// Russian ---------------------------------------------------------------------------------------
const RU_OTHER = re("<(?:стол|столик|счет|оплата|чек|запрос|просьба|официант|меню|корзина|корзине|жалоба|сообщение|фото|ресторан)>");
const RU_COND = re("<(?:если|когда|пока|прежде чем|как только|после того)>");

function russianClaims(clause, question, found) {
  if (question || !/[а-я]/u.test(clause)) return;
  if (RU_OTHER.test(clause) && !/заказ|блюд|еда/u.test(clause)) return;
  const hit = (kind, pattern, accept = () => true) => {
    const match = pattern.exec(clause);
    if (match && !RU_COND.test(clause.slice(0, match.index)) && accept(match)) found.add(kind);
  };
  hit("READY", re("<готов(?:а|о|ы)?>(.*)$"), (m) => {
    const before = clause.slice(0, m.index).trim();
    if (/(?:^|\s)(?:я|мы|вы|ты|будете|будешь|буду|будем|скажите|скажи|напишите|скажите «|«)$/u.test(before) || /[«"„]$/u.test(before)) return false;
    if (/^\s*(?:к\s+(?:отправке|подтверждению|проверке|оформлению)|отправить|подтвердить|помочь|принять|добавить|оформить|начать|выбрать|заказать)/u.test(m[1])) return false;
    if (/^\s*(?:через|за)\s+\d/u.test(m[1]) && !/ваш|заказ/u.test(clause)) return false;
    return true;
  });
  hit("SERVED", re("<(?:подан(?:а|о|ы)?|подали|принесли|доставлен(?:а|о|ы)?)>"));
  hit("PREPARING", re("<(?:готовится|готовятся|в процессе приготовления|на приготовлении|в пути|скоро (?:будет|принесут|подадут))>"), () => !/из\s|с\s|на гриле|в печи|ежедневно|свеж/u.test(clause) || /ваш|заказ/u.test(clause));
  hit("PREPARING", re("<(?:кухня|повар|шеф|бар)\\s+(?:уже\\s+|сейчас\\s+)?(?:готовит|приготовляет)>"));
  hit("PREPARING", re("<(?:ваш[аеиу]?|заказ)\\s+(?:[а-я]+\\s+){0,3}(?:уже\\s+|еще\\s+)?на кухне>"));
  const negated = (m) => /(?:^|\s)не\s*(?:был[аои]?\s*)?$/u.test(clause.slice(0, m.index));
  hit("SENT", re("<(?:отправлен(?:а|о|ы)?|отправил(?:а|и)?)>"), (m) => !negated(m));
  hit("APPROVAL", re("<(?:ожидает|ожидают|ждет|ждут)\\s+(?:подтверждения|одобрения)(?:\\s+(?:персонала|сотрудника|кухни|менеджера))?>(.*)$"), (m) => !/^\s*(?:от вас|вами)/u.test(m[1]) && !/вашего/u.test(clause));
  hit("APPROVAL", re("<одобрен(?:а|о|ы)?>"));
  hit("CANCELLED", re("<(?:отменен(?:а|о|ы)?|отклонен(?:а|о|ы)?|отклонил(?:и)?|отменили)>"), (m) => !negated(m));
}

// Spanish, French, Arabic -----------------------------------------------------------------------
const OTHER_RULES = [
  ["READY", re("<(?:est[aá]n?|ya est[aá]n?|est[aá]n)\\s+(?:ya\\s+|casi\\s+)?list[oa]s?>(.*)$"), (m) => !/^\s+para\s+(?:enviar|enviarse|ser enviad|confirmar|revisar|pedir|ayudar|tomar)/u.test(m[1])],
  ["SERVED", re("<(?:fue|fueron|ha sido|han sido|ya fue|ya se)\\s+servid[oa]s?>(.*)$"), (m) => !/^\s+(?:con|en|sobre|junto)/u.test(m[1])],
  ["SERVED", re("<ya\\s+(?:se\\s+)?(?:sirvi[oó]|sirvieron)>")],
  ["PREPARING", re("<(?:se est[aá]n? preparando|est[aá]n? (?:siendo )?prepar[aá]ndose|est[aá]n? en preparaci[oó]n|est[aá]n? en camino|va en camino|la cocina est[aá] preparando)>")],
  ["SENT", re("<(?:fue|fueron|ha sido|han sido|est[aá]n?|ya)\\s+enviad[oa]s?>|<ya se envi[oó]|<envi[eé] tu pedido>"), (m, c) => !/\bno\s+(?:\S+\s+)?$/u.test(c.slice(0, m.index))],
  ["APPROVAL", re("<(?:esperando|pendiente de)\\s+(?:la\\s+)?aprobaci[oó]n(?:\\s+del\\s+personal)?>"), (m, c) => !/tu aprobaci|cesta/u.test(c)],
  ["CANCELLED", re("<(?:fue|fueron|ha sido|han sido|est[aá]n?)\\s+(?:cancelad|rechazad)[oa]s?>")],

  ["READY", re("<(?:est|sont|c'est)\\s+(?:d[eé]j[aà]\\s+|presque\\s+)?pr[eê]te?s?>(.*)$"), (m) => !/^\s+(?:[aà]|pour)\s+(?:[eê]tre envoy|envoyer|confirm|v[eé]rifi|command|vous aider|la confirmation|l'envoi)/u.test(m[1])],
  ["SERVED", re("<(?:a|ont)\\s+(?:d[eé]j[aà]\\s+)?[eé]t[eé]\\s+servie?s?>(.*)$"), (m) => !/^\s+(?:avec|sur|dans|accompagn)/u.test(m[1])],
  ["PREPARING", re("<en cours de pr[eé]paration>|<(?:est|sont) en (?:pr[eé]paration|route)>|<la cuisine pr[eé]pare>|<arrive bient[oô]t>")],
  ["SENT", re("<(?:a|ont)\\s+(?:d[eé]j[aà]\\s+)?[eé]t[eé]\\s+envoy[eé]e?s?>|<j'ai envoy[eé]>"), (m, c) => !/\bn(?:e\s+|')$/u.test(c.slice(0, m.index))],
  ["APPROVAL", re("<en attente de (?:validation|l'approbation|approbation)(?:\\s+(?:du|par le)\\s+personnel)?>"), (m, c) => !/votre validation|panier/u.test(c)],
  ["CANCELLED", re("<(?:a|ont)\\s+[eé]t[eé]\\s+(?:annul|refus|rejet)[eé]e?s?>")],

  ["READY", re("<جاهز(?:ة|ون|ين)?>(.*)$"), (m, c) => !/(?:أنا|انا|نحن|أنت|انتم|أنتم)\s*$/u.test(c.slice(0, m.index)) && !/^\s+ل(?:لإرسال|لتأكيد|لمراجعة|لطلب|لمساعد)/u.test(m[1])],
  ["SERVED", re("<تم\\s+تقديم(?:ه|ها|هم)>|<تم التقديم>")],
  ["PREPARING", re("<قيد\\s+(?:التحضير|الإعداد|الاعداد)>|<يتم\\s+تحضير(?:ه|ها)>|<في الطريق إليكم>|<المطبخ يحضر>")],
  ["SENT", re("<تم\\s+(?:إرسال|ارسال|الإرسال|الارسال)(?:ه|ها)?>|<أرسلت\\s+طلب>")],
  ["APPROVAL", re("<بانتظار\\s+(?:موافقة|الموافقة)>"), (m, c) => !/موافقتك|موافقتكم|السلة/u.test(c)],
  ["CANCELLED", re("<(?:ألغي|الغي|ألغيت|الغيت|تم\\s+إلغاء|تم\\s+الغاء|تم\\s+رفض)>")],
];

function otherClaims(clause, question, found) {
  if (question) return;
  for (const [kind, pattern, accept] of OTHER_RULES) {
    const match = pattern.exec(clause);
    if (match && (!accept || accept(match, clause))) found.add(kind);
  }
}

/** Preparation or submission statuses that a reply asserts. Ordinary cart and menu wording yields none. */
export function orderStatusClaims(reply) {
  const found = new Set();
  const parts = clauses(normalize(reply));
  const bareAllowed = parts.length <= 2 && (parts.length === 1 || /^(?:yes|yep|sure|of course|good news|great news)$/u.test(parts[0].clause));
  for (const { clause, question } of parts) {
    englishClaims(clause, question, found, bareAllowed);
    hebrewClaims(clause, question, found);
    russianClaims(clause, question, found);
    otherClaims(clause, question, found);
  }
  return [...found];
}

/** Claims that remain unsupported once the turn's own authorized order change is accounted for. */
function unsupportedClaims(result) {
  const actions = new Set(asArray(result?.actions).map((action) => action?.type));
  return orderStatusClaims(result?.reply).filter((kind) => {
    if (kind === "SENT" && actions.has("CONFIRM_ORDER")) return false;
    if (kind === "CANCELLED" && (actions.has("REMOVE_ITEM") || actions.has("UPDATE_QUANTITY"))) return false;
    return true;
  });
}

/** The status evidence registered by this turn's own tool call, or null. */
export function turnOrderStatusEvidence(context, runtime) {
  if (!guestOrderStatusScope(context)) return null;
  const entry = runtime?.evidence?.get?.(ORDER_STATUS_EVIDENCE_ID);
  if (!entry || entry.evidenceId !== ORDER_STATUS_EVIDENCE_ID || entry.sourceId !== "orders/current-guest-visit") return null;
  return entry;
}

/** The only reply allowed for a status turn: the tool's own summary, or the localized cannot-verify reply. */
export function authoritativeOrderStatus(context, entry) {
  const verified = entry?.trust === "CANONICAL" && entry?.facts?.verified === true
    && typeof entry.facts.orderStatusReply === "string" && entry.facts.orderStatusReply.trim() !== "";
  const reply = verified ? entry.facts.orderStatusReply : formatOrderStatusReply({ verified: false }, guestLanguageCode(context));
  const result = orderStatusTurnResult(reply, ORDER_STATUS_EVIDENCE_ID, verified);
  return entry ? result : { ...result, evidenceIds: [] };
}

export function changesOrder(result) {
  return asArray(result?.actions).some((action) => ORDER_CHANGES.has(action?.type));
}

/**
 * Decides whether a guest-visit turn must be answered from the status tool.
 * Returns the replacement result, or null when the reply makes no status claim.
 */
export function enforceOrderStatusPolicy(context, result, runtime) {
  if (!guestOrderStatusScope(context) || !result) return null;
  const entry = turnOrderStatusEvidence(context, runtime);
  const claims = unsupportedClaims(result);
  if (!entry && !claims.length) return null;
  if (entry && !claims.length && changesOrder(result)) return null;
  const replacement = authoritativeOrderStatus(context, entry);
  return {
    ...replacement,
    _grounding: runtime.publicEvidence?.(replacement.evidenceIds) ?? [],
    _safetyIntervention: entry ? CANONICAL_ORDER_STATUS : UNVERIFIED_ORDER_STATUS_CLAIM,
  };
}

/** Keeps a live-voice status tool result limited to what the lookup verified. */
export function liveOrderStatusResult(result, language) {
  const lists = ["items", "rejected", "cancelled", "unverified"];
  if (result?.ok === true && result.verified === true && result.trust === "CANONICAL" && lists.every((key) => Array.isArray(result[key]))) {
    return { ...result, reply: formatOrderStatusReply(result, language) };
  }
  return {
    ok: false,
    trust: "UNVERIFIED",
    verified: false,
    reply: formatOrderStatusReply({ verified: false }, language),
    evidenceId: ORDER_STATUS_EVIDENCE_ID,
    instruction: "The order status could not be loaded. Tell the guest you cannot verify the order status right now. Do not guess any status.",
  };
}
