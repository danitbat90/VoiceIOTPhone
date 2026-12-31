import type { RemakePricing } from "./approvalQueue";

export type RemakeCharge = "ONCE" | "TWICE" | "NONE";

const CHARGE_LABEL: Record<RemakeCharge, { he: string; en: string; ru: string; ar: string }> = {
  ONCE: { he: "חיוב פעם אחת", en: "Charge once", ru: "Списать один раз", ar: "تحصيل مرة واحدة" },
  TWICE: { he: "חיוב פעמיים", en: "Charge twice", ru: "Списать дважды", ar: "تحصيل مرتين" },
  NONE: { he: "ללא חיוב", en: "No charge", ru: "Без оплаты", ar: "بدون تحصيل" },
};

export function money(minor: number, currency: string, locale: string): string {
  const code = /^[A-Z]{3}$/.test(currency) ? currency : "ILS";
  const intl = locale === "he" ? "he-IL" : locale === "ar" ? "ar" : locale === "ru" ? "ru-RU" : "en-US";
  try {
    return new Intl.NumberFormat(intl, {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${code}`;
  }
}

export function RemakeChargeOptions({ pricing, language, disabled, onChoose }: {
  pricing?: RemakePricing;
  language: string;
  disabled: boolean;
  onChoose: (charge: RemakeCharge) => void;
}) {
  const copy = (he: string, en: string, ru: string, ar: string) =>
    language === "he" ? he : language === "ru" ? ru : language === "ar" ? ar : en;
  const price = pricing?.priceMinor;
  const blocked = {
    ONCE: false,
    TWICE: pricing?.canChargeTwice === false,
    NONE: pricing?.canWaive === false,
  };
  return <>
    <span>{price == null ? copy("המחיר לא זמין", "Price unavailable", "Цена недоступна", "السعر غير متاح")
      : money(price, pricing?.currency ?? "ILS", language)}</span>
    {(["ONCE", "TWICE", "NONE"] as const).map(charge => (
      <button key={charge} type="button" className="secondary-action"
        disabled={disabled || price == null || blocked[charge]} onClick={() => onChoose(charge)}>
        {CHARGE_LABEL[charge][language as "he" | "ru" | "ar"] ?? CHARGE_LABEL[charge].en}
      </button>
    ))}
    {blocked.NONE && <span>{copy("המנה כבר שולמה או שמורה לתשלום. אי אפשר לבטל את החיוב.",
      "The dish is paid or reserved for payment. Its charge cannot be waived.",
      "Блюдо оплачено или зарезервировано для оплаты. Списать сумму нельзя.",
      "تم دفع ثمن الطبق أو حجزه للدفع. لا يمكن إلغاء الرسوم.")}</span>}
    {blocked.TWICE && <span>{copy("לא ניתן לחייב שוב מושב שנסגר.", "A closed seat cannot be charged again.",
      "Закрытое место нельзя оплатить повторно.", "لا يمكن تحصيل رسوم إضافية لمقعد مغلق.")}</span>}
  </>;
}
