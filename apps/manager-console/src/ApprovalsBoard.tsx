import { collection, onSnapshot, query, where, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useState } from "react";
import { allergenList, unverifiedAllergy } from "./allergenNames";
import { pendingApprovals, staffCanDecideApproval, type ApprovalKind, type ApprovalTask, type PendingApproval } from "./approvalQueue";
import { getDb, getFirebaseFunctions } from "./firebase";

interface Station { id: string; name: string }

const KIND_LABEL: Record<ApprovalKind, { he: string; en: string; ru: string }> = {
  allergy: { he: "אלרגיה", en: "Allergy", ru: "Аллергия" },
  alcohol: { he: "אלכוהול ראשון", en: "First alcohol", ru: "Первый алкоголь" },
  quantity: { he: "כמות מעל 3", en: "Quantity over 3", ru: "Количество больше 3" },
  other: { he: "אישור מנהל", en: "Manager approval", ru: "Подтверждение менеджера" },
};

function secondsOf(value: unknown): number | undefined {
  const stamp = value as Timestamp | undefined;
  return typeof stamp?.seconds === "number" ? stamp.seconds : undefined;
}

export function ApprovalsBoard({
  restaurantId,
  branchId,
  he,
  locale,
  role = "SHIFT_MANAGER",
  onCount,
}: {
  restaurantId: string;
  branchId: string;
  he: boolean;
  locale?: string;
  role?: string;
  onCount?: (count: number) => void;
}) {
  const language = locale ?? (he ? "he" : "en");
  const [allergyNotes, setAllergyNotes] = useState<Record<string, string>>({});
  const [stations, setStations] = useState<Station[]>([]);
  const [tasksByStation, setTasksByStation] = useState<Record<string, ApprovalTask[]>>({});
  const [nowSeconds, setNowSeconds] = useState(() => Math.floor(Date.now() / 1000));
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowSeconds(Math.floor(Date.now() / 1000)), 15000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const callable = httpsCallable<{ restaurantId: string; branchId: string }, { stations: Station[] }>(getFirebaseFunctions(), "listKitchenStations");
    void callable({ restaurantId, branchId }).then((result) => {
      setStations(result.data.stations);
    }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : (he ? "אישורים לא זמינים" : "Approvals unavailable")));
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

  const queue = useMemo(
    () => pendingApprovals(Object.values(tasksByStation).flat(), nowSeconds).filter((item) => staffCanDecideApproval(role, {
      alcoholApproval: item.kinds.includes("alcohol"),
      allergyFlag: item.kinds.includes("allergy"),
      quantityApproval: item.kinds.includes("quantity"),
    })),
    [tasksByStation, nowSeconds, role],
  );

  useEffect(() => {
    onCount?.(queue.length);
  }, [onCount, queue.length]);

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
      setError(cause instanceof Error ? cause.message : (he ? "העדכון נכשל" : "Update failed"));
    } finally {
      setBusyId(null);
    }
  }

  const clock = new Date(nowSeconds * 1000).toLocaleTimeString(he ? "he-IL" : "en-GB", { hour: "2-digit", minute: "2-digit" });

  return (
    <section className="station-board" aria-label={he ? "אישורים" : "Approvals"}>
      <header className="station-head">
        <h2>{he ? "אישורים" : "Approvals"} ({queue.length})</h2>
        <time dateTime={new Date(nowSeconds * 1000).toISOString()}>{clock}</time>
      </header>
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <div className="station-list">
        {queue.length === 0 ? <div className="empty"><strong>{he ? "אין ממתינים" : "Nothing is waiting"}</strong></div> : queue.map((item) => (
          <article key={item.taskId} className={item.kinds.includes("allergy") ? "station-job is-red" : item.ageSeconds >= 180 ? "station-job is-orange" : "station-job"}>
            <span className="station-job-main">
              <strong>{item.tableLabel}{item.guestName ? ` · ${item.guestName}` : ""}</strong>
              <span>{item.quantity} × {item.name}</span>
              <span>{item.kinds.map((kind) => {
                const label = language === "he" ? KIND_LABEL[kind].he : language === "ru" ? KIND_LABEL[kind].ru : KIND_LABEL[kind].en;
                if (kind !== "allergy") return label;
                const names = [allergenList(language, item.guestAllergens), allergyNotes[item.taskId] ? unverifiedAllergy(language, allergyNotes[item.taskId]) : ""].filter(Boolean).join(", ");
                return names ? `${label}: ${item.name} (${names})` : label;
              }).join(" · ")}</span>
            </span>
            <span className="station-job-meta">{Math.floor(item.ageSeconds / 60)}m</span>
            <div className="floor-inline-actions">
              <button type="button" className="primary-action" disabled={busyId !== null || (item.hasAllergyDisclosure && !allergyNotes[item.taskId])} onClick={() => void decide(item, "APPROVE")}>{he ? "אישור" : "Approve"}</button>
              <input
                className="floor-reject-reason"
                value={reasons[item.taskId] ?? ""}
                maxLength={200}
                aria-label={he ? "סיבת דחייה" : "Rejection reason"}
                placeholder={he ? "סיבת דחייה" : "Rejection reason"}
                onChange={(event) => setReasons((current) => ({ ...current, [item.taskId]: event.target.value }))}
              />
              <button type="button" className="secondary-action" disabled={busyId !== null || !(reasons[item.taskId] ?? "").trim()} onClick={() => void decide(item, "REJECT")}>{he ? "דחייה" : "Reject"}</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
