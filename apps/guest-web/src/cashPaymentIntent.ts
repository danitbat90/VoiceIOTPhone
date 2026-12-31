export type CashPaymentIntent = "review" | "mine" | "remainder";

const choices: Record<CashPaymentIntent, RegExp> = {
  mine: /^(?:pay my share (?:in )?cash|i (?:want to|would like to) pay my share in cash|לשלם את החלק שלי במזומן|אני רוצה לשלם את החלק שלי במזומן|оплатить мою часть наличными|أدفع حصتي نقدا|pagar mi parte en efectivo|payer ma part en espèces)$/iu,
  remainder: /^(?:pay (?:the )?(?:remaining balance|whole bill) in cash|pay the rest in cash|לשלם את (?:כל החשבון|היתרה) במזומן|אני רוצה לשלם את (?:כל החשבון|היתרה) במזומן|оплатить остаток наличными|أدفع الباقي نقدا|pagar el saldo en efectivo|payer le reste en espèces)$/iu,
  review: /^(?:cash(?: payment)?|pay (?:in |by )?cash|(?:i (?:want to|would like to)|can i|could i) pay (?:in )?cash|call (?:a|the) runner for cash|מזומן|תשלום במזומן|לשלם במזומן|אני רוצה לשלם במזומן|אפשר לשלם במזומן|נשלם במזומן|наличными|оплатить наличными|можно оплатить наличными|نقدا|أريد الدفع نقدا|الدفع نقدا|efectivo|pagar en efectivo|quiero pagar en efectivo|espèces|payer en espèces|je veux payer en espèces)$/iu,
};

export function cashPaymentIntent(text: string): CashPaymentIntent | null {
  const command = text.normalize("NFC").replace(/[\u064B-\u065F]/g, "").trim()
    .replace(/[.!?¿¡،؟]/g, "").replace(/(?:[, ]+please|[, ]+בבקשה)$/iu, "").trim().replace(/\s+/g, " ");
  const exact = (Object.keys(choices) as CashPaymentIntent[]).find(key => choices[key].test(command));
  if (exact) return exact === "review" ? "mine" : exact;
  if (/^(?:(?:i.d like to|i want to|i would like to|can i|could i|may i|i.ll|let me|i need to) pay (?:my (?:share|part|portion|bill) |for my (?:meal|order) )?(?:in |with |by )?cash|(?:אני רוצה|אני מעוניין|אני מעוניינת|אשמח|אפשר|האם אפשר|אני יכול|אני יכולה) לשלם (?:את החלק שלי |על המנה שלי )?במזומן|(?:я хочу|можно ли|могу я|я хотел бы|я хотела бы) (?:заплатить|оплатить) (?:свою часть )?наличными|(?:هل يمكنني|أريد|أود|ممكن) (?:أن )?(?:أدفع|الدفع) (?:حصتي )?(?:نقدا|بالنقد|كاش)|(?:me gustaría|puedo|quisiera|quiero) pagar (?:mi parte |mi cuenta )?en efectivo|(?:je voudrais|j.aimerais|est-ce que je peux|puis-je|je veux) payer (?:ma part |mon repas )?en espèces)$/iu.test(command)) return "mine";
  return null;
}
