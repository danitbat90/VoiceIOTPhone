import { type StationTimers, clearTable, DEFAULT_STATION_TIMERS, getSeatingBoard, subscribeRestaurantProfile } from "@voice-iot-waiter/firebase-data";
import { collection, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useStationChime } from "./useStationChime";
import { useEffect, useMemo, useState } from "react";
import { getDb, getFirebaseFunctions } from "./firebase";
import { allergenList } from "./allergenNames";
import { buildRunnerJobs, recentDoneServices, recentRunnerPickups, type DoneServiceRequest, type RunnerCashRequest, type RunnerJob, type RunnerServiceRequest, type RunnerTask } from "./runnerJobs";

interface Station { id: string; name: string }

const SERVICE_LABELS: Record<string, { he: string; en: string }> = {
  CUTLERY: { he: "סכו״ם", en: "Cutlery" },
  NAPKINS: { he: "מפיות", en: "Napkins" },
  WATER: { he: "מים", en: "Water" },
  STAFF: { he: "איש צוות", en: "Call staff" },
  TAKEAWAY: { he: "קופסה לדרך", en: "Takeaway box" },
  HIGH_CHAIR: { he: "כיסא תינוק", en: "High chair" },
  BILL: { he: "חשבון", en: "Bill" },
  MISSING_ITEM: { he: "פריט חסר", en: "Missing item" },
  RETURN_DISH: { he: "להחזיר את המנה", en: "Return the dish" },
  OTHER: { he: "אחר", en: "Other" },
};

function secondsOf(value: unknown): number | undefined {
  const stamp = value as Timestamp | undefined;
  return typeof stamp?.seconds === "number" ? stamp.seconds : undefined;
}

function minutes(ageSeconds: number): string {
  return `${Math.floor(ageSeconds / 60)}m`;
}

export function RunnersBoard({ restaurantId, branchId, he, locale, deviceTimers, onChime }: { restaurantId: string; branchId: string; he: boolean; locale?: string; deviceTimers?: StationTimers; onChime?: () => void }) {
  const language = locale ?? (he ? "he" : "en");
  const [stations, setStations] = useState<Station[]>([]);
  const [tasksByStation, setTasksByStation] = useState<Record<string, RunnerTask[]>>({});
  const [requests, setRequests] = useState<RunnerServiceRequest[]>([]);
  const [cashRequests, setCashRequests] = useState<RunnerCashRequest[]>([]);
  const [doneServices, setDoneServices] = useState<DoneServiceRequest[]>([]);
  const [clearing, setClearing] = useState<{ id: string; label: string; clearingOutstandingMinor: number }[]>([]);
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [runnerMinutes, setRunnerMinutes] = useState({ orange: DEFAULT_STATION_TIMERS.runnersOrange, red: DEFAULT_STATION_TIMERS.runnersRed });

  useEffect(() => {
    if (deviceTimers) { setRunnerMinutes({ orange: deviceTimers.runnersOrange, red: deviceTimers.runnersRed }); return; }
    return subscribeRestaurantProfile(getDb(), restaurantId, (restaurant) => {
      const timers = restaurant?.stationTimers ?? DEFAULT_STATION_TIMERS;
      setRunnerMinutes({ orange: timers.runnersOrange, red: timers.runnersRed });
    });
  }, [restaurantId, deviceTimers]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowSeconds(Math.floor(Date.now() / 1000)), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const callable = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Station[] }>(getFirebaseFunctions(), "listKitchenStations");
    void callable({ restaurantId, branchId }).then((result) => {
      setStations(result.data.stations);
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : (he ? "רצים לא זמינים" : "Runners unavailable")));
  }, [restaurantId, branchId, he]);

  useEffect(() => {
    const stops = stations.map((station) => onSnapshot(query(
      collection(getDb(), "preparationTasks"),
      where("restaurantId", "==", restaurantId),
      where("branchId", "==", branchId),
      where("preparationStationId", "==", station.id),
    ), (snap) => {
      setTasksByStation((current) => ({
        ...current,
        [station.id]: snap.docs.map((entry) => {
          const data = entry.data();
          return {
            id: entry.id,
            status: String(data.status ?? ""),
            nameSnapshot: String(data.nameSnapshot ?? ""),
            quantity: Number(data.quantity ?? 0),
            tableLabel: String(data.tableLabel ?? ""),
            tableSessionId: String(data.tableSessionId ?? ""),
            preparationStationNameSnapshot: String(data.preparationStationNameSnapshot ?? station.name),
            course: String(data.course ?? ""),
            allergyFlag: data.allergyFlag === true,
            guestAllergens: Array.isArray(data.guestAllergens) ? data.guestAllergens.map((id) => String(id)) : [],
            guestDisplayName: typeof data.guestDisplayName === "string" ? data.guestDisplayName : null,
            createdAtSeconds: secondsOf(data.createdAt),
            servedAtSeconds: secondsOf(data.servedAt),
          };
        }),
      }));
    }, (cause) => setError(cause.message)));
    return () => stops.forEach((stop) => stop());
  }, [stations, restaurantId, branchId]);

  useEffect(() => {
    let cancelled = false;
    async function loadFloor() {
      try {
        const [floor, seating] = await Promise.all([
          httpsCallable<{ restaurantId: string; branchId: string }, { serviceRequests?: RunnerServiceRequest[]; doneServiceRequests?: DoneServiceRequest[]; cashRequests?: RunnerCashRequest[] }>(getFirebaseFunctions(), "getBranchFloor")({ restaurantId, branchId })
            .then((result) => result.data)
            .catch(() => null),
          getSeatingBoard(getFirebaseFunctions(), { restaurantId, branchId })
            .then((result) => result.tables)
            .catch(() => null),
        ]);
        if (cancelled) return;
        if (floor) {
          setRequests(floor.serviceRequests ?? []);
          setCashRequests(floor.cashRequests ?? []);
          setDoneServices(floor.doneServiceRequests ?? []);
        }
        if (seating) {
          setClearing(seating
            .filter((table) => table.seatingStatus === "NEEDS_CLEARING")
            .map((table) => ({ id: table.id, label: table.label, clearingOutstandingMinor: table.clearingOutstandingMinor })));
        }
        if (!floor && !seating) setError(he ? "רצים לא זמינים" : "Runners unavailable");
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : (he ? "רצים לא זמינים" : "Runners unavailable"));
      }
    }
    void loadFloor();
    const timer = window.setInterval(() => void loadFloor(), 8000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [restaurantId, branchId, he]);

  const tasks = useMemo(() => Object.values(tasksByStation).flat(), [tasksByStation]);
  const jobs = useMemo(() => buildRunnerJobs({
    tasks, requests, cash: cashRequests, clearing, nowSeconds,
    orangeMinutes: runnerMinutes.orange,
    redMinutes: runnerMinutes.red,
  }), [tasks, requests, cashRequests, clearing, nowSeconds, runnerMinutes]);
  const done = useMemo(() => recentRunnerPickups(tasks, nowSeconds), [tasks, nowSeconds]);
  useStationChime(jobs.flatMap((job) => [job.id, ...(job.tone === "red" ? [`red:${job.id}`] : [])]), onChime);
  const doneRequests = useMemo(() => recentDoneServices(doneServices, nowSeconds), [doneServices, nowSeconds]);

  async function complete(job: RunnerJob) {
    if (job.kind === "clearing" && job.outstandingMinor > 0) {
      setError(he
        ? "לשולחן נשארה יתרה. הפינוי נשאר במסך המארחת עד שהיתרה מאושרת."
        : "This table still has a balance. Clear it from the hostess screen after the balance is acknowledged.");
      return;
    }
    setBusyId(job.id);
    setError(null);
    try {
      switch (job.kind) {
        case "food":
        case "drinks":
          for (const item of job.items) {
            await httpsCallable(getFirebaseFunctions(), "advancePreparationTask")({ taskId: item.taskId, status: "SERVED" });
          }
          break;
        case "service":
          await httpsCallable(getFirebaseFunctions(), "completeTableServiceRequest")({ sessionId: job.sessionId, requestId: job.requestId });
          setRequests((current) => current.filter((request) => request.id !== job.requestId || request.sessionId !== job.sessionId));
          setDoneServices((current) => [...current.filter((request) => request.id !== job.requestId || request.sessionId !== job.sessionId), { id: job.requestId, sessionId: job.sessionId, tableLabel: job.tableLabel, kind: job.requestKind, completedAtMs: Date.now() }]);
          break;
        case "cash":
          await httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({
            sessionId: job.sessionId,
            idempotencyKey: `runner-cash-${job.intentId}`,
            method: "CASH",
            intentId: job.intentId,
            billAmountMinor: job.billAmountMinor,
            tipAmountMinor: 0,
          });
          setCashRequests((current) => current.filter((request) => request.intentId !== job.intentId));
          break;
        case "clearing":
          await clearTable(getFirebaseFunctions(), { tableId: job.tableId });
          setClearing((current) => current.filter((table) => table.id !== job.tableId));
          break;
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (he ? "העדכון נכשל" : "Update failed"));
    } finally {
      setBusyId(null);
    }
  }

  async function recallPickup(job: Extract<RunnerJob, { kind: "food" | "drinks" }>) {
    setBusyId(job.id);
    setError(null);
    try {
      for (const item of job.items) {
        await httpsCallable(getFirebaseFunctions(), "advancePreparationTask")({ taskId: item.taskId, status: "READY" });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (he ? "העדכון נכשל" : "Update failed"));
    } finally {
      setBusyId(null);
    }
  }

  async function recallService(request: DoneServiceRequest) {
    setBusyId(request.id);
    setError(null);
    try {
      await httpsCallable(getFirebaseFunctions(), "recallTableServiceRequest")({ sessionId: request.sessionId, requestId: request.id });
      setDoneServices((current) => current.filter((entry) => entry.id !== request.id || entry.sessionId !== request.sessionId));
      setRequests((current) => [...current, { id: request.id, sessionId: request.sessionId, tableLabel: request.tableLabel, kind: request.kind }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (he ? "העדכון נכשל" : "Update failed"));
    } finally {
      setBusyId(null);
    }
  }

  function jobLabel(job: RunnerJob): string {
    switch (job.kind) {
      case "food":
        return he ? "איסוף מטבח" : "Kitchen pickup";
      case "drinks":
        return he ? "איסוף בר" : "Drinks pickup";
      case "cash":
        return he ? "מזומן" : "Cash";
      case "clearing":
        return he ? "פינוי" : "Needs clearing";
      case "service": {
        const label = SERVICE_LABELS[job.requestKind];
        return label ? (he ? label.he : label.en) : job.requestKind;
      }
    }
  }

  const clock = new Date(nowSeconds * 1000).toLocaleTimeString(he ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit" });

  return (
    <section className="station-board" aria-label={he ? "רצים" : "Runners"}>
      <header className="station-head">
        <h2>{he ? "רצים" : "Runners"}</h2>
        <time dateTime={new Date(nowSeconds * 1000).toISOString()}>{clock}</time>
      </header>
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <div className="station-list">
        {jobs.length === 0 ? <div className="empty"><strong>{he ? "אין משימות" : "No jobs"}</strong></div> : jobs.map((job) => (
          <button
            key={job.id}
            type="button"
            className={`station-job is-${job.tone}`}
            disabled={busyId !== null}
            onClick={() => void complete(job)}
          >
            <span className="station-job-main">
              <strong>{job.tableLabel}</strong>
              <span>{jobLabel(job)}</span>
              {job.kind === "food" || job.kind === "drinks" ? job.items.map((item) => (
                <span key={item.taskId}>
                  {item.quantity} × {item.name}
                  {item.guestName ? ` · ${item.guestName}` : ""}
                </span>
              )) : null}
              {job.kind === "service" && job.note ? <span>{job.note}</span> : null}
              {job.kind === "cash" ? <span>{job.guestName ? `${job.guestName} · ` : ""}₪{(job.billAmountMinor / 100).toFixed(2)}</span> : null}
              {job.kind === "clearing" && job.outstandingMinor > 0 ? (
                <span>{he ? "יתרה" : "Balance"} ₪{(job.outstandingMinor / 100).toFixed(2)}</span>
              ) : null}
            </span>
            <span className="station-job-meta">
              {minutes(job.ageSeconds)}
              {job.tone === "normal" ? null : <em>{job.tone === "red" ? (he ? " אדום" : " RED") : (he ? " כתום" : " ORANGE")}</em>}
            </span>
            {(job.kind === "food" || job.kind === "drinks") && job.allergy ? (
              <span className="prep-allergy">
                <strong>{language === "he" ? "אלרגיה" : language === "ru" ? "АЛЛЕРГИЯ" : "ALLERGY"}</strong>
                {allergenList(language, [...new Set(job.items.flatMap((item) => item.guestAllergens))]) ? (
                  <span>{allergenList(language, [...new Set(job.items.flatMap((item) => item.guestAllergens))])}</span>
                ) : null}
              </span>
            ) : null}
          </button>
        ))}
      </div>
      <div className="station-done">
        <span>{he ? "בוצע" : "Done"}</span>
        {done.length === 0 && doneRequests.length === 0 ? <span>{he ? "אין" : "None"}</span> : null}
        {done.map((job) => (
          <button key={job.id} type="button" className="text-button" disabled={busyId !== null} onClick={() => void recallPickup(job)}>
            {job.tableLabel} · {job.kind === "drinks" ? (he ? "שתייה" : "Drinks") : (he ? "אוכל" : "Food")}
          </button>
        ))}
        {doneRequests.map((request) => {
          const label = SERVICE_LABELS[request.kind];
          return (
            <button key={`${request.sessionId}/${request.id}`} type="button" className="text-button" disabled={busyId !== null} onClick={() => void recallService(request)}>
              {request.tableLabel} · {label ? (he ? label.he : label.en) : request.kind}
            </button>
          );
        })}
      </div>
    </section>
  );
}
