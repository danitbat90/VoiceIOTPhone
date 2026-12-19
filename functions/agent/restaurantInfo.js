const topics = {
  wifi: /wi[\s‑-]?fi|вай[\s-]?фай|واي\s*فاي|וייפיי?|ווי[\s-]?פיי?/iu,
  toilets: /\b(?:restrooms?|bathrooms?|toilets?|wc|baños?|aseos?|toilettes?)\b|שירותים|туалет|الحمام|دورة المياه/iu,
  openingHours: /\b(?:opening hours|business hours|when (?:do you|does .*?) (?:open|close)|what time .*?(?:open|close)|horarios?|horaires?)\b|שעות (?:ה?פתיחה|פעילות)|מתי (?:פותחים|סוגרים)|часы работы|время работы|ساعات العمل|أوقات العمل/iu,
  kosher: /\b(?:kosher|casher|cachère)\b|כשרות|כשר|кошер|كوشير/iu,
  parking: /\b(?:parking|park my car|aparcamiento|estacionamiento|stationnement)\b|חני[י]?ה|парков|موقف|مواقف/iu,
};

const unavailable = {
  he: "אין לי מידע מאומת על כך. אפשר לבקש עזרה מהצוות.",
  en: "I don’t have verified information about that. Please ask the staff for help.",
  ru: "У меня нет проверенной информации об этом. Обратитесь к сотрудникам.",
  ar: "لا تتوفر لدي معلومات مؤكدة عن ذلك. يمكن طلب المساعدة من الطاقم.",
  es: "No tengo información verificada al respecto. Puedes pedir ayuda al personal.",
  fr: "Je n’ai pas d’information vérifiée à ce sujet. Vous pouvez demander au personnel.",
};

/** Owner-entered information is data, not model instructions or proof of dish safety. */
export function restaurantInfoAnswer(question, info, language) {
  const matches = Object.entries(topics).filter(([, pattern]) => pattern.test(question));
  if (!matches.length) return null;
  const [field] = matches[0];
  if (field === "kosher" && !/^(?:(?:(?:is (?:the|this) (?:restaurant|place)|are you) )?kosher(?: status)?|(?:האם )?(?:המסעדה |אתם )?כשר(?:ה|ים|ות)?|(?:ваш )?ресторан кошерный|(?:le )?restaurant (?:est-il )?casher|¿?(?:el restaurante es |es el restaurante )?kosher|(?:هل )?المطعم كوشير)[?؟.! ]*$/iu.test(question)) return null;
  const value = matches.length === 1 && typeof info?.[field] === "string" ? info[field].trim() : "";
  const verified = value.length > 0 && value.length <= 200;
  return {
    reply: verified ? value : unavailable[language] ?? unavailable.en,
    groundingStatus: verified ? "GROUNDED" : "NEEDS_HUMAN",
    actions: [{ type: "NOOP" }],
  };
}
