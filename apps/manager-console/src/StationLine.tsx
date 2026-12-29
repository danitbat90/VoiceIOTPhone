import { allergenList, unverifiedAllergy } from "./allergenNames";
import type { RunnerJobItem, RunnerTone } from "./runnerJobs";

export function stationText(locale: string) {
  return (en: string, he: string, ar: string, ru: string) =>
    locale === "he" ? he : locale === "ar" ? ar : locale === "ru" ? ru : en;
}

export function stationDir(locale: string): "rtl" | "ltr" {
  return locale === "he" || locale === "ar" ? "rtl" : "ltr";
}

export function stationClockLocale(locale: string): string {
  return locale === "he" ? "he-IL" : locale === "ar" ? "ar" : locale === "ru" ? "ru-RU" : "en-GB";
}

export function formatStationAge(locale: string, ageSeconds: number): string {
  const total = Math.max(0, Math.floor(ageSeconds));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const t = stationText(locale);
  if (minutes <= 0) return `${seconds}${t("s", " שנ׳", " ث", " с")}`;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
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
  const minutes = Math.floor(Math.max(0, ageSeconds) / 60);
  const seconds = Math.max(0, Math.floor(ageSeconds)) % 60;
  const spoken = minutes > 0
    ? t(`${minutes} min ${seconds} s`, `${minutes} דק׳ ${seconds} שנ׳`, `${minutes} د ${seconds} ث`, `${minutes} мин ${seconds} с`)
    : t(`${seconds} s`, `${seconds} שנ׳`, `${seconds} ث`, `${seconds} с`);
  return <span className="station-job-meta">
    <bdi aria-label={spoken}>{formatStationAge(locale, ageSeconds)}</bdi>
    {tone === "red" ? <em>{t("Urgent", "דחוף", "عاجل", "Срочно")}</em>
      : tone === "orange" ? <em>{t("Due soon", "בקרוב", "قريبًا", "Скоро")}</em> : null}
  </span>;
}

export function StationMoveBadge({ locale, movedFromTableLabel, movedFromTableId }: {
  locale: string; movedFromTableLabel?: string; movedFromTableId?: string;
}) {
  const from = movedFromTableLabel?.trim() || movedFromTableId?.trim();
  if (!from) return null;
  const t = stationText(locale);
  return <span className="station-moved">{t("Moved from", "הועבר מ", "نُقل من", "Перенесён с")} <bdi>{from}</bdi></span>;
}

export function StationRemakeBadge({ locale, remake, remakeReason }: {
  locale: string; remake?: boolean; remakeReason?: string;
}) {
  if (!remake && !remakeReason?.trim()) return null;
  const t = stationText(locale);
  return <span className="station-remake">
    <span className="station-remake-icon" aria-hidden="true">🔁</span>{" "}
    {t("REMAKE", "הכנה חוזרת", "إعادة تحضير", "ПОВТОР")}
    {remakeReason?.trim() ? <> · <bdi>{remakeReason.trim()}</bdi></> : null}
  </span>;
}

export function StationNote({ locale, notes, translations }: {
  locale: string; notes: string; translations?: Record<string, string>;
}) {
  if (!notes.trim()) return null;
  const t = stationText(locale);
  const localized = translations?.[locale];
  const translated = typeof localized === "string" && localized.trim();
  const original = t("Original note", "הערה במקור", "الملاحظة الأصلية", "Исходная заметка");
  return <span>{translated ? t("Note", "הערה", "ملاحظة", "Заметка") : original}: <bdi>{translated || notes}</bdi>
    {translated && translated !== notes.trim() ? <small className="station-original-note"> ({original}: <bdi>{notes}</bdi>)</small> : null}</span>;
}

export function StationLine({ item, locale, cardBadge = false }: { item: RunnerJobItem; locale: string; cardBadge?: boolean }) {
  const t = stationText(locale);
  const missing = t("Check with manager", "יש לבדוק עם המנהל", "راجع المدير", "Уточните у менеджера");
  return <span className={item.nested ? "station-line is-nested" : "station-line"}>
    <span>
      {item.nested ? <>{t("Option", "תוספת", "خيار", "Опция")}: </>
        : item.modifier ? <>{t("Option", "תוספת", "خيار", "Опция")} <bdi>{item.parentName}</bdi>: </> : null}
      <bdi>{item.quantity}× {item.name || missing}</bdi>
      {item.guestName ? <> · <bdi>{item.guestName}</bdi></> : null}
    </span>
    {cardBadge ? null : <StationRemakeBadge locale={locale} remake={item.remake} remakeReason={item.remakeReason} />}
    {item.allergy ? <span className="prep-allergy">
      <strong>⚠ {t("ALLERGY", "אלרגיה", "حساسية", "АЛЛЕРГИЯ")} · <bdi>{item.guestName || missing}</bdi></strong>
      {item.guestAllergens.length ? <span>{allergenList(locale, item.guestAllergens)}</span> : null}
      {item.allergyText ? <span><bdi>{unverifiedAllergy(locale, item.allergyText)}</bdi></span> : null}
      {!item.allergyText && !item.guestAllergens.length ? <span>{missing}</span> : null}
      <span>{t("Approved by", "אישר", "وافق عليه", "Подтвердил")}: <bdi>{item.approvedByName || missing}</bdi></span>
    </span> : item.approvedByName ? <span>{t("Approved by", "אישר", "وافق عليه", "Подтвердил")}: <bdi>{item.approvedByName}</bdi></span> : null}
    <StationNote locale={locale} notes={item.notes} translations={item.noteTranslations} />
  </span>;
}
