import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import { endOfDayCsv, type CashRevision, type EndOfDayNumbers } from "./endOfDayCsv";
import { getFirebaseFunctions } from "./firebase";

interface Report extends EndOfDayNumbers {
  availableShifts: string[];
  cashCount: CashRevision | null;
}

const COPY = {
  en: {
    title: "Report",
    all: "All day",
    morning: "Morning",
    dinner: "Dinner",
    download: "Download",
    total: "Total",
    vat: "VAT included (18%)",
    card: "PayPlus card sales",
    historicalCard: "Historical card sales",
    cash: "Cash",
    expected: "Expected cash",
    history: "Count history",
    date: "Business date",
    incomplete: "Some receipts have no full item allocation. Guest and dish counts are partial.",
    unavailable: "Unavailable",
    kinds: { VOID: "Void", COMP: "Comp", SEAT: "Unpaid seat", TABLE: "Exceptional table closure", REMAKE: "Remake", REVERSAL: "Cash reversal", REJECTED: "Rejected item" },
    noneRecorded: "None recorded",
    tables: "Tables",
    guests: "Guests",
    average: "Per guest",
    adjustments: "Adjustments and exceptions",
    charges: {"UNDECIDED": "Undecided", "NONE": "No charge", "ONCE": "Charge once", "TWICE": "Charge twice"},
    coverage: "Only recorded events are available. Missing amounts and reasons are unknown.",
    dishes: "Top dishes",
    dishesEmpty: "No dishes in this period.",
    stock: "Out-of-stock times",
    stockEmpty: "Out-of-stock times are not recorded.",
    count: "Cash counted",
    note: "Note",
    save: "Save count",
    variance: "Variance",
    countedBy: "Counted by",
    empty: "No payments in this period.",
    loading: "Loading the report",
    failed: "The report could not be loaded.",
    dayBoundary: "This day runs from midnight to midnight in",
    dayCutoff: "This day runs from the saved cutoff to the next cutoff in",
    shiftsLater: "Unavailable shifts need valid hours in Settings.",
  },
  he: {
    title: "דוח",
    all: "כל היום",
    morning: "בוקר",
    dinner: "ערב",
    download: "הורדה",
    total: "סה״כ",
    vat: "מע״מ כלול (18%)",
    card: "מכירות אשראי PayPlus",
    historicalCard: "מכירות אשראי היסטוריות",
    cash: "מזומן",
    expected: "מזומן צפוי",
    history: "היסטוריית ספירות",
    date: "יום עסקים",
    incomplete: "חלק מהתשלומים לא שויכו במלואם לפריטים. ספירת האורחים והמנות חלקית.",
    unavailable: "לא זמין",
    kinds: { VOID: "ביטול", COMP: "על חשבון הבית", SEAT: "מקום שלא שולם", TABLE: "סגירת שולחן חריגה", REMAKE: "הכנה חוזרת", REVERSAL: "ביטול גביית מזומן", REJECTED: "פריט שנדחה" },
    noneRecorded: "אין רשומות",
    tables: "שולחנות",
    guests: "אורחים",
    average: "לאורח",
    adjustments: "התאמות וחריגים",
    charges: {"UNDECIDED": "טרם הוחלט", "NONE": "ללא חיוב", "ONCE": "חיוב פעם אחת", "TWICE": "חיוב פעמיים"},
    coverage: "רק אירועים שתועדו זמינים. סכומים וסיבות חסרים אינם ידועים.",
    dishes: "מנות מובילות",
    dishesEmpty: "אין מנות בתקופה הזו.",
    stock: "זמני אזילה",
    stockEmpty: "זמני אזילה לא נשמרים.",
    count: "מזומן שנספר",
    note: "הערה",
    save: "שמירת ספירה",
    variance: "הפרש",
    countedBy: "נספר על ידי",
    empty: "אין תשלומים בתקופה הזו.",
    loading: "הדוח נטען",
    failed: "לא ניתן לטעון את הדוח.",
    dayBoundary: "היום נספר מחצות עד חצות לפי",
    dayCutoff: "היום נספר משעת הסגירה השמורה עד אותה שעה למחרת לפי",
    shiftsLater: "למשמרות לא זמינות יש לשמור שעות תקינות בהגדרות.",
  },
  ru: {
    title: "Отчёт",
    all: "Весь день",
    morning: "Утро",
    dinner: "Ужин",
    download: "Скачать",
    total: "Итого",
    vat: "НДС включён (18%)",
    card: "Продажи картой PayPlus",
    historicalCard: "Исторические продажи по карте",
    cash: "Наличные",
    expected: "Ожидается наличных",
    history: "История подсчётов",
    date: "Рабочая дата",
    incomplete: "Часть оплат не привязана к позициям. Число гостей и блюд неполное.",
    unavailable: "Нет данных",
    kinds: { VOID: "Отмена", COMP: "За счёт заведения", SEAT: "Неоплаченное место", TABLE: "Исключительное закрытие стола", REMAKE: "Повторное приготовление", REVERSAL: "Отмена сбора наличных", REJECTED: "Отклонённое блюдо" },
    noneRecorded: "Нет записей",
    tables: "Столы",
    guests: "Гости",
    average: "На гостя",
    adjustments: "Корректировки и исключения",
    charges: {"UNDECIDED": "Не решено", "NONE": "Без оплаты", "ONCE": "Один раз", "TWICE": "Дважды"},
    coverage: "Доступны только записанные события. Пропущенные суммы и причины неизвестны.",
    dishes: "Популярные блюда",
    dishesEmpty: "В этом периоде нет блюд.",
    stock: "Время отсутствия",
    stockEmpty: "Время отсутствия блюд не записывается.",
    count: "Пересчитано наличных",
    note: "Заметка",
    save: "Сохранить подсчёт",
    variance: "Расхождение",
    countedBy: "Посчитал",
    empty: "В этом периоде нет оплат.",
    loading: "Отчёт загружается",
    failed: "Не удалось загрузить отчёт.",
    dayBoundary: "Сутки считаются от полуночи до полуночи в",
    dayCutoff: "Сутки считаются от сохранённого закрытия до следующего закрытия в",
    shiftsLater: "Для недоступных смен задайте корректные часы в настройках.",
  },
  ar: {
    title: "التقرير",
    all: "طوال اليوم",
    morning: "الصباح",
    dinner: "المساء",
    download: "تنزيل",
    total: "الإجمالي",
    vat: "ضريبة القيمة المضافة مشمولة (18%)",
    card: "مبيعات بطاقة PayPlus",
    historicalCard: "مبيعات بطاقة تاريخية",
    cash: "نقداً",
    expected: "النقد المتوقع",
    history: "سجل العد",
    date: "تاريخ العمل",
    incomplete: "بعض الإيصالات بلا توزيع كامل للأصناف. أعداد الضيوف والأطباق جزئية.",
    unavailable: "غير متاح",
    kinds: { VOID: "إلغاء", COMP: "على حساب المطعم", SEAT: "مقعد غير مدفوع", TABLE: "إغلاق طاولة استثنائي", REMAKE: "إعادة تحضير", REVERSAL: "عكس تحصيل نقدي", REJECTED: "صنف مرفوض" },
    noneRecorded: "لا توجد سجلات",
    tables: "الطاولات",
    guests: "الضيوف",
    average: "لكل ضيف",
    adjustments: "التعديلات والاستثناءات",
    charges: {"UNDECIDED": "لم يُحسم", "NONE": "دون رسوم", "ONCE": "مرة واحدة", "TWICE": "مرتين"},
    coverage: "تتوفر الأحداث المسجّلة فقط. المبالغ والأسباب الناقصة غير معروفة.",
    dishes: "الأطباق الأكثر طلباً",
    dishesEmpty: "لا توجد أطباق في هذه الفترة.",
    stock: "أوقات نفاد المخزون",
    stockEmpty: "لا تُسجَّل أوقات نفاد المخزون.",
    count: "النقد المعدود",
    note: "ملاحظة",
    save: "حفظ العد",
    variance: "الفرق",
    countedBy: "عدّه",
    empty: "لا توجد مدفوعات في هذه الفترة.",
    loading: "جارٍ تحميل التقرير",
    failed: "تعذر تحميل التقرير.",
    dayBoundary: "يُحتسب هذا اليوم من منتصف الليل حتى منتصف الليل في",
    dayCutoff: "يُحتسب هذا اليوم من وقت الإغلاق المحفوظ حتى الإغلاق التالي في",
    shiftsLater: "الورديات غير المتاحة تحتاج ساعات صحيحة في الإعدادات.",
  },
} as const;

function copyFor(locale: string) {
  if (locale === "he") return COPY.he;
  if (locale === "ru") return COPY.ru;
  if (locale === "ar") return COPY.ar;
  return COPY.en;
}

function shekels(minor: number): string {
  return `₪${(minor / 100).toFixed(2)}`;
}

type Props = { restaurantId: string; branchId: string; locale: string };

export function EndOfDayReport(props: Props) {
  return <BranchReport key={JSON.stringify([props.restaurantId, props.branchId])} {...props} />;
}

function BranchReport({ restaurantId, branchId, locale }: Props) {
  const copy = copyFor(locale);
  const [date, setDate] = useState("");
  const [shift, setShift] = useState("ALL");
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setReport(null);
    void httpsCallable<{ restaurantId: string; branchId: string; date?: string; shift: string }, Report>(getFirebaseFunctions(), "getEndOfDayReport")({ restaurantId, branchId, ...(date ? { date } : {}), shift })
      .then((result) => {
        if (cancelled) return;
        setReport(result.data);
        setCounted(result.data.countedMinor === null ? "" : (result.data.countedMinor / 100).toFixed(2));
        setNote(result.data.cashCount?.note ?? "");
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setReport(null);
        setError(cause instanceof Error ? cause.message : copy.failed);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [restaurantId, branchId, date, shift, copy.failed]);

  const countedMinor = Math.round(Number(counted.replace(",", ".")) * 100);
  const valid = /^\d+(?:[.,]\d{1,2})?$/.test(counted) && Number.isSafeInteger(countedMinor);
  const timestamp = (ms: number | null) => ms === null ? copy.unavailable : new Intl.DateTimeFormat(locale, {
    timeZone: report?.timeZone, dateStyle: "short", timeStyle: "medium",
  }).format(ms);

  async function saveCount(event: React.FormEvent) {
    event.preventDefault();
    if (!valid || saving || loading || !report) return;
    setSaving(true);
    setError(null);
    try {
      const result = await httpsCallable<Record<string, unknown>, Report>(getFirebaseFunctions(), "recordEndOfDayCashCount")({
        restaurantId, branchId, date: report.date, shift, countedMinor, note,
      });
      setReport(result.data);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.failed);
    } finally {
      setSaving(false);
    }
  }

  function download() {
    if (!report) return;
    const blob = new Blob([`\uFEFF${endOfDayCsv(report)}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `gaia-report-${report.date}-${report.shift}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="station-board report-sheet" aria-label={copy.title} dir={locale === "he" || locale === "ar" ? "rtl" : "ltr"} style={{ overflowWrap: "anywhere" }}>
      <header className="station-head">
        <h2>{copy.title}</h2>
      </header>
      <div className="report-filters">
        <select aria-label={copy.title} value={shift} disabled={saving || loading} onChange={(event) => {
          setDate(report?.date ?? date);
          setReport(null);
          setShift(event.target.value);
        }}>
          <option value="ALL">{copy.all}</option>
          <option value="MORNING" disabled={!report?.availableShifts.includes("MORNING")}>{copy.morning}</option>
          <option value="DINNER" disabled={!report?.availableShifts.includes("DINNER")}>{copy.dinner}</option>
        </select>
        <input type="date" aria-label={copy.date} disabled={saving} value={date || report?.date || ""} onChange={(event) => {
          if (event.target.value !== date) {
            setReport(null);
            setDate(event.target.value);
          }
        }} />
        <button type="button" className="secondary-action" disabled={!report || loading || saving} onClick={download}>{copy.download}</button>
      </div>
      {report ? <p className="report-note">{report.dayCutoff ? copy.dayCutoff : copy.dayBoundary} {report.timeZone}{report.dayCutoff ? ` (${report.dayCutoff})` : ""}.{report.availableShifts.length < 3 ? ` ${copy.shiftsLater}` : ""}</p> : null}
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      {loading ? <div className="empty"><strong>{copy.loading}</strong></div> : null}
      {report && !loading ? (
        <>
          <div className="report-totals">
            <p><span>{copy.total}</span><strong>{shekels(report.salesMinor)}</strong></p>
            <p><span>{copy.vat}</span><strong>{shekels(report.vatMinor)}</strong></p>
            {(report.payplusMinor ?? 0) > 0 && <p><span>{copy.card}</span><strong>{shekels(report.payplusMinor ?? 0)}</strong></p>}
            {(report.historicalCardMinor ?? 0) > 0 && <p><span>{copy.historicalCard}</span><strong>{shekels(report.historicalCardMinor ?? 0)}</strong></p>}
            <p><span>{copy.cash}</span><strong>{shekels(report.cashMinor)}</strong></p>
            <p><span>{copy.tables} {report.tableCount} · {copy.guests} {report.guestCount}</span><strong>{copy.average} {report.averagePerGuestMinor === null ? "—" : shekels(report.averagePerGuestMinor)}</strong></p>
          </div>
          {report.incompleteAllocation && <p className="report-note">{copy.incomplete}</p>}
          {report.salesMinor === 0 ? <div className="empty"><strong>{copy.empty}</strong></div> : null}
          <details>
            <summary>{copy.adjustments} · {report.adjustments ? (report.adjustments.length || copy.noneRecorded) : copy.unavailable}</summary>
            <p className="report-note">{copy.coverage}</p>
            <ul className="report-list">
              {report.adjustments?.map((entry, index) => <li key={index}>
                <span>{copy.kinds[entry.kind]} · {entry.subject && <><bdi>{entry.subject}</bdi> · </>}{timestamp(entry.atMs)}<br />
                  {entry.charge && <>{copy.charges[entry.charge]} · </>}
                  {entry.charge !== "UNDECIDED" && <><bdi>{entry.managerName || copy.unavailable}</bdi> · </>}
                  <bdi>{entry.reason || copy.unavailable}</bdi></span>
                <strong dir="ltr">{entry.charge === "UNDECIDED" ? "—" : entry.amountMinor === null ? copy.unavailable : shekels(entry.amountMinor)}</strong>
              </li>)}
            </ul>
          </details>
          <section>
            <h3>{copy.dishes}</h3>
            {report.dishes.length === 0 ? <p className="report-note">{copy.dishesEmpty}</p> : (
              <ul className="report-list">
                {report.dishes.map((dish) => <li key={dish.name}><span>{dish.quantity}× {dish.name}</span><strong>{shekels(dish.amountMinor)}</strong></li>)}
              </ul>
            )}
          </section>
          <section>
            <h3>{copy.stock}</h3>
            {report.outOfStock?.length ? <ul className="report-list">
              {report.outOfStock.map((entry, index) => <li key={index}><bdi>{entry.name || copy.unavailable}</bdi><span>{timestamp(entry.atMs)}</span></li>)}
            </ul> : <p className="report-note">{report.outOfStockRecorded ? copy.noneRecorded : copy.stockEmpty}</p>}
          </section>
          <form className="report-count" onSubmit={(event) => void saveCount(event)}>
            <h3>{copy.count}</h3>
            <p className="report-note">{copy.expected}: {shekels(report.expectedCashMinor)}</p>
            <label className="field"><span>{copy.cash}</span>
              <input inputMode="decimal" disabled={saving} aria-invalid={Boolean(counted) && !valid} value={counted} onChange={(event) => setCounted(event.target.value)} required />
            </label>
            <label className="field"><span>{copy.note}</span>
              <input maxLength={200} disabled={saving} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <button type="submit" disabled={saving || !valid}>{copy.save}</button>
            {report.varianceMinor !== null ? (
              <p className="report-note">{copy.variance} <bdi dir="ltr">{shekels(report.varianceMinor)}</bdi> · {copy.countedBy} {report.cashCount?.managerName || "—"} · {timestamp(report.cashCount?.updatedAtMs ?? null)}</p>
            ) : null}
          </form>
          {report.cashHistory?.length ? <details>
            <summary>{copy.history} ({report.cashHistory.length})</summary>
            <ul className="report-list">
              {report.cashHistory.map((row) => <li key={row.revision}>
                <span>{timestamp(row.updatedAtMs)} · <bdi>{row.managerName}</bdi> · <bdi>{row.note}</bdi><br />
                  {copy.expected}: {row.expectedCashMinor === null ? copy.unavailable : shekels(row.expectedCashMinor)} · {copy.count}: {shekels(row.countedMinor)}</span>
                <strong>{copy.variance} <bdi dir="ltr">{row.varianceMinor === null ? copy.unavailable : shekels(row.varianceMinor)}</bdi></strong>
              </li>)}
            </ul>
          </details> : null}
        </>
      ) : null}
    </section>
  );
}
