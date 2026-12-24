import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "./firebase";
import { StationNote } from "./StationLine";
import { routeLabels } from "./serviceLabels";

type RequestRow = { sessionId: string; requestId: string; requestVersion: number; table: string; kind: keyof typeof routeLabels; note: string; noteTranslations?: Record<string, string>; status: "PENDING" | "COMPLETED" };
type Scope = { restaurantId: string; branchId: string };
export function ServiceQueue({ restaurantId, branchId, locale }: Scope & { locale: string }) {
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [failed, setFailed] = useState(false);
  const lang = locale === "he" ? 0 : locale === "ar" ? 2 : 1;
  useEffect(() => {
    if (busy) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await httpsCallable<Scope, RequestRow[]>(getFirebaseFunctions(), "stationServiceQueue", { timeout: 10000 })({ restaurantId, branchId });
        if (!cancelled) { setRows(result.data); setStale(false); }
      } catch {
        if (!cancelled) setStale(true);
      } finally {
        if (!cancelled) timer = setTimeout(load, 7000);
      }
    }
    void load();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [restaurantId, branchId, busy, revision]);
  async function update(row: RequestRow) {
    setBusy(true);
    setFailed(false);
    const { sessionId, requestId, requestVersion } = row;
    try {
      await httpsCallable(getFirebaseFunctions(), row.status === "PENDING" ? "completeTableServiceRequest" : "recallTableServiceRequest")({ sessionId, requestId, requestVersion });
      setRows(old => old.filter(item => item.requestId !== requestId));
    } catch { setFailed(true); }
    finally { setBusy(false); setRevision(n => n + 1); }
  }
  if (!stale && !failed && !rows.length) return null;
  return <section className="station-done">
    <strong>{["בקשות שירות","Service requests","طلبات الخدمة"][lang]}</strong>
    {(stale || failed) && <span role="alert">{["בדקו את החיבור ונסו שוב","Check connection and retry","تحقق من الاتصال وحاول مجددا"][lang]}</span>}
    {(["PENDING", "COMPLETED"] as const).map(status => rows.filter(r => r.status === status).map(row =>
      <button type="button" key={row.requestId} className={status === "PENDING" ? "primary-action" : "text-button"} disabled={busy || stale} onClick={() => void update(row)}>
        {row.table} · {routeLabels[row.kind]?.[lang] ?? row.kind} <StationNote locale={locale} notes={row.note} translations={row.noteTranslations} /> · {status === "PENDING" ? ["סימון כבוצע","Complete","إنجاز"][lang] : ["ביטול ביצוע","Undo","تراجع"][lang]}
      </button>))}
  </section>;
}
