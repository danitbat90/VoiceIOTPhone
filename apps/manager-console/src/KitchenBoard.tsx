import { subscribeRestaurantProfile, DEFAULT_STATION_TIMERS, type StationTimers } from "@voice-iot-waiter/firebase-data";
import { collection, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useStationChime } from "./useStationChime";
import { useEffect, useMemo, useState } from "react";
import { allergenList, unverifiedAllergy } from "./allergenNames";
import { getDb, getFirebaseFunctions } from "./firebase";
import { buildStationTickets, readyTables, type StationMode, type StationTask, type StationTicket } from "./stationTickets";

interface Station { id: string; name: string; status: "ACTIVE" | "PAUSED" }

const COPY = {
  en: {
    kitchen: "Kitchen",
    bar: "Bar",
    ready: "Ready",
    undo: "tap to undo",
    empty: "No dishes",
    unavailable: "Station unavailable",
    failed: "Update failed",
    live: "online",
    starter: "Starters",
    main: "Mains",
    dessert: "Desserts",
    NOW: "NOW",
    WITH_STARTERS: "WITH STARTERS",
    WITH_MAINS: "WITH MAINS",
    allergy: "ALLERGY",
    guest: "Guest",
    approved: "Approved by",
    note: "note",
  },
  he: {
    kitchen: "מטבח",
    bar: "בר",
    ready: "מוכן",
    undo: "הקשה לביטול",
    empty: "אין מנות",
    unavailable: "התחנה לא זמינה",
    failed: "העדכון נכשל",
    live: "מחובר",
    starter: "מנות ראשונות",
    main: "עיקריות",
    dessert: "קינוחים",
    NOW: "עכשיו",
    WITH_STARTERS: "עם הראשונות",
    WITH_MAINS: "עם העיקריות",
    allergy: "אלרגיה",
    guest: "אורח",
    approved: "אישר",
    note: "הערה",
  },
  ru: {
    kitchen: "Кухня",
    bar: "Бар",
    ready: "Готово",
    undo: "нажмите, чтобы вернуть",
    empty: "Нет блюд",
    unavailable: "Станция недоступна",
    failed: "Не удалось обновить",
    live: "в сети",
    starter: "Закуски",
    main: "Горячее",
    dessert: "Десерты",
    NOW: "СЕЙЧАС",
    WITH_STARTERS: "С ЗАКУСКАМИ",
    WITH_MAINS: "С ГОРЯЧИМ",
    allergy: "АЛЛЕРГИЯ",
    guest: "Гость",
    approved: "Подтвердил",
    note: "заметка",
  },
} as const;

function copyFor(locale: string) {
  if (locale === "he") return COPY.he;
  if (locale === "ru") return COPY.ru;
  return COPY.en;
}

function secondsOf(value: unknown): number | undefined {
  const stamp = value as Timestamp | undefined;
  return typeof stamp?.seconds === "number" ? stamp.seconds : undefined;
}

function minutes(ageSeconds: number): string {
  return `${Math.max(0, Math.floor(ageSeconds / 60))}m`;
}

export function KitchenBoard({
  restaurantId,
  branchId,
  locale,
  canCook,
  mode,
  onModeChange,
  deviceTimers,
  onChime,
}: {
  restaurantId: string;
  branchId: string;
  locale: string;
  canCook: boolean;
  deviceTimers?: StationTimers;
  onChime?: () => void;
  mode: StationMode;
  onModeChange?: (mode: StationMode) => void;
}) {
  const copy = copyFor(locale);
  const [stations, setStations] = useState<Station[]>([]);
  const [tasksByStation, setTasksByStation] = useState<Record<string, StationTask[]>>({});
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [timers, setTimers] = useState<StationTimers>(DEFAULT_STATION_TIMERS);

  useEffect(() => {
    if (deviceTimers) { setTimers(deviceTimers); return; }
    return subscribeRestaurantProfile(getDb(), restaurantId, (restaurant) => {
      setTimers(restaurant?.stationTimers ?? DEFAULT_STATION_TIMERS);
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
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : copy.unavailable));
  }, [restaurantId, branchId, copy.unavailable]);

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
            tableSessionId: String(data.tableSessionId ?? ""),
            tableLabel: String(data.tableLabel ?? ""),
            course: String(data.course ?? ""),
            releaseAt: String(data.releaseAt ?? ""),
            serviceTiming: String(data.serviceTiming ?? ""),
            nameSnapshot: String(data.nameSnapshot ?? ""),
            quantity: Number(data.quantity ?? 0),
            notes: String(data.notes ?? ""),
            allergyFlag: data.allergyFlag === true,
            guestAllergens: Array.isArray(data.guestAllergens) ? data.guestAllergens.map((id) => String(id)) : [],
            allergyText: typeof data.allergyText === "string" ? data.allergyText : undefined,
            guestDisplayName: typeof data.guestDisplayName === "string" ? data.guestDisplayName : null,
            approvedByName: typeof data.approvedByName === "string" ? data.approvedByName : null,
            preparationStationNameSnapshot: String(data.preparationStationNameSnapshot ?? station.name),
            createdAtSeconds: secondsOf(data.createdAt),
            priorStatus: data.priorStatus === "IN_PROGRESS" ? "IN_PROGRESS" : data.priorStatus === "PENDING" ? "PENDING" : undefined,
          };
        }),
      }));
    }, (cause) => setError(cause.message)));
    return () => stops.forEach((stop) => stop());
  }, [stations, restaurantId, branchId]);

  const tasks = useMemo(() => Object.values(tasksByStation).flat(), [tasksByStation]);
  const tickets = useMemo(() => buildStationTickets(tasks, mode, nowSeconds, timers, Boolean(deviceTimers)), [tasks, mode, nowSeconds, timers, deviceTimers]);
  useStationChime(tickets.flatMap((ticket) => [
    ...ticket.items.map((item) => item.taskId),
    ...(ticket.tone === "red" ? [`red:${ticket.id}`] : []),
  ]), onChime);
  const done = useMemo(() => readyTables(tasks, mode, Boolean(deviceTimers)), [tasks, mode, deviceTimers]);
  const clock = new Date(nowSeconds * 1000).toLocaleTimeString(locale === "he" ? "he-IL" : locale === "ru" ? "ru-RU" : "en-GB", { hour: "2-digit", minute: "2-digit" });

  async function markReady(ticket: StationTicket) {
    if (!canCook) return;
    setBusyId(ticket.id);
    setError(null);
    try {
      for (const item of ticket.items) {
        await httpsCallable(getFirebaseFunctions(), "advancePreparationTask")({ taskId: item.taskId, status: "READY" });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.failed);
    } finally {
      setBusyId(null);
    }
  }

  async function undoTable(table: { id: string; tasks: Array<{ taskId: string; priorStatus: "PENDING" | "IN_PROGRESS" }> }) {
    if (!canCook) return;
    setBusyId(table.id);
    setError(null);
    try {
      for (const item of table.tasks) {
        await httpsCallable(getFirebaseFunctions(), "advancePreparationTask")({ taskId: item.taskId, status: item.priorStatus });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.failed);
    } finally {
      setBusyId(null);
    }
  }

  function heading(value: string): string {
    if (value === "starter" || value === "main" || value === "dessert" || value === "NOW" || value === "WITH_STARTERS" || value === "WITH_MAINS") {
      return copy[value];
    }
    return value;
  }

  return (
    <section className="station-board" aria-label={mode === "bar" ? copy.bar : copy.kitchen}>
      <header className="station-head">
        <h2>{mode === "bar" ? copy.bar : copy.kitchen}</h2>
        <time dateTime={new Date(nowSeconds * 1000).toISOString()}>{clock}</time>
        <span className="station-live"><i />{copy.live}</span>
      </header>
      {onModeChange ? (
        <div className="station-switch" role="group" aria-label={copy.kitchen}>
          <button type="button" className={mode === "kitchen" ? "secondary-action is-active" : "secondary-action"} onClick={() => onModeChange("kitchen")}>{copy.kitchen}</button>
          <button type="button" className={mode === "bar" ? "secondary-action is-active" : "secondary-action"} onClick={() => onModeChange("bar")}>{copy.bar}</button>
        </div>
      ) : null}
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <div className="station-ticket-grid">
        {tickets.length === 0 ? <div className="empty"><strong>{copy.empty}</strong></div> : tickets.map((ticket) => {
          const body = (
            <>
              <span className="station-job-main">
                <strong>T{ticket.tableLabel} {heading(ticket.heading)}</strong>
                {ticket.items.map((item) => (
                  <span key={item.taskId}>
                    {item.quantity}× {item.name}
                    {item.allergyText ? <strong> {unverifiedAllergy(locale, item.allergyText)}</strong> : null}
                    {item.notes ? ` · ${copy.note}: ${item.notes}` : ""}
                  </span>
                ))}
              </span>
              <span className="station-job-meta">{minutes(ticket.ageSeconds)}</span>
              {ticket.allergy ? (
                <span className="prep-allergy">
                  <strong>{copy.allergy}</strong>
                  {allergenList(locale, ticket.allergyAllergens) ? <span>{allergenList(locale, ticket.allergyAllergens)}</span> : null}
                  {ticket.guestName ? <span>{copy.guest}: {ticket.guestName}</span> : null}
                  {ticket.approvedByName ? <span>{copy.approved}: {ticket.approvedByName}</span> : null}
                </span>
              ) : null}
            </>
          );
          const className = `station-job is-${ticket.tone}${ticket.allergy ? " is-allergy" : ""}`;
          return canCook ? (
            <button key={ticket.id} type="button" className={className} disabled={busyId !== null} onClick={() => void markReady(ticket)}>
              {body}
            </button>
          ) : (
            <article key={ticket.id} className={className}>{body}</article>
          );
        })}
      </div>
      <div className="station-done">
        <span>{copy.ready}</span>
        {done.length === 0 ? <span>{copy.empty}</span> : done.map((table) => (
          <button key={table.id} type="button" className="text-button" disabled={!canCook || busyId !== null} onClick={() => void undoTable(table)}>
            T{table.tableLabel}
            <span> · {copy.undo}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
