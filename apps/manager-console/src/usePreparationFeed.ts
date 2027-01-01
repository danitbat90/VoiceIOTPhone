import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where, type DocumentData, type Query } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { DEFAULT_STATION_TIMERS, subscribeRestaurantProfile, type PreparationStationType, type StationTimers } from "@voice-iot-waiter/firebase-data";
import { getDb, getFirebaseFunctions } from "./firebase";
import { effectiveStationType, type StationTask } from "./stationTickets";
import { STATION_PREPARATION_STATUSES, SERVED_HISTORY_REFRESH_SECONDS, SERVED_HISTORY_SECONDS } from "./preparationTasks";

interface Station { id: string; name: string; stationType?: PreparationStationType | null }
interface Feed { scope: string; tasks: StationTask[]; stations: Station[]; state: "loading" | "live" | "stale" }

function seconds(value: unknown): number | undefined {
  if (value && typeof value === "object" && "seconds" in value && typeof value.seconds === "number") return value.seconds;
}

export function readTask(id: string, data: DocumentData, station: string): StationTask {
  const text = (key: string): string => typeof data[key] === "string" ? data[key] : "";
  const status = text("status");
  const updated = seconds(data.updatedAt);
  return {
    id, status, tableSessionId: text("tableSessionId"), tableLabel: text("tableLabel"),
    orderId: text("orderId"), orderComponentId: text("orderComponentId"),
    preparationStationId: text("preparationStationId"), parentNameSnapshot: text("parentNameSnapshot"),
    preparationVersion: Number(data.preparationVersion ?? 0),
    isDrink: typeof data.isDrink === "boolean" ? data.isDrink : undefined,
    readyBatchId: text("readyBatchId"), servedBatchId: text("servedBatchId"),
    lastCardAction: text("lastCardAction"), lastCardSource: text("lastCardSource"),
    course: text("course"), releaseAt: text("releaseAt"), serviceTiming: text("serviceTiming"),
    originalTiming: text("originalTiming"),
    serviceOrderId: text("serviceOrderId"), serviceCourse: text("serviceCourse"), serviceParticipantId: text("serviceParticipantId"),
    nameSnapshot: text("nameSnapshot"), quantity: Number(data.quantity ?? 0),
    notes: text("notes"), noteTranslations: data.noteTranslationSource === text("notes").trim()
      ? data.noteTranslations : undefined,
    allergyFlag: data.allergyFlag === true, hasAllergyDisclosure: data.hasAllergyDisclosure === true,
    guestAllergens: Array.isArray(data.guestAllergens) ? data.guestAllergens.map(String) : [],
    allergyText: text("allergyText"), guestDisplayName: text("guestDisplayName"),
    approvedByName: text("approvedByName"), approvalPending: data.approvalPending === true,
    approvalRejected: data.approvalRejected === true, priorStatus: text("priorStatus"),
    preparationStationNameSnapshot: text("preparationStationNameSnapshot") || station,
    movedFromTableId: text("movedFromTableId"),
    movedFromTableLabel: text("movedFromTableLabel"),
    remakeFlag: data.remakeFlag === true || data.isRemake === true || data.remake === true,
    remakeId: text("remakeId"),
    remakeReason: text("remakeReason"),
    createdAtSeconds: seconds(data.createdAt),
    eligibleAtSeconds: seconds(data.eligibleAt) ?? seconds(data.releasedAt)
      ?? (status === "PENDING" && (data.approvalGranted || text("serviceTiming").startsWith("WITH_")) ? updated : undefined),
    readyAtSeconds: seconds(data.readyAt) ?? (status === "READY" ? updated : undefined),
    servedAtSeconds: seconds(data.servedAt),
  };
}

export function usePreparationFeed(restaurantId: string, branchId: string, deviceTimers?: StationTimers, servedHistory = true) {
  const scope = JSON.stringify([restaurantId, branchId]);
  const [feed, setFeed] = useState<Feed>();
  const [timers, setTimers] = useState(DEFAULT_STATION_TIMERS);
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (deviceTimers) return;
    return subscribeRestaurantProfile(getDb(), restaurantId, (restaurant) => {
      setTimers(restaurant?.stationTimers ?? DEFAULT_STATION_TIMERS);
    });
  }, [restaurantId, deviceTimers]);
  useEffect(() => {
    const timer = window.setInterval(() => setNowSeconds(Math.floor(Date.now() / 1000)), 5000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    let stopped = false;
    const stops: Array<() => void> = [];
    const byListener = new Map<string, StationTask[]>();
    const cached = new Set<string>();
    const latest = new Map<string, StationTask>();
    const pending = new Map<string, number>();
    const expired = new Set<string>();
    stops.push(() => pending.forEach((timer) => window.clearTimeout(timer)));
    let failed = false;
    let stations: Station[] = [];
    const merged = () => {
      const tasks = new Map<string, StationTask>();
      for (const rows of byListener.values()) {
        for (const task of rows) {
          const seen = tasks.get(task.id);
          if (!seen || (task.preparationVersion ?? 0) > (seen.preparationVersion ?? 0)) tasks.set(task.id, task);
        }
      }
      if (!servedHistory) return [...tasks.values()];
      // Live and served queries deliver separate snapshots. Keep the last known
      // version during the handoff, but expire real removals such as cancellations.
      for (const [id, task] of tasks) {
        const previous = latest.get(id);
        if (!previous || (task.preparationVersion ?? 0) >= (previous.preparationVersion ?? 0)) {
          latest.set(id, task);
          expired.delete(id);
          window.clearTimeout(pending.get(id));
          pending.delete(id);
        }
      }
      for (const [id, task] of latest) {
        if (expired.has(id)) {
          if (!tasks.has(id)) {
            expired.delete(id);
            latest.delete(id);
          }
          continue;
        }
        if (tasks.get(id) === task || pending.has(id)) continue;
        pending.set(id, window.setTimeout(() => {
          pending.delete(id);
          // Retain the version watermark while a listener still holds an older row.
          if ([...byListener.values()].some((rows) => rows.some((row) => row.id === id))) expired.add(id);
          else latest.delete(id);
          if (!stopped) setFeed((current) => current?.scope === scope
            ? { ...current, tasks: current.tasks.filter((row) => row.id !== id) } : current);
        }, 1000));
      }
      return [...latest.values()].filter((task) => !expired.has(task.id));
    };
    const listeners = () => stations.length * (servedHistory ? 2 : 1);
    const fail = () => {
      if (stopped || failed) return;
      failed = true;
      setFeed({ scope, state: "stale", stations, tasks: merged() });
      const timer = window.setTimeout(() => setRetry((n) => n + 1), 10000);
      stops.push(() => window.clearTimeout(timer));
    };
    const list = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Station[] }>(
      getFirebaseFunctions(), "listKitchenStations", { timeout: 10000 });
    void list({ restaurantId, branchId }).then(({ data }) => {
      if (stopped) return;
      stations = [...new Map(data.stations.map((station) => [station.id, station])).values()];
      if (!stations.length) setFeed({ scope, state: "live", stations, tasks: [] });
      const rotations: Array<() => void> = [];
      for (const station of stations) {
        const stationType = effectiveStationType(station);
        const scoped = () => [
          where("restaurantId", "==", restaurantId),
          where("branchId", "==", branchId),
          where("preparationStationId", "==", station.id),
        ] as const;
        const watch = (key: string, ref: Query<DocumentData>, accept: (fromCache: boolean) => boolean = () => true) =>
          onSnapshot(ref, { includeMetadataChanges: true }, (snapshot) => {
            if (stopped || failed || !accept(snapshot.metadata.fromCache)) return;
            if (snapshot.metadata.fromCache) cached.add(key);
            else cached.delete(key);
            byListener.set(key, snapshot.docs
              .map((entry) => ({ ...readTask(entry.id, entry.data(), station.name), stationType }))
              .filter((task) => !task.preparationStationId || task.preparationStationId === station.id));
            const state = cached.size ? "stale" : byListener.size === listeners() ? "live" : "loading";
            setFeed({ scope, state, stations, tasks: merged() });
          }, fail);
        const tasksRef = collection(getDb(), "preparationTasks");
        // Unfinished work is never limited.
        stops.push(watch(`live:${station.id}`, query(tasksRef, ...scoped(),
          where("status", "in", STATION_PREPARATION_STATUSES))));
        if (!servedHistory) continue;
        const historyQuery = () => query(tasksRef, ...scoped(), where("status", "==", "SERVED"),
          where("servedAt", ">=", new Date(Date.now() - SERVED_HISTORY_SECONDS * 1000)));
        const key = `served:${station.id}`;
        let stopHistory = watch(key, historyQuery());
        let stopNext: (() => void) | null = null;
        rotations.push(() => {
          if (stopNext) return;
          // The replacement takes over once the server confirms it, so history never blinks out.
          let active = false;
          const next = watch(key, historyQuery(), (fromCache) => {
            if (active) return true;
            if (fromCache) return false;
            active = true;
            stopHistory();
            if (stopNext) {
              stopHistory = stopNext;
              stopNext = null;
            }
            return true;
          });
          if (active) stopHistory = next;
          else stopNext = next;
        });
        stops.push(() => { stopHistory(); stopNext?.(); });
      }
      if (rotations.length) {
        const timer = window.setInterval(() => {
          if (!stopped && !failed) rotations.forEach((rotate) => rotate());
        }, SERVED_HISTORY_REFRESH_SECONDS * 1000);
        stops.push(() => window.clearInterval(timer));
      }
    }).catch(fail);
    return () => { stopped = true; stops.forEach((stop) => stop()); };
  }, [restaurantId, branchId, scope, retry, servedHistory]);
  const current = feed?.scope === scope ? feed : undefined;
  return { timers: deviceTimers ?? timers, nowSeconds, tasks: current?.tasks ?? [], stations: current?.stations ?? [], state: current?.state ?? "loading" };
}

export function advanceCard(action: "READY" | "SERVED" | "UNDO_READY" | "UNDO_SERVED",
  sessionId: string, items: { taskId: string; version: number }[], batchId = "") {
  return httpsCallable(getFirebaseFunctions(), "advancePreparationTask")({
    action, sessionId, batchId, tasks: items.map(({ taskId, version }) => ({ taskId, version })),
  });
}
