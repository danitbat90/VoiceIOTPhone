import { languageFromGuestText } from "./menuNames.js";
import { detectLanguageFromScript, translateText } from "../providers/translation/index.js";

const topics = {
  wifi: /wi[\s‑-]?fi|вай[\s-]?фай|واي\s*فاي|וייפיי?|ווי[\s-]?פיי?|אינטרנט אלחוטי/iu,
  toilets: /(?<![\p{L}])(?:restrooms?|bathrooms?|toilets?|wc|baños?|aseos?|toilettes?|sanitarios?)(?![\p{L}])|שירותים|туалет|الحمام|دورة المياه|حمامات/iu,
  openingHours: /opening hours|business hours|when (?:do you|does .*?) (?:open|close)|what time .*?(?:open|close)|horarios?|horaires?|[àa] quelle heure|a qué hora|שעות (?:ה?פתיחה|פעילות)|מתי (?:פותחים|סוגרים)|часы работы|время работы|когда (?:открыва|закрыва)|ساعات العمل|أوقات العمل|متى (?:تفتح|تغلق)/iu,
  kosher: /kosher|casher|cach[eè]re?|כשרות|כשר|кошер|كوشير|كوشَر|كوشر/iu,
  parking: /parking|park my car|aparcamiento|estacionamiento|stationnement|חני[י]?ה|парков|موقف|مواقف/iu,
};

const unavailable = {
  he: "אין לי מידע מאומת על כך. אפשר לבקש עזרה מהצוות.",
  en: "I don’t have verified information about that. Please ask the staff for help.",
  ru: "У меня нет проверенной информации об этом. Обратитесь к сотрудникам.",
  ar: "لا تتوفر لدي معلومات مؤكدة عن ذلك. يمكن طلب المساعدة من الطاقم.",
  es: "No tengo información verificada al respecto. Puedes pedir ayuda al personal.",
  fr: "Je n’ai pas d’information vérifiée à ce sujet. Vous pouvez demander au personnel.",
};

function fieldsFor(question) {
  return Object.entries(topics).filter(([field, pattern]) => {
    if (!pattern.test(question)) return false;
    // A dish’s dietary status must come from menu evidence.
    return field !== "kosher" || !/(?:dish|food|meat|chicken|fish|burger|pizza|menu item|מנה|בשר|עוף|דג|המבורגר|פיצה|plat|plato|carne|блюдо|طبق)/iu.test(question);
  }).map(([field]) => field);
}

function configured(value) {
  return typeof value === "string" && value.trim().length <= 200 ? value.trim() : "";
}

function faqValue(field, faq, language) {
  const matches = faq.filter(row => row.kind === "FAQ" && row.active !== false
    && fieldsFor([row.title, ...(Array.isArray(row.tags) ? row.tags : [])].join(" ")).includes(field)
    && typeof row.content === "string" && row.content.trim());
  return (matches.find(row => row.language === language) ?? matches[0])?.content.trim() ?? "";
}

export function restaurantInfoAnswer(question, info, language, faq = []) {
  const fields = fieldsFor(question.normalize("NFC"));
  if (!fields.length) return null;
  const values = fields.map(field => configured(info?.[field]) || faqValue(field, faq, language));
  return infoReply(values, language);
}

function infoReply(values, language) {
  const fallback = unavailable[language] ?? unavailable.en;
  return {
    reply: [...new Set(values.map(value => value || fallback))].join("\n"),
    groundingStatus: values.every(Boolean) ? "GROUNDED" : "NEEDS_HUMAN",
    actions: [{ type: "NOOP" }],
  };
}

export async function resolveRestaurantInfo(db, scope, question, language, config, translate = translateText) {
  const fields = fieldsFor(question.normalize("NFC"));
  if (!fields.length) return null;
  const info = scope.restaurant.restaurantInfo ?? {};
  const resolved = [];
  let faq = [];
  if (fields.some(field => !configured(info[field]))) {
    const rows = await db.collection("restaurantKnowledge").where("restaurantId", "==", scope.restaurant.id).get();
    faq = rows.docs.map(doc => doc.data()).filter(row => !row.branchId || row.branchId === scope.branch.id);
  }
  for (const field of fields) {
    const text = configured(info[field]) || faqValue(field, faq, language);
    const sourceLanguage = detectLanguageFromScript(text) === "he" ? "he" : languageFromGuestText(text, language);
    if (!sourceLanguage || sourceLanguage === language) {
      resolved.push(text);
      continue;
    }
    try {
      const result = await translate(config, {
        openAiApiKey: process.env.OPENAI_API_KEY, geminiApiKey: process.env.GEMINI_API_KEY,
      }, { text, sourceLanguage, targetLanguage: language });
      const translated = result?.translatedText?.trim();
      const script = detectLanguageFromScript(translated);
      const expected = ["es", "fr"].includes(language) ? "en" : language;
      if (!translated || script !== expected
        || String(text.match(/\d+/g)) !== String(translated.match(/\d+/g))) {
        resolved.push("");
      } else {
        resolved.push(translated);
      }
    } catch {
      resolved.push("");
    }
  }
  return infoReply(resolved, language);
}
