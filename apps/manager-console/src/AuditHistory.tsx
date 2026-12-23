import { getAuditHistory, type AuditHistoryEntry } from "@voice-iot-waiter/firebase-data";
import { useCallback, useEffect, useRef, useState } from "react";
import { getDb } from "./firebase";

function formatValue(value: unknown): string {
  if (value == null || value === "") return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

export function AuditHistory({
  restaurantId,
  branchId,
  locale,
}: {
  restaurantId: string;
  branchId?: string | null;
  locale: string;
}) {
  const [rows, setRows] = useState<AuditHistoryEntry[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const tr = (he: string, en: string, ru: string) => locale === "he" ? he : locale === "ru" ? ru : en;
  const title = tr("היסטוריית ביקורת", "Audit history", "История аудита");

  const sequence = useRef(0);
  const load = useCallback(async () => {
    const version = ++sequence.current;
    setLoading(true);
    setFailed(false);
    try {
      const page = await getAuditHistory(getDb(), restaurantId, branchId);
      if (sequence.current === version) setRows(page.rows);
    } catch {
      if (sequence.current === version) setFailed(true);
    } finally {
      if (sequence.current === version) setLoading(false);
    }
  }, [restaurantId, branchId]);

  useEffect(() => {
    const guard = sequence;
    setRows(null);
    void load();
    return () => { guard.current++; };
  }, [load]);

  return (
    <section className="floor-section audit-history" aria-label={title}>
      <h3>{title}</h3>
      {failed && <p role="alert" className="login-error">{tr("טעינת היסטוריית הביקורת נכשלה", "Could not load audit history", "Не удалось загрузить историю аудита")}</p>}
      {rows?.length === 0 && <p>{tr("אין אירועים", "No audit events recorded", "Событий пока нет")}</p>}
      {rows && rows.length > 0 && (
        <ul className="floor-lines">
          {rows.map((row) => (
            <li key={row.id}>
              <strong>{row.action === "TABLE_CLEARING_CORRECTED"
                ? tr("פינוי קודם סומן כשגוי", "Previous clearing marked as mistaken", "Предыдущая уборка отмечена ошибочной")
                : row.action.replaceAll("_", " ")}</strong>
              <span>
                <bdi>{row.actorName || row.actorId || tr("לא ידוע", "Unknown", "Неизвестно")}</bdi>
                {" · "}
                {row.role.replaceAll("_", " ") || tr("תפקיד לא ידוע", "Unknown role", "Роль неизвестна")}
                {row.at !== null && <> · <time>{new Date(row.at).toLocaleString(locale)}</time></>}
                {row.affected.length > 0 && <small>{row.affected.join(" · ")}</small>}
                {row.reason && <small dir="auto">{tr("סיבה", "Reason", "Причина")}: {row.reason}</small>}
                {formatValue(row.before) && <small>{tr("לפני", "Before", "До")}: {formatValue(row.before)}</small>}
                {formatValue(row.after) && <small>{tr("אחרי", "After", "После")}: {formatValue(row.after)}</small>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="secondary-action" disabled={loading} onClick={() => void load()}>
        {loading ? "…" : failed ? tr("ניסיון חוזר", "Retry", "Повторить") : rows ? tr("רענון", "Refresh", "Обновить") : title}
      </button>
    </section>
  );
}
