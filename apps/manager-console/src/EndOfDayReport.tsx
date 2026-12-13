import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import { endOfDayCsv, type EndOfDayNumbers } from "./endOfDayCsv";
import { getFirebaseFunctions } from "./firebase";

interface CashCount {
  countedMinor: number;
  note: string;
  managerName: string;
  updatedAtMs: number | null;
}

interface Report extends EndOfDayNumbers {
  timeZoneConfigured: boolean;
  dayCutoff?: string | null;
  shiftHoursConfigured: boolean;
  cashCount: CashCount | null;
  outOfStockRecorded: boolean;
  adjustments: unknown[];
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
    card: "Card / wallet / Bit",
    cash: "Cash",
    refunds: "Refunds",
    noneRecorded: "None recorded",
    tables: "Tables",
    guests: "Guests",
    average: "Per guest",
    adjustments: "Voids, comps, remakes, and closed seats",
    adjustmentsEmpty: "No voids, comps, remakes, refunds, or closed seats are recorded.",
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
    shiftsLater: "Morning and Dinner stay unavailable until shift hours are saved in Settings.",
  },
  he: {
    title: "דוח",
    all: "כל היום",
    morning: "בוקר",
    dinner: "ערב",
    download: "הורדה",
    total: "סה״כ",
    vat: "מע״מ כלול (18%)",
    card: "כרטיס / ארנק / ביט",
    cash: "מזומן",
    refunds: "החזרים",
    noneRecorded: "אין רשומות",
    tables: "שולחנות",
    guests: "אורחים",
    average: "לאורח",
    adjustments: "ביטולים, זיכויים, מנות חוזרות וסגירת מקומות",
    adjustmentsEmpty: "אין ביטולים, זיכויים, מנות חוזרות, החזרים או סגירת מקומות.",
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
    shiftsLater: "בוקר וערב יהיו זמינים אחרי שמירת שעות המשמרת בהגדרות.",
  },
  ru: {
    title: "Отчёт",
    all: "Весь день",
    morning: "Утро",
    dinner: "Ужин",
    download: "Скачать",
    total: "Итого",
    vat: "НДС включён (18%)",
    card: "Карта / кошелёк / Bit",
    cash: "Наличные",
    refunds: "Возвраты",
    noneRecorded: "Нет записей",
    tables: "Столы",
    guests: "Гости",
    average: "На гостя",
    adjustments: "Отмены, компенсации, повторные блюда и закрытые места",
    adjustmentsEmpty: "Нет отмен, компенсаций, повторных блюд, возвратов или закрытых мест.",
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
    shiftsLater: "Утро и ужин появятся после сохранения часов смены в настройках.",
  },
} as const;

function copyFor(locale: string) {
  if (locale === "he") return COPY.he;
  if (locale === "ru") return COPY.ru;
  return COPY.en;
}

function shekels(minor: number): string {
  return `₪${(minor / 100).toFixed(2)}`;
}

export function EndOfDayReport({ restaurantId, branchId, locale }: { restaurantId: string; branchId: string; locale: string }) {
  const copy = copyFor(locale);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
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
    void httpsCallable<{ restaurantId: string; branchId: string; date: string; shift: string }, Report>(getFirebaseFunctions(), "getEndOfDayReport")({ restaurantId, branchId, date, shift })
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

  async function saveCount(event: React.FormEvent) {
    event.preventDefault();
    const countedMinor = Math.round(Number(counted) * 100);
    if (!Number.isInteger(countedMinor) || countedMinor < 0) return;
    setSaving(true);
    setError(null);
    try {
      const result = await httpsCallable<Record<string, unknown>, Report>(getFirebaseFunctions(), "recordEndOfDayCashCount")({
        restaurantId, branchId, date, shift, countedMinor, note,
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
    <section className="station-board report-sheet" aria-label={copy.title}>
      <header className="station-head">
        <h2>{copy.title}</h2>
      </header>
      <div className="report-filters">
        <select aria-label={copy.title} value={shift} onChange={(event) => setShift(event.target.value)}>
          <option value="ALL">{copy.all}</option>
          <option value="MORNING">{copy.morning}</option>
          <option value="DINNER">{copy.dinner}</option>
        </select>
        <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
        <button type="button" className="secondary-action" disabled={!report} onClick={download}>{copy.download}</button>
      </div>
      {report ? <p className="report-note">{report.dayCutoff ? copy.dayCutoff : copy.dayBoundary} {report.timeZone}{report.dayCutoff ? ` (${report.dayCutoff})` : ""}.{report.shiftHoursConfigured ? "" : ` ${copy.shiftsLater}`}</p> : null}
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      {loading ? <div className="empty"><strong>{copy.loading}</strong></div> : null}
      {report && !loading ? (
        <>
          <div className="report-totals">
            <p><span>{copy.total}</span><strong>{shekels(report.salesMinor)}</strong></p>
            <p><span>{copy.vat}</span><strong>{shekels(report.vatMinor)}</strong></p>
            <p><span>{copy.card}</span><strong>{shekels(report.gaiaMinor)}</strong></p>
            <p><span>{copy.cash}</span><strong>{shekels(report.cashMinor)}</strong></p>
            <p><span>{copy.refunds}</span><strong>{report.refundMinor === 0 ? copy.noneRecorded : shekels(report.refundMinor)}</strong></p>
            <p><span>{copy.tables} {report.tableCount} · {copy.guests} {report.guestCount}</span><strong>{report.averagePerGuestMinor === null ? "—" : shekels(report.averagePerGuestMinor)}</strong></p>
          </div>
          {report.salesMinor === 0 ? <div className="empty"><strong>{copy.empty}</strong></div> : null}
          <section>
            <h3>{copy.adjustments}</h3>
            <p className="report-note">{copy.adjustmentsEmpty}</p>
          </section>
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
            <p className="report-note">{report.outOfStockRecorded ? "" : copy.stockEmpty}</p>
          </section>
          <form className="report-count" onSubmit={(event) => void saveCount(event)}>
            <h3>{copy.count}</h3>
            <label className="field"><span>{copy.cash}</span>
              <input inputMode="decimal" value={counted} onChange={(event) => setCounted(event.target.value)} required />
            </label>
            <label className="field"><span>{copy.note}</span>
              <input maxLength={200} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <button type="submit" disabled={saving}>{copy.save}</button>
            {report.varianceMinor !== null ? (
              <p className="report-note">{copy.variance} {shekels(report.varianceMinor)} · {copy.countedBy} {report.cashCount?.managerName || "—"}</p>
            ) : null}
          </form>
        </>
      ) : null}
    </section>
  );
}
