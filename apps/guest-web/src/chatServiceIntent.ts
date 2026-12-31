import type { GuestComplaintKind, GuestServiceKind } from "./entryFlow";

type QuickServiceKind = Extract<GuestServiceKind, "WATER" | "NAPKINS" | "CUTLERY" | "HIGH_CHAIR" | "TAKEAWAY" | "STAFF">;
export type ChatServiceIntent = { type: "service"; kind: QuickServiceKind } | { type: "complaint"; kind: GuestComplaintKind };
/** Explicit wording only. Avoid treating menu ordering or information (e.g. "where is the water?") as a runner job. */
export function chatServiceIntent(raw: string): ChatServiceIntent | null {
  const text = raw.normalize("NFKC").toLocaleLowerCase().trim().replace(/[.!?؟]+$/u, "");
  if (!text) return null;
  const environment = /(?:\b(?:too (?:loud|noisy|cold|hot)|(?:really|very|so|quite) noisy|noisy (?:here|in here)|(?:music|noise|air conditioning|a\/?c) (?:is |s )?(?:too loud|too strong|too cold|not working|broken))\b|(?:רועש|רעש|קר|חם) (?:ממש |מאוד )?(?:כאן|פה)|(?:ממש|מאוד|יותר מדי) (?:רועש|קר|חם)|המזגן (?:לא עובד|חזק מדי|מקפיא)|(?:очень|слишком) шумно|шумно (?:здесь|тут)|кондиционер (?:не работает|слишком)|(?:ضجيج|ضوضاء|صاخب|مزعج) (?:جدا |كثيرا )?هنا|(?:الضجيج|الضوضاء) (?:شديد|شديدة|مزعج)|المكيف (?:لا يعمل|قوي)|(?:mucho|demasiado) ruido|(?:muy|demasiado) ruidoso|aire acondicionado (?:no funciona|está muy fuerte)|(?:trop|beaucoup) de bruit|(?:très|trop) bruyant|climatisation (?:ne fonctionne pas|est trop forte))/iu;
  const complaints: Array<[GuestComplaintKind, RegExp]> = [
    ["COLD", /(?:\b(?:dish|food|soup|meal|steak|order) (?:is |was |came |arrived )?cold\b|(?:המנה|האוכל|המרק) (?:קר|קרה)|(?:блюдо|еда|суп) (?:холодное|холодный|холодная|остыл)|(?:الطعام|الطبق|الشوربة) (?:بارد|باردة)|(?:plato|comida|sopa) (?:está |llegó )?(?:frío|fría)|(?:plat|repas|soupe) (?:est |était |est arrivé )?froide?)/iu],
    ["WRONG", /(?:\b(?:wrong (?:dish|order|meal)|not what i ordered)\b|(?:מנה לא נכונה|לא מה שהזמנתי)|(?:не то блюдо|не то, что я заказал)|(?:طبق خاطئ|ليس ما طلبت)|(?:plato equivocado|no es lo que pedí)|(?:mauvais plat|pas ce que j.ai commandé))/iu],
    ["MISSING_ITEM", /(?:\b(?:missing (?:dish|item|order)|(?:dish|food|order) (?:never arrived|is missing)|i (?:never|haven't|havent|didn't|didnt) (?:received|get|receive))\b|(?:המנה לא הגיעה|חסרה מנה|לא קיבלתי)|(?:не принесли|не получил)|(?:لم يصل|لم أستلم)|(?:falta (?:un plato|mi pedido)|no recibí)|(?:plat manquant|je n.ai pas reçu))/iu],
    ["RETURN_DISH", /(?:\b(?:return (?:this|the|my) (?:dish|meal|food)|take (?:this|the) dish back)\b|(?:להחזיר את המנה|תחזירו את המנה)|(?:вернуть блюдо)|(?:إرجاع الطبق)|(?:devolver el plato)|(?:renvoyer le plat))/iu],
    ["OTHER", /(?:\b(?:i have a complaint|i want to complain|bad service|dirty table)\b|(?:יש לי תלונה|שירות גרוע|השולחן מלוכלך)|(?:у меня жалоба|плохое обслуживание)|(?:لدي شكوى|خدمة سيئة)|(?:tengo una queja|mal servicio)|(?:j.ai une plainte|mauvais service))/iu],
  ];
  for (const [kind, pattern] of complaints) if (pattern.test(text)) return { type: "complaint", kind };
  if (environment.test(text) && !/\b(?:not|isn.t|is it) (?:really |very |too )?(?:noisy|loud)\b|לא רועש|не шумно|no hay ruido|pas de bruit/iu.test(text)) {
    return { type: "complaint", kind: "OTHER" };
  }
  const request = text.replace(/[¿¡]/gu, "").replace(/[،,]/gu, " ").replace(/\s+/gu, " ").trim();
  const napkinRequest = request.replace(/^(?:hi|hello|excuse me|sorry|hey|שלום|סליחה) /iu, "")
    .replace(/ (?:please|thank you|thanks|בבקשה|תודה|por favor|пожалуйста|من فضلك|s.il vous plaît)$/iu, "");
  if (/^(?:(?:please )?(?:(?:can|could|would) (?:you|we|i) |(?:we|i) (?:need|would like|could use|want|are out of|ran out of) )?(?:bring |get |have |send |give |pass )?(?:us |me )?(?:some |more |extra |a few |another |a couple of |paper )*napkins(?: please| for (?:our|the) table)?|(?:אפשר|תוכלו|אפשר בבקשה|תוכלו בבקשה|אנחנו צריכים|אני צריך|אני צריכה|תביאו|תביאי|תביא|נא) (?:לקבל |להביא |לנו |לי )*(?:עוד |כמה )*מפיות(?: בבקשה)?|(?:можно|принесите|дайте|не могли бы вы принести|нам нужны|мне нужны) (?:нам |мне |ещё |еще |несколько )*салфет(?:ки|ок)(?: пожалуйста)?|(?:هل يمكن(?:ك|كم)?|نحتاج|أريد|أحضر|أحضروا|ممكن) (?:أن |تجلب |إحضار |لنا |لي |بعض |المزيد من )*(?:ال)?مناديل(?: من فضلك)?|(?:nos puede(?:s|n)? traer|nos traes|podría(?:s|n)? traer(?:nos)?|puede(?:s|n)? traer(?:nos)?|necesitamos|queremos|traiga(?:nos|n)|me trae(?:s)?) (?:unas |más |algunas )*servilletas(?: por favor)?|(?:pourriez-vous|pouvez-vous|est-ce qu.on peut|on peut|on voudrait|nous avons besoin de|apportez-nous) (?:nous |m. |apporter |avoir |des |quelques |plus de )*serviettes(?: s.il vous plaît)?)$/iu.test(napkinRequest)) {
    return { type: "service", kind: "NAPKINS" };
  }
  if (/^(?:can|could|would) you please bring (?:us |me )?(?:some |more |extra )?napkins$/iu.test(napkinRequest)) {
    return { type: "service", kind: "NAPKINS" };
  }
  // A direct service phrase must match the entire utterance, not a substring in a menu question.
  const service: Array<[QuickServiceKind, RegExp]> = [
    ["WATER", /^(?:please bring (?:us |me )?(?:tap )?water|(?:can|could) (?:you|we|i) (?:bring |have|get) (?:us |me )?(?:tap )?water|(?:some |tap )?water please|מים בבקשה|(?:אפשר|תביאו|תביאי|תביא) מים|воду пожалуйста|принесите воду|ماء من فضلك|أحضر الماء|agua por favor|tráiganos agua|de l.eau s.il vous plaît|apportez de l.eau)$/iu],
    ["NAPKINS", /^(?:napkins(?: please)?|(?:please )?bring (?:us |me )?napkins|(?:can|could) (?:you|we|i) (?:bring |have|get) (?:us |me )?napkins|מפיות(?: בבקשה)?|(?:אפשר|תביאו|תביאי|תביא) מפיות|салфетки(?: пожалуйста)?|مناديل(?: من فضلك)?|servilletas(?: por favor)?|serviettes(?: s.il vous plaît)?)$/iu],
    ["CUTLERY", /^(?:cutlery(?: please)?|(?:please )?bring (?:us |me )?cutlery|(?:can|could) (?:you|we|i) (?:bring |have|get) (?:us |me )?cutlery|סכו"ם(?: בבקשה)?|(?:אפשר|תביאו) סכו"ם|приборы(?: пожалуйста)?|أدوات المائدة(?: من فضلك)?|cubiertos(?: por favor)?|couverts(?: s.il vous plaît)?)$/iu],
    ["HIGH_CHAIR", /^(?:a? ?high chair(?: please)?|(?:please )?bring (?:us |me )?a high chair|כיסא תינוק(?: בבקשה)?|(?:אפשר|תביאו) כיסא תינוק|детский стульчик(?: пожалуйста)?|كرسي أطفال(?: من فضلك)?|trona(?: por favor)?|chaise haute(?: s.il vous plaît)?)$/iu],
    ["TAKEAWAY", /^(?:a? ?(?:takeaway|to.go) box(?: please)?|(?:please )?bring (?:us |me )?a takeaway box|קופסה לקחת(?: בבקשה)?|(?:אפשר|תביאו) קופסה לקחת|контейнер с собой(?: пожалуйста)?|علبة سفري(?: من فضلك)?|caja para llevar(?: por favor)?|boîte à emporter(?: s.il vous plaît)?)$/iu],
    ["STAFF", /^(?:call (?:a |the )?(?:staff member|waiter|server)(?: please)?|staff please|(?:אפשר|תקראו ל) מלצר|קראו למלצר|צוות בבקשה|позовите официанта|نادوا النادل|llama al camarero|appelez le serveur)$/iu],
  ];
  for (const [kind, pattern] of service) if (pattern.test(text)) return { type: "service", kind };
  return null;
}
