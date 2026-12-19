import { allergenList, unverifiedAllergy } from "./allergenNames";
import type { RunnerJobItem, RunnerTone } from "./runnerJobs";

export function stationText(locale: string) {
  return (en: string, he: string, ar: string, ru: string) =>
    locale === "he" ? he : locale === "ar" ? ar : locale === "ru" ? ru : en;
}

export function stationHeading(locale: string, key: string) {
  const t = stationText(locale);
  const labels: Record<string, string> = {
    starter: t("Starters", "מנות ראשונות", "المقبلات", "Закуски"),
    main: t("Mains", "עיקריות", "الأطباق الرئيسية", "Горячее"),
    dessert: t("Desserts", "קינוחים", "الحلويات", "Десерты"),
    NOW: t("NOW", "עכשיו", "الآن", "СЕЙЧАС"),
    WITH_STARTERS: t("WITH STARTERS", "עם הראשונות", "مع المقبلات", "С ЗАКУСКАМИ"),
    WITH_MAINS: t("WITH MAINS", "עם העיקריות", "مع الأطباق الرئيسية", "С ГОРЯЧИМ"),
  };
  return labels[key] ?? key;
}

export function StationAge({ locale, ageSeconds, tone }: { locale: string; ageSeconds: number; tone: RunnerTone }) {
  const t = stationText(locale);
  return <span className="station-job-meta">
    <bdi>{Math.floor(ageSeconds / 60)}{t("m", " דק׳", " د", " мин")}</bdi>
    {tone === "red" ? <em>{t("Urgent", "דחוף", "عاجل", "Срочно")}</em>
      : tone === "orange" ? <em>{t("Due soon", "בקרוב", "قريبًا", "Скоро")}</em> : null}
  </span>;
}

export function StationNote({ locale, notes, translations }: {
  locale: string; notes: string; translations?: Record<string, string>;
}) {
  if (!notes.trim()) return null;
  const t = stationText(locale);
  const localized = translations?.[locale];
  const translated = typeof localized === "string" && localized.trim();
  return <span>{translated ? t("Note", "הערה", "ملاحظة", "Заметка")
    : t("Original note", "הערה במקור", "الملاحظة الأصلية", "Исходная заметка")}: <bdi>{translated || notes}</bdi></span>;
}

export function StationLine({ item, locale }: { item: RunnerJobItem; locale: string }) {
  const t = stationText(locale);
  const missing = t("Check with manager", "יש לבדוק עם המנהל", "راجع المدير", "Уточните у менеджера");
  return <span className="station-line">
    <span>
      {item.modifier ? <>{t("Option", "תוספת", "خيار", "Опция")} <bdi>{item.parentName}</bdi>: </> : null}
      <bdi>{item.quantity}× {item.name || missing}</bdi>
      {!item.allergy && item.guestName ? <> · <bdi>{item.guestName}</bdi></> : null}
    </span>
    {item.allergy ? <span className="prep-allergy">
      <strong>⚠ {t("ALLERGY", "אלרגיה", "حساسية", "АЛЛЕРГИЯ")} · <bdi>{item.guestName || missing}</bdi></strong>
      {item.guestAllergens.length ? <span>{allergenList(locale, item.guestAllergens)}</span> : null}
      {item.allergyText ? <span><bdi>{unverifiedAllergy(locale, item.allergyText)}</bdi></span> : null}
      {!item.allergyText && !item.guestAllergens.length ? <span>{missing}</span> : null}
      <span>{t("Approved by", "אישר", "وافق عليه", "Подтвердил")}: <bdi>{item.approvedByName || missing}</bdi></span>
    </span> : null}
    <StationNote locale={locale} notes={item.notes} translations={item.noteTranslations} />
  </span>;
}
