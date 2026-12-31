import { RemakeChargeOptions, type RemakeCharge } from "./RemakeChargeOptions";
import { collection, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useState } from "react";
import { allergenList, unverifiedAllergy } from "./allergenNames";
import {
  pendingApprovals,
  pendingComplaints,
  pendingRemakePricing,
  staffCanCorrectSentItems,
  staffCanDecideApproval,
  type ApprovalKind,
  type ApprovalTask,
  type ComplaintIssue,
  type PendingApproval,
  type RemakeIssue,
  type RemakePricing,
} from "./approvalQueue";
import { getDb, getFirebaseFunctions } from "./firebase";
import { LIVE_PREPARATION_STATUSES, UNDECIDED_REMAKE_STATUSES } from "./preparationTasks";

interface Station { id: string; name: string }

type RemakeRow = RemakeIssue & { status?: string; primaryComponent?: boolean };

const KIND_LABEL: Record<ApprovalKind, { he: string; en: string; ru: string; ar: string }> = {
  allergy: { he: "אלרגיה", en: "Allergy", ru: "Аллергия", ar: "حساسية" },
  alcohol: { he: "אלכוהול ראשון", en: "First alcohol", ru: "Первый алкоголь", ar: "كحول أول" },
  quantity: { he: "כמות מעל 3", en: "Quantity over 3", ru: "Количество больше 3", ar: "الكمية أكثر من 3" },
  other: { he: "אישור מנהל", en: "Manager approval", ru: "Подтверждение менеджера", ar: "موافقة المدير" },
};

const COMPLAINT_KIND: Record<string, { he: string; en: string; ru: string; ar: string }> = {
  MISSING_ITEM: { he: "פריט חסר", en: "Missing item", ru: "Не хватает блюда", ar: "صنف ناقص" },
  RETURN_DISH: { he: "להחזיר את המנה", en: "Return the dish", ru: "Возврат блюда", ar: "إرجاع الطبق" },
  COLD: { he: "קר", en: "Cold", ru: "Холодное", ar: "بارد" },
  WRONG: { he: "לא נכון", en: "Wrong dish", ru: "Не то блюдо", ar: "طبق خاطئ" },
  OTHER: { he: "אחר", en: "Other", ru: "Другое", ar: "أخرى" },
};

function secondsOf(value: unknown): number | undefined {
  const stamp = value as Timestamp | undefined;
  return typeof stamp?.seconds === "number" ? stamp.seconds : undefined;
}

function labelOf(row: { he: string; en: string; ru: string; ar?: string }, language: string): string {
  if (language === "he") return row.he;
  if (language === "ru") return row.ru;
  if (language === "ar") return row.ar ?? row.en;
  return row.en;
}

function approvalsCopy(language: string, hebrew: string, english: string, russian: string, arabic: string): string {
  if (language === "he") return hebrew;
  if (language === "ru") return russian;
  if (language === "ar") return arabic;
  return english;
}

function remakeFromTask(id: string, data: Record<string, unknown>): RemakeRow {
  return {
    remakeId: String(data.remakeId ?? id),
    sessionId: String(data.tableSessionId ?? ""),
    tableLabel: String(data.tableLabel ?? ""),
    name: String(data.nameSnapshot ?? ""),
    guestName: typeof data.guestDisplayName === "string" ? data.guestDisplayName : null,
    reason: typeof data.remakeReason === "string" ? data.remakeReason : null,
    charge: data.remakeCharge ? String(data.remakeCharge) : null,
    status: String(data.status ?? ""),
    primaryComponent: data.primaryComponent === true,
  };
}

export function ApprovalsBoard({
  restaurantId,
  branchId,
  he,
  locale,
  role = "SHIFT_MANAGER",
  onCount,
  focusedSession,
  reminderIds = [],
  closedComplaints = [],
}: {
  restaurantId: string;
  branchId: string;
  he: boolean;
  locale?: string;
  role?: string;
  onCount?: (count: number) => void;
  focusedSession?: string;
  reminderIds?: string[];
  closedComplaints?: ComplaintIssue[];
}) {
  const language = locale ?? (he ? "he" : "en");
  const [allergyNotes, setAllergyNotes] = useState<Record<string, string>>({});
  const [stations, setStations] = useState<Station[]>([]);
  const [tasksByStation, setTasksByStation] = useState<Record<string, ApprovalTask[]>>({});
  const [remakeRows, setRemakeRows] = useState<RemakeRow[]>([]);
  const [complaintRows, setComplaintRows] = useState<Array<ComplaintIssue & { status?: string; complaint?: boolean }>>([]);
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pollFloor, setPollFloor] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowSeconds(Math.floor(Date.now() / 1000)), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const callable = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Station[] }>(getFirebaseFunctions(), "listKitchenStations");
    void callable({ restaurantId, branchId }).then((result) => {
      setStations(result.data.stations);
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : approvalsCopy(language, "אישורים לא זמינים", "Approvals unavailable", "Подтверждения недоступны", "الموافقات غير متاحة")));
  }, [restaurantId, branchId, language]);

  useEffect(() => {
    const stops = stations.map((station) => onSnapshot(query(
      collection(getDb(), "preparationTasks"),
      where("restaurantId", "==", restaurantId),
      where("branchId", "==", branchId),
      where("preparationStationId", "==", station.id),
      where("approvalPending", "==", true),
      where("primaryComponent", "==", true),
      where("status", "in", LIVE_PREPARATION_STATUSES),
    ), (snap) => {
      setTasksByStation((current) => ({
        ...current,
        [station.id]: snap.docs.map((entry) => {
          const data = entry.data();
          return {
            id: entry.id,
            primaryComponent: data.primaryComponent === true,
            approvalPending: data.approvalPending === true,
            status: String(data.status ?? ""),
            allergyFlag: data.allergyFlag === true,
            guestAllergens: Array.isArray(data.guestAllergens) ? data.guestAllergens.map((id) => String(id)) : [],
            hasAllergyDisclosure: data.hasAllergyDisclosure === true,
            alcoholApproval: data.alcoholApproval === true,
            quantityApproval: data.quantityApproval === true,
            nameSnapshot: String(data.nameSnapshot ?? ""),
            quantity: Number(data.quantity ?? 0),
            tableLabel: String(data.tableLabel ?? ""),
            tableSessionId: String(data.tableSessionId ?? ""),
            guestDisplayName: typeof data.guestDisplayName === "string" ? data.guestDisplayName : null,
            createdAtSeconds: secondsOf(data.createdAt),
          };
        }),
      }));
    }, (cause) => setError(cause.message)));
    return () => stops.forEach((stop) => stop());
  }, [stations, restaurantId, branchId]);

  useEffect(() => {
    setAllergyNotes({});
    if (!["SHIFT_MANAGER", "RESTAURANT_OWNER", "PLATFORM_ADMIN"].includes(role)) return;
    return onSnapshot(query(collection(getDb(), "allergyDisclosures"),
      where("restaurantId", "==", restaurantId), where("branchId", "==", branchId)), (snapshot) => {
      setAllergyNotes(Object.fromEntries(snapshot.docs.map((doc) => [doc.id, String(doc.data().allergyText ?? "")])));
    }, (cause) => setError(cause.message));
  }, [restaurantId, branchId, role]);

  useEffect(() => {
    if (pollFloor) return;
    return onSnapshot(query(
      collection(getDb(), "preparationTasks"),
      where("restaurantId", "==", restaurantId),
      where("branchId", "==", branchId),
      where("remake", "==", true),
      where("primaryComponent", "==", true),
      where("remakeCharge", "==", null),
      where("status", "in", UNDECIDED_REMAKE_STATUSES),
    ), (snap) => {
      setRemakeRows(snap.docs
        .filter((entry) => entry.data().remake === true)
        .map((entry) => remakeFromTask(entry.id, entry.data())));
    }, () => setPollFloor(true));
  }, [restaurantId, branchId, pollFloor]);

  useEffect(() => {
    if (pollFloor) return;
    const requestStops = new Map<string, () => void>();
    const complaintsBySession = new Map<string, ComplaintIssue[]>();
    const publish = () => setComplaintRows([...complaintsBySession.values()].flat());
    const stopSessions = onSnapshot(query(
      collection(getDb(), "tableSessions"),
      where("restaurantId", "==", restaurantId),
      where("branchId", "==", branchId),
      where("status", "==", "OPEN"),
    ), (snap) => {
      const live = new Set(snap.docs.map((entry) => entry.id));
      for (const [sessionId, stop] of requestStops) {
        if (live.has(sessionId)) continue;
        stop();
        requestStops.delete(sessionId);
        complaintsBySession.delete(sessionId);
      }
      for (const session of snap.docs) {
        if (requestStops.has(session.id)) continue;
        const tableLabel = String(session.data().tableLabel ?? "");
        requestStops.set(session.id, onSnapshot(query(
          collection(getDb(), "tableSessions", session.id, "serviceRequests"),
          where("restaurantId", "==", restaurantId),
          where("branchId", "==", branchId),
        ), (requests) => {
          complaintsBySession.set(session.id, requests.docs.map((entry) => {
            const data = entry.data();
            return {
              requestId: entry.id,
              sessionId: session.id,
              tableLabel,
              kind: String(data.kind ?? ""),
              note: String(data.note ?? ""),
              remakeRequested: data.remakeRequested === true,
              remakeDeclined: data.remakeDeclined === true,
              managerStatus: data.managerStatus ?? null,
              status: String(data.status ?? ""),
              complaint: data.complaint === true,
            };
          }));
          publish();
        }, () => setPollFloor(true)));
      }
      publish();
    }, () => setPollFloor(true));
    return () => {
      stopSessions();
      requestStops.forEach((stop) => stop());
    };
  }, [restaurantId, branchId, pollFloor]);

  useEffect(() => {
    if (!pollFloor) return;
    let cancelled = false;
    async function loadFloor() {
      try {
        const floor = await httpsCallable<{ restaurantId: string; branchId: string }, { tables: Array<{ sessionId: string; tableLabel: string }> }>(
          getFirebaseFunctions(), "getBranchFloor",
        )({ restaurantId, branchId });
        const details = await Promise.all(floor.data.tables.map(async (table) => {
          const detail = await httpsCallable<{ sessionId: string }, {
            remakes?: Array<RemakePricing & { remakeId: string; name: string; guestName?: string | null; reason?: string | null; charge?: string | null; status: string }>;
            complaints?: Array<{ requestId: string; kind: string; note: string; status: string; remakeRequested?: boolean; remakeDeclined?: boolean; managerStatus?: string | null }>;
          }>(getFirebaseFunctions(), "getTableFloor")({ sessionId: table.sessionId });
          return { table, detail: detail.data };
        }));
        if (cancelled) return;
        setRemakeRows(details.flatMap(({ table, detail }) => (detail.remakes ?? []).map((remake) => ({
          ...remake,
          remakeId: remake.remakeId,
          sessionId: table.sessionId,
          tableLabel: table.tableLabel,
          name: remake.name,
          guestName: remake.guestName ?? null,
          reason: remake.reason ?? null,
          charge: remake.charge ?? null,
          status: remake.status,
          primaryComponent: true,
        }))));
        setComplaintRows(details.flatMap(({ table, detail }) => (detail.complaints ?? []).map((complaint) => ({
          requestId: complaint.requestId,
          sessionId: table.sessionId,
          tableLabel: table.tableLabel,
          kind: complaint.kind,
          note: complaint.note,
          remakeRequested: complaint.remakeRequested === true,
          remakeDeclined: complaint.remakeDeclined === true,
          managerStatus: complaint.managerStatus ?? null,
          status: complaint.status,
          complaint: true,
        }))));
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : approvalsCopy(language, "אישורים לא זמינים", "Approvals unavailable", "Подтверждения недоступны", "الموافقات غير متاحة"));
      }
    }
    void loadFloor();
    const timer = window.setInterval(() => void loadFloor(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollFloor, restaurantId, branchId, language]);

  const queue = useMemo(
    () => pendingApprovals(Object.values(tasksByStation).flat(), nowSeconds).filter((item) => staffCanDecideApproval(role, {
      alcoholApproval: item.kinds.includes("alcohol"),
      allergyFlag: item.kinds.includes("allergy"),
      quantityApproval: item.kinds.includes("quantity"),
    })),
    [tasksByStation, nowSeconds, role],
  );
  const remakes = useMemo(
    () => pendingRemakePricing(remakeRows.filter((row) => row.primaryComponent !== false && row.sessionId)),
    [remakeRows],
  );
  const [pricing, setPricing] = useState<Record<string, RemakePricing>>({});
  const canPrice = staffCanCorrectSentItems(role);
  useEffect(() => {
    if (pollFloor || !canPrice || !remakes.length) return;
    let cancelled = false;
    const sessions = [...new Set(remakes.map(row => row.sessionId))];
    const read = httpsCallable<{ sessionId: string }, { remakes?: RemakeRow[] }>(getFirebaseFunctions(), "getTableFloor");
    async function refresh() {
      const results = await Promise.allSettled(sessions.map(sessionId => read({ sessionId })));
      if (cancelled) return;
      const next: Record<string, RemakePricing> = {};
      for (const result of results) {
        if (result.status === "fulfilled") {
          for (const row of result.value.data.remakes ?? []) next[row.remakeId] = row;
        }
      }
      setPricing(next);
    }
    void refresh();
    const timer = window.setInterval(refresh, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [remakes, pollFloor, canPrice]);

  const complaints = pendingComplaints([...complaintRows, ...closedComplaints.filter(closed =>
    !complaintRows.some(row => row.requestId === closed.requestId && row.sessionId === closed.sessionId))]);
  const waiting = queue.length + remakes.length + complaints.length;

  useEffect(() => {
    onCount?.(waiting);
  }, [onCount, waiting]);

  async function decide(item: PendingApproval, decision: "APPROVE" | "REJECT") {
    const reason = (reasons[item.taskId] ?? "").trim();
    if (decision === "REJECT" && !reason) return;
    setBusyId(item.taskId);
    setError(null);
    try {
      await httpsCallable(getFirebaseFunctions(), "approveTableOrderLine")({
        sessionId: item.sessionId,
        taskId: item.taskId,
        decision,
        ...(decision === "REJECT" ? { reason } : {}),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : approvalsCopy(language, "העדכון נכשל", "Update failed", "Не удалось обновить", "فشل التحديث"));
    } finally {
      setBusyId(null);
    }
  }

  async function priceRemake(item: RemakeIssue, charge: RemakeCharge) {
    const reason = (reasons[item.remakeId] ?? "").trim();
    if (!reason) return;
    setBusyId(item.remakeId);
    setError(null);
    try {
      await httpsCallable(getFirebaseFunctions(), "priceRemake")({
        sessionId: item.sessionId,
        remakeId: item.remakeId,
        charge,
        reason,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : approvalsCopy(language, "העדכון נכשל", "Update failed", "Не удалось обновить", "فشل التحديث"));
    } finally {
      setBusyId(null);
    }
  }

  const clock = new Date(nowSeconds * 1000).toLocaleTimeString(
    language === "he" ? "he-IL" : language === "ar" ? "ar" : language === "ru" ? "ru-RU" : "en-GB",
    { hour: "2-digit", minute: "2-digit" },
  );
  return (
    <section className="station-board" aria-label={approvalsCopy(language, "אישורים", "Approvals", "Подтверждения", "الموافقات")}>
      <header className="station-head">
        <h2>{approvalsCopy(language, "אישורים", "Approvals", "Подтверждения", "الموافقات")} ({waiting})</h2>
        <time dateTime={new Date(nowSeconds * 1000).toISOString()}>{clock}</time>
      </header>
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <div className="station-list">
        {waiting === 0 ? <div className="empty"><strong>{approvalsCopy(language, "אין ממתינים", "Nothing is waiting", "Нет ожидающих", "لا يوجد منتظرون")}</strong></div> : null}
        {[...queue].sort((a,b) => Number(b.sessionId === focusedSession) - Number(a.sessionId === focusedSession)).map((item) => (
          <article key={item.taskId} className={item.kinds.includes("allergy") ? "station-job is-red" : reminderIds.includes(item.taskId) ? "station-job is-orange" : "station-job"}>
            <span className="station-job-main">
              <strong>{item.tableLabel}{item.guestName ? ` · ${item.guestName}` : ""}</strong>
              <span>{item.quantity} × {item.name}</span>
              <span>{item.kinds.map((kind) => {
                const label = labelOf(KIND_LABEL[kind], language);
                if (kind !== "allergy") return label;
                const names = [allergenList(language, item.guestAllergens), allergyNotes[item.taskId] ? unverifiedAllergy(language, allergyNotes[item.taskId]) : ""].filter(Boolean).join(", ");
                return names ? `${label}: ${item.name} (${names})` : label;
              }).join(" · ")}</span>
            </span>
            <span className="station-job-meta">{Math.floor(item.ageSeconds / 60)}{approvalsCopy(language, " דק׳", " min", " мин", " د")}</span>
            <div className="floor-inline-actions">
              <button type="button" className="primary-action" disabled={busyId !== null || (item.hasAllergyDisclosure && !allergyNotes[item.taskId])} onClick={() => void decide(item, "APPROVE")}>{approvalsCopy(language, "אישור", "Approve", "Подтвердить", "موافقة")}</button>
              <input
                className="floor-reject-reason"
                value={reasons[item.taskId] ?? ""}
                maxLength={200}
                aria-label={approvalsCopy(language, "סיבת דחייה", "Rejection reason", "Причина отказа", "سبب الرفض")}
                placeholder={approvalsCopy(language, "סיבת דחייה", "Rejection reason", "Причина отказа", "سبب الرفض")}
                onChange={(event) => setReasons((current) => ({ ...current, [item.taskId]: event.target.value }))}
              />
              <button type="button" className="secondary-action" disabled={busyId !== null || !(reasons[item.taskId] ?? "").trim()} onClick={() => void decide(item, "REJECT")}>{approvalsCopy(language, "דחייה", "Reject", "Отклонить", "رفض")}</button>
            </div>
          </article>
        ))}
        {[...remakes].sort((a,b) => Number(b.sessionId === focusedSession) - Number(a.sessionId === focusedSession)).map((item) => (
          <article key={item.remakeId} className="station-job is-remake">
            <span className="station-job-main">
              <strong>{item.tableLabel}{item.guestName ? ` · ${item.guestName}` : ""}</strong>
              <span>{item.name}{item.reason ? ` · ${item.reason}` : ""}</span>
              <span>{approvalsCopy(language, "הכנה חוזרת", "Remake", "Повтор", "إعادة تحضير")}</span>
            </span>
            {canPrice ? (
              <div className="floor-inline-actions">
                <input
                  className="floor-reject-reason"
                  value={reasons[item.remakeId] ?? ""}
                  maxLength={200}
                  aria-label={approvalsCopy(language, "סיבת תמחור", "Pricing reason", "Причина цены", "سبب التسعير")}
                  placeholder={approvalsCopy(language, "סיבת תמחור", "Pricing reason", "Причина цены", "سبب التسعير")}
                  onChange={(event) => setReasons((current) => ({ ...current, [item.remakeId]: event.target.value }))}
                />
                <RemakeChargeOptions pricing={pollFloor ? item : pricing[item.remakeId]} language={language}
                  disabled={busyId !== null || !(reasons[item.remakeId] ?? "").trim()}
                  onChoose={charge => void priceRemake(item, charge)} />
              </div>
            ) : null}
          </article>
        ))}
        {[...complaints].sort((a,b) => Number(b.sessionId === focusedSession) - Number(a.sessionId === focusedSession)).map((item) => (
          <article key={item.requestId} className="station-job">
            <span className="station-job-main">
              <strong>{item.tableLabel}</strong>
              <span>{labelOf(COMPLAINT_KIND[item.kind] ?? { he: item.kind, en: item.kind, ru: item.kind }, language)} · {item.note}</span>
              <span>{language === "he" ? "תלונה" : language === "ru" ? "Жалоба" : language === "ar" ? "شكوى" : "Complaint"}</span>
              <span>{item.remakeDeclined ? approvalsCopy(language, "הסועד ויתר על הכנה חוזרת", "Guest declined a remake", "Гость отказался от повтора", "رفض الضيف إعادة التحضير") : item.remakeRequested ? approvalsCopy(language, "התבקשה הכנה חוזרת", "Remake requested", "Запрошен повтор", "طُلبت إعادة التحضير") : null}</span>
              {staffCanCorrectSentItems(role) && <button type="button" disabled={busyId !== null} onClick={async () => {
                setBusyId(item.requestId);
                setError(null);
                try {
                  await httpsCallable(getFirebaseFunctions(), "acknowledgeComplaint")({ sessionId: item.sessionId, requestId: item.requestId });
                  setComplaintRows(rows => rows.filter(row => row.requestId !== item.requestId || row.sessionId !== item.sessionId));
                } catch (cause) { setError(cause instanceof Error ? cause.message : approvalsCopy(language, "לא ניתן לאשר את התלונה", "Could not acknowledge complaint", "Не удалось подтвердить жалобу", "تعذر تأكيد الشكوى")); }
                finally { setBusyId(null); }
              }}>{approvalsCopy(language, "אישור קבלת התלונה", "Acknowledge complaint", "Подтвердить жалобу", "تأكيد استلام الشكوى")}</button>}
            </span>
          </article>
        ))}
      </div>
    </section>
  );
}
