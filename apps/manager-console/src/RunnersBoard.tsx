import { type StationTimers, clearTable, getSeatingBoard } from "@voice-iot-waiter/firebase-data";
import { httpsCallable } from "firebase/functions";
import { useStationChime } from "./useStationChime";
import { useEffect, useMemo, useRef, useState } from "react";
import { getFirebaseFunctions } from "./firebase";
import { StationAge, StationLine, StationMoveBadge, StationNote, StationRemakeBadge, stationClockLocale, stationDir, stationHeading, stationText } from "./StationLine";
import { advanceCard, usePreparationFeed } from "./usePreparationFeed";
import { buildRunnerJobs, nextRecalledPickups, recentDoneServices, recentRunnerPickups, type DoneServiceRequest, type PickupJob, type RunnerCashRequest, type RunnerClearingTable, type RunnerJob, type RunnerServiceRequest } from "./runnerJobs";

interface Props { restaurantId: string; branchId: string; he: boolean; locale?: string; deviceTimers?: StationTimers; onChime?: () => void; announceConnection?: boolean; focusedSession?: string }
interface DoneCash { sessionId: string; paymentId: string; tableLabel: string; billAmountMinor: number; completedAtMs: number }
interface Floor {
  serviceRequests?: RunnerServiceRequest[];
  doneServiceRequests?: DoneServiceRequest[];
  cashRequests?: RunnerCashRequest[];
  doneCashRequests?: DoneCash[];
}

export function RunnersBoard(props: Props) {
  return <RunnerQueue key={`${props.restaurantId}/${props.branchId}`} {...props} />;
}

function RunnerQueue({ restaurantId, branchId, he, locale, deviceTimers, onChime, announceConnection = true, focusedSession }: Props) {
  const language = locale ?? (he ? "he" : "en");
  const t = stationText(language);
  const title = t("Runners", "רצים", "طاقم الخدمة", "Раннеры");
  const failed = t("Update failed", "העדכון נכשל", "فشل التحديث", "Не удалось обновить");
  const undo = t("tap to undo", "הקשה לביטול", "اضغط للتراجع", "нажмите, чтобы вернуть");
  const services: Record<string, string> = {
    CUTLERY: t("Cutlery", "סכו״ם", "أدوات المائدة", "Приборы"),
    NAPKINS: t("Napkins", "מפיות", "مناديل", "Салфетки"),
    WATER: t("Water", "מים", "ماء", "Вода"),
    STAFF: t("Call staff", "איש צוות", "طلب موظف", "Позвать сотрудника"),
    TAKEAWAY: t("Takeaway box", "קופסה לדרך", "علبة سفري", "Контейнер с собой"),
    HIGH_CHAIR: t("High chair", "כיסא תינוק", "كرسي أطفال", "Детский стул"),
    BILL: t("Bill", "חשבון", "الحساب", "Счёт"),
    MISSING_ITEM: t("Missing item", "פריט חסר", "صنف ناقص", "Не хватает блюда"),
    RETURN_DISH: t("Return the dish", "להחזיר את המנה", "إرجاع الطبق", "Возврат блюда"),
    COLD: t("Cold dish", "מנה קרה", "طبق بارد", "Холодное блюдо"),
    WRONG: t("Wrong dish", "מנה שגויה", "طبق خاطئ", "Неверное блюдо"),
    OTHER: t("Other", "אחר", "أخرى", "Другое"),
  };
  const { tasks, timers, nowSeconds, state } = usePreparationFeed(restaurantId, branchId, deviceTimers);
  const [floorState, setFloorState] = useState<"loading" | "live" | "stale">("loading");
  const revision = useRef(0);
  const [requests, setRequests] = useState<RunnerServiceRequest[]>([]);
  const [cashRequests, setCashRequests] = useState<RunnerCashRequest[]>([]);
  const [doneServices, setDoneServices] = useState<DoneServiceRequest[]>([]);
  const [doneCash, setDoneCash] = useState<DoneCash[]>([]);
  const [reload, setReload] = useState(0);
  const [cleared, setCleared] = useState<Array<{ tableId: string; clearingSessionId: string; undoId: string; label: string }>>([]);
  const [clearing, setClearing] = useState<RunnerClearingTable[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const live = state === "live" && floorState === "live";
  const stale = state === "stale" || floorState === "stale";
  const previousReady = useRef<PickupJob[]>([]);
  const reversedCash = useRef(new Set<string>());
  const [recalled, setRecalled] = useState<PickupJob[]>([]);

  useEffect(() => {
    let cancelled = false;
    let loading = false;
    async function loadFloor() {
      if (loading) return;
      const version = revision.current;
      loading = true;
      try {
        const [floor, seating] = await Promise.all([
          httpsCallable<{ restaurantId: string; branchId: string }, Floor>(getFirebaseFunctions(), "getBranchFloor", { timeout: 10000 })({ restaurantId, branchId })
            .then((result) => result.data)
            .catch(() => null),
          getSeatingBoard(getFirebaseFunctions(), { restaurantId, branchId })
            .catch(() => null),
        ]);
        if (cancelled || version !== revision.current) return;
        setFloorState(floor && seating ? "live" : "stale");
        if (floor) {
          setRequests(floor.serviceRequests ?? []);
          setCashRequests(floor.cashRequests ?? []);
          setDoneCash(floor.doneCashRequests ?? []);
          setDoneServices(floor.doneServiceRequests ?? []);
        }
        if (seating) {
          if (seating.cleared) setCleared(seating.cleared);
          setClearing(seating.tables
            .filter((table) => table.seatingStatus === "NEEDS_CLEARING")
            .map((table) => {
              const clearingSessionId = "clearingSessionId" in table && typeof table.clearingSessionId === "string"
                ? table.clearingSessionId.trim() : "";
              return {
                id: table.id, label: table.label, clearingSessionId, clearingOutstandingMinor: table.clearingOutstandingMinor,
                clearingSinceMs: "clearingSinceMs" in table && typeof table.clearingSinceMs === "number" ? table.clearingSinceMs
                  : undefined,
              };
            }));
        }
      } catch {
        if (!cancelled) setFloorState("stale");
      } finally {
        loading = false;
      }
    }
    void loadFloor();
    const timer = window.setInterval(() => void loadFloor(), 8000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [restaurantId, branchId, reload]);

  const jobs = useMemo(() => buildRunnerJobs({
    tasks, requests, cash: cashRequests, clearing, nowSeconds,
    orangeMinutes: timers.runnersOrange,
    redMinutes: timers.runnersRed,
  }), [tasks, requests, cashRequests, clearing, nowSeconds, timers]);
  const readyPickups = useMemo(() => jobs.filter((job): job is PickupJob => job.kind === "food" || job.kind === "drinks"), [jobs]);
  const done = recentRunnerPickups(tasks, nowSeconds);
  useEffect(() => {
    setRecalled((previous) => {
      const next = nextRecalledPickups({
        previousReady: previousReady.current,
        currentReady: readyPickups,
        previousRecalled: previous,
        tasks,
        nowSeconds,
        orangeMinutes: timers.runnersOrange,
        redMinutes: timers.runnersRed,
      });
      return next.length === previous.length && next.every((job, index) => job.id === previous[index]?.id) ? previous : next;
    });
    previousReady.current = readyPickups;
  }, [readyPickups, tasks, nowSeconds, timers.runnersOrange, timers.runnersRed]);
  useStationChime(jobs.flatMap((job) => [job.id, ...(job.tone === "red" ? [`red:${job.id}`] : [])]), live ? onChime : undefined);
  const doneRequests = useMemo(() => recentDoneServices(doneServices, nowSeconds), [doneServices, nowSeconds]);
  const visibleDoneCash = doneCash.filter((payment) => !reversedCash.current.has(payment.paymentId));

  function refreshFloor() {
    revision.current++;
    setFloorState("loading");
    setReload((version) => version + 1);
  }

  async function recallCash({ paymentId, sessionId }: DoneCash) {
    if (!live || busyId || reversedCash.current.has(paymentId)) return;
    setBusyId(paymentId);
    setError(null);
    try {
      await httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({ action: "UNDO_CASH", paymentId, sessionId });
      reversedCash.current.add(paymentId);
      setDoneCash((current) => current.filter((payment) => payment.paymentId !== paymentId));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failed);
    } finally {
      // A correction may reopen a settled visit and replaces the original intent.
      refreshFloor();
      setBusyId(null);
    }
  }

  async function complete(job: RunnerJob) {
    if (!live || busyId) return;
    if (job.kind === "clearing" && job.outstandingMinor > 0) {
      setError(t("Unpaid balance. Contact the manager.", "נותרה יתרה. יש לפנות למנהל.", "رصيد مستحق. تواصل مع المدير.", "Есть долг. Обратитесь к менеджеру."));
      return;
    }
    setBusyId(job.id);
    setError(null);
    try {
      switch (job.kind) {
        case "food":
        case "drinks":
          await advanceCard("SERVED", job.sessionId, job.items, job.batchId);
          break;
        case "service":
          await httpsCallable(getFirebaseFunctions(), "completeTableServiceRequest")({ sessionId: job.sessionId, requestId: job.requestId, requestVersion: job.requestVersion });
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
        case "clearing": {
          if (!job.clearingSessionId || job.outstandingMinor !== 0) throw new Error(failed);
          const input = { tableId: job.tableId, clearingSessionId: job.clearingSessionId };
          const result = await clearTable(getFirebaseFunctions(), input);
          const undoId = result?.undoId;
          if (undoId) setCleared((rows) => [{ ...input, undoId, label: job.tableLabel }, ...rows.filter((r) => r.tableId !== job.tableId)]);
          setClearing((current) => current.filter((table) => table.id !== job.tableId));
          break;
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failed);
    } finally {
      refreshFloor();
      setBusyId(null);
    }
  }

  async function recallPickup(job: Extract<RunnerJob, { kind: "food" | "drinks" }>) {
    if (!live || busyId) return;
    setBusyId(job.id);
    setError(null);
    try {
      await advanceCard("UNDO_SERVED", job.sessionId, job.items, job.batchId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failed);
    } finally {
      // A closing pickup can change the seating state in the same transaction.
      refreshFloor();
      setBusyId(null);
    }
  }

  async function recallService(request: DoneServiceRequest) {
    if (!live || busyId) return;
    setBusyId(request.id);
    setError(null);
    try {
      await httpsCallable(getFirebaseFunctions(), "recallTableServiceRequest")({ sessionId: request.sessionId, requestId: request.id, requestVersion: request.requestVersion ?? 0 });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failed);
    } finally {
      refreshFloor();
      setBusyId(null);
    }
  }

  function jobLabel(job: RunnerJob): string {
    switch (job.kind) {
      case "food":
        return t("Kitchen pickup", "איסוף מטבח", "استلام من المطبخ", "Забрать с кухни");
      case "drinks":
        return t("Drinks pickup", "איסוף בר", "استلام المشروبات", "Забрать напитки");
      case "cash":
        return t("Cash", "מזומן", "نقدًا", "Наличные");
      case "clearing":
        return t("Needs clearing", "פינוי", "تحتاج للتنظيف", "Убрать стол");
      case "service": {
        return services[job.requestKind] ?? job.requestKind;
      }
    }
  }

  const clock = new Date(nowSeconds * 1000).toLocaleTimeString(stationClockLocale(language), { hour: "2-digit", minute: "2-digit" });

  return (
    <section className="station-board" dir={stationDir(language)} lang={language} aria-label={title}>
      <header className="station-head">
        <h2>{title}</h2>
        <time dateTime={new Date(nowSeconds * 1000).toISOString()}>{clock}</time>
        {live ? <span className="station-live"><i />{t("online", "מחובר", "متصل", "в сети")}</span>
          : stale ? <span role={announceConnection ? "alert" : "status"}>{t("Offline · retrying", "מנותק · מנסה שוב", "غير متصل · إعادة المحاولة", "Нет связи · повтор")}</span>
            : <span role="status">{t("Loading", "טוען", "جارٍ التحميل", "Загрузка")}</span>}
      </header>
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <div className="station-list">
        {live && jobs.length === 0 ? <div className="empty" role="status"><strong>{t("No jobs", "אין משימות", "لا مهام", "Нет задач")}</strong></div> : [...jobs].sort((a,b) => Number(("sessionId" in b ? b.sessionId : b.clearingSessionId) === focusedSession) - Number(("sessionId" in a ? a.sessionId : a.clearingSessionId) === focusedSession)).map((job) => (
          <button
            key={job.id}
            type="button"
            className={`station-job is-${job.tone}${"allergy" in job && job.allergy ? " is-allergy" : ""}${"remake" in job && job.remake ? " is-remake" : ""}`}
            aria-busy={busyId === job.id}
            disabled={!live || busyId !== null || (job.kind === "clearing" && (!job.clearingSessionId || job.outstandingMinor > 0))}
            onClick={() => void complete(job)}
          >
            <span className="station-job-main">
              <strong>{job.tableLabel}</strong>
              {"movedFromTableLabel" in job ? <StationMoveBadge locale={language} movedFromTableLabel={job.movedFromTableLabel} movedFromTableId={job.movedFromTableId} /> : null}
              {"remake" in job ? <StationRemakeBadge locale={language} remake={job.remake} remakeReason={job.remakeReason} /> : null}
              <span>{jobLabel(job)}{"heading" in job ? ` · ${stationHeading(language, job.heading)}` : ""}</span>
              <span className="station-sr">{job.kind === "cash" ? t("Record payment", "רישום תשלום", "تسجيل الدفع", "Записать оплату") : t("Mark done", "סימון כבוצע", "تأكيد الإنجاز", "Завершить")}</span>
              {job.kind === "service" ? <>
                {job.guestName ? <bdi>{job.guestName}</bdi> : null}
                <StationNote notes={job.note} translations={job.noteTranslations} locale={language} />
              </> : null}
              {job.kind === "cash" ? <span>
                {job.coveredGuestNames.length ? <>
                  {t("For", "עבור", "لـ", "За")} <bdi>{job.coveredGuestNames.join(", ")}</bdi>
                  {job.guestName ? <> ({t("by", "משלם", "دافع", "плательщик")} <bdi>{job.guestName}</bdi>) </> : " "}
                </> : job.guestName ? <><bdi>{job.guestName}</bdi>{" · "}</> : null}
                <bdi>₪{(job.billAmountMinor / 100).toFixed(2)}</bdi>
              </span> : null}
              {job.kind === "clearing" && job.outstandingMinor > 0 ? (
                <span>{t("Balance", "יתרה", "الرصيد", "Остаток")} ₪{(job.outstandingMinor / 100).toFixed(2)}</span>
              ) : null}
              {job.kind === "clearing" && !job.clearingSessionId ? <span>{t("Visit unavailable · contact manager", "הביקור לא זמין · פנו למנהל", "الزيارة غير متاحة · تواصل مع المدير", "Визит недоступен · обратитесь к менеджеру")}</span> : null}
            </span>
            <StationAge locale={language} ageSeconds={job.ageSeconds} tone={job.tone} />
            {"items" in job ? job.items.map((item) => <StationLine key={item.taskId} item={item} locale={language} cardBadge />) : null}
          </button>
        ))}
        {recalled.map((job) => (
          <button
            key={job.id}
            type="button"
            className={`station-job is-${job.tone}${job.allergy ? " is-allergy" : ""}${job.remake ? " is-remake" : ""}`}
            disabled
          >
            <span className="station-job-main">
              <strong>{job.tableLabel}</strong>
              {job.movedFromTableLabel ? <StationMoveBadge locale={language} movedFromTableLabel={job.movedFromTableLabel} movedFromTableId={job.movedFromTableId} /> : null}
              {job.remake ? <StationRemakeBadge locale={language} remake remakeReason={job.remakeReason} /> : null}
              <span>{t("Recalled", "הוחזר", "أُعيد", "Отозвано")} · {job.kind === "drinks"
                ? t("Drinks pickup", "איסוף בר", "استلام المشروبات", "Забрать напитки")
                : t("Kitchen pickup", "איסוף מטבח", "استلام من المطبخ", "Забрать с кухни")} · {stationHeading(language, job.heading)}</span>
            </span>
            <StationAge locale={language} ageSeconds={job.ageSeconds} tone={job.tone} />
            {job.items.map((item) => <StationLine key={item.taskId} item={item} locale={language} cardBadge />)}
          </button>
        ))}
      </div>
      <div className="station-done">
        <span>{t("Done", "בוצע", "تم", "Готово")}</span>
        {cleared.map(({ label, ...input }) => (
          <button type="button" className="text-button" key={input.undoId} disabled={!live || busyId !== null}
            onClick={async () => {
              setBusyId(input.undoId);
              setError(null);
              try {
                await clearTable(getFirebaseFunctions(), input);
                setCleared((rows) => rows.filter((r) => r.undoId !== input.undoId));
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : failed);
              } finally {
                refreshFloor();
                setBusyId(null);
              }
            }}>{label} · {t("Clearing", "פינוי", "تنظيف", "Уборка")} · {undo}</button>
        ))}
        {live && cleared.length === 0 && done.length === 0 && doneRequests.length === 0 && visibleDoneCash.length === 0 ? <span>{t("None", "אין", "لا شيء", "Нет")}</span> : null}
        {visibleDoneCash.map((payment) => (
          <button key={payment.paymentId} type="button" className="text-button" disabled={!live || busyId !== null} onClick={() => void recallCash(payment)}>
            {payment.tableLabel} · {t("Cash", "מזומן", "نقدًا", "Наличные")} <bdi>₪{(payment.billAmountMinor / 100).toFixed(2)}</bdi>
            {payment.completedAtMs ? ` · ${new Date(payment.completedAtMs).toLocaleTimeString(stationClockLocale(language))}` : null} · {undo}
          </button>
        ))}
        {done.map((job) => (
          <button key={job.id} type="button" className="text-button" disabled={!live || busyId !== null} onClick={() => void recallPickup(job)}>
            {job.tableLabel} · {stationHeading(language, job.heading)} · <bdi>{job.items.map((item) => [item.guestName, item.name].filter(Boolean).join(" · ")).join(", ")}</bdi>
            {job.movedFromTableLabel ? <> · <StationMoveBadge locale={language} movedFromTableLabel={job.movedFromTableLabel} /></> : null}
            {job.remake ? <> · <StationRemakeBadge locale={language} remake remakeReason={job.remakeReason} /></> : null}
            {" · "}{undo}
          </button>
        ))}
        {doneRequests.map((request) => {
          const label = services[request.kind];
          return (
            <button key={`${request.sessionId}/${request.id}`} type="button" className="text-button" disabled={!live || busyId !== null} onClick={() => void recallService(request)}>
              {request.tableLabel} · {label ?? request.kind} · {undo}
            </button>
          );
        })}
      </div>
    </section>
  );
}
