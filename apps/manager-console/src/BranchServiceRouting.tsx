import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import type { BranchProfile } from "@voice-iot-waiter/firebase-data";
import { getFirebaseFunctions } from "./firebase";
import { routeLabels } from "./serviceLabels";

type RouteConfig = { stations: { id: string; name: string }[]; routes: Record<string, string> };

export function BranchServiceRouting({ restaurantId, branches, locale, offline }: {
  restaurantId: string; branches: BranchProfile[]; locale: string; offline: boolean;
}) {
  const [selected, setSelected] = useState("");
  const branchId = branches.some(branch => branch.id === selected) ? selected : branches[0]?.id ?? "";
  const [config, setConfig] = useState<{ branchId: string; data: RouteConfig } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [revision, setRevision] = useState(0);
  const lang = locale === "he" ? 0 : locale === "ar" ? 2 : 1;
  const copy = {
    title: ["ניתוב שירות לתחנה בסניף", "Branch station service routes", "توجيه الخدمة إلى محطة الفرع"],
    branch: ["סניף", "Branch", "الفرع"],
    fallback: ["ברירת המחדל של המסעדה", "Restaurant default", "الإعداد الافتراضي للمطعم"],
    save: ["שמירת ניתוב הסניף", "Save branch routes", "حفظ توجيه الفرع"],
    loading: ["טוען תחנות", "Loading stations", "جار تحميل المحطات"],
    empty: ["אין תחנות פעילות בסניף", "No active stations in this branch", "لا توجد محطات نشطة في هذا الفرع"],
    error: ["טעינת או שמירת הניתוב נכשלה", "Could not load or save routes", "تعذر تحميل أو حفظ التوجيه"],
    retry: ["נסה שוב", "Retry", "أعد المحاولة"],
    saved: ["ניתוב הסניף נשמר", "Branch routes saved", "تم حفظ التوجيه"],
  };
  const data = config?.branchId === branchId ? config.data : null;
  useEffect(() => {
    setSaved(false);
    setError(false);
    setConfig(null);
    if (!branchId || offline) return;
    let active = true;
    void httpsCallable<{ restaurantId: string; branchId: string }, RouteConfig>(getFirebaseFunctions(), "branchServiceRoutes")({ restaurantId, branchId })
      .then(result => { if (active) setConfig({ branchId, data: result.data }); })
      .catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [restaurantId, branchId, offline, revision]);

  if (!branchId) return null;
  return <form className="settings-form" onSubmit={async event => {
    event.preventDefault();
    if (!data || busy || offline) return;
    setBusy(true);
    setError(false);
    setSaved(false);
    try {
      const result = await httpsCallable<{ restaurantId: string; branchId: string; routes: Record<string, string> }, RouteConfig>(getFirebaseFunctions(), "branchServiceRoutes")({ restaurantId, branchId, routes: data.routes });
      setConfig({ branchId, data: result.data });
      setSaved(true);
    } catch { setError(true); }
    finally { setBusy(false); }
  }}>
    <fieldset className="report-count">
      <legend>{copy.title[lang]}</legend>
      <label className="field">
        <span>{copy.branch[lang]}</span>
        <select value={branchId} disabled={busy} onChange={event => setSelected(event.target.value)}>
          {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </select>
      </label>
      {error ? <p role="alert">{copy.error[lang]} <button className="text-button" type="button" disabled={offline || busy} onClick={() => setRevision(n => n + 1)}>{copy.retry[lang]}</button></p> : null}
      {!data && !error ? <p role="status">{copy.loading[lang]}</p> : null}
      {data && !data.stations.length ? <p>{copy.empty[lang]}</p> : null}
      {saved ? <p role="status">{copy.saved[lang]}</p> : null}
      {data && Object.entries(routeLabels).map(([kind, labels]) => <label className="field" key={kind}>
        <span>{labels[lang]}</span>
        <select value={data.routes[kind] ?? ""} disabled={busy || offline} onChange={event => {
          const stationId = event.target.value;
          setConfig(old => {
            if (!old || old.branchId !== branchId) return old;
            const routes = { ...old.data.routes };
            if (stationId) routes[kind] = stationId;
            else delete routes[kind];
            return { branchId, data: { ...old.data, routes } };
          });
        }}>
          <option value="">{copy.fallback[lang]}</option>
          {data.stations.map(station => <option key={station.id} value={station.id}>{station.name}</option>)}
        </select>
      </label>)}
      <button type="submit" className="primary-action" disabled={!data || busy || offline}>{copy.save[lang]}</button>
    </fieldset>
  </form>;
}
