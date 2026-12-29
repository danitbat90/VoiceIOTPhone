import type { StationTimers } from "@voice-iot-waiter/firebase-data";
import { LOCALE_META } from "@voice-iot-waiter/i18n";
import { useStationChime } from "./useStationChime";
import { useEffect, useMemo, useRef, useState } from "react";
import { buildStationTickets, readyTables, stationModeFor, storedStationType, type ReadyTable, type StationMode, type StationTicket } from "./stationTickets";
import { StationLine, StationAge, StationMoveBadge, StationRemakeBadge, stationClockLocale, stationDir, stationHeading, stationText } from "./StationLine";
import { usePreparationFeed, advanceCard } from "./usePreparationFeed";

const BOARD_LOCALES = ["he", "en", "ar"] as const;

function boardLocale(value: string): string {
  return value === "en" || value === "ar" || value === "ru" || value === "he" ? value : "he";
}

export function KitchenBoard({
  restaurantId,
  branchId,
  locale,
  canCook,
  mode: requestedMode,
  stationId,
  onModeChange,
  onLocaleChange,
  deviceTimers,
  onChime,
  announceConnection = true,
  stationTitle,
}: {
  restaurantId: string;
  branchId: string;
  locale: string;
  canCook: boolean;
  deviceTimers?: StationTimers;
  onChime?: () => void;
  mode: StationMode;
  /** Set for a tablet bound to one preparation station. */
  stationId?: string;
  onModeChange?: (mode: StationMode) => void;
  onLocaleChange?: (locale: string) => void;
  announceConnection?: boolean;
  stationTitle?: string;
}) {
  const [boardLang, setBoardLang] = useState(() => boardLocale(locale));
  const switched = useRef(false);
  useEffect(() => {
    if (!switched.current) setBoardLang(boardLocale(locale));
  }, [locale]);
  const { tasks, stations, nowSeconds, timers, state } = usePreparationFeed(restaurantId, branchId, deviceTimers, false);
  const configuredType = stationId ? storedStationType(stations.find((station) => station.id === stationId)?.stationType) : null;
  const mode = configuredType ? stationModeFor(configuredType) : requestedMode;
  const t = stationText(boardLang);
  const copy = {
    kitchen: t("Kitchen", "מטבח", "المطبخ", "Кухня"),
    bar: t("Bar", "בר", "البار", "Бар"),
    ready: t("Ready", "מוכן", "جاهز", "Готово"),
    undo: t("tap to undo", "הקשה לביטול", "اضغط للتراجع", "нажмите, чтобы вернуть"),
    empty: mode === "bar" ? t("No drinks", "אין משקאות", "لا مشروبات", "Нет напитков") : t("No dishes", "אין מנות", "لا أطباق", "Нет блюд"),
    failed: t("Update failed", "העדכון נכשל", "فشل التحديث", "Не удалось обновить"),
    language: t("Station language", "שפת התחנה", "لغة المحطة", "Язык станции"),
    missing: t("Check with manager", "יש לבדוק עם המנהל", "راجع المدير", "Уточните у менеджера"),
  };
  const heading = stationTitle?.trim() || (mode === "bar" ? copy.bar : copy.kitchen);
  const live = state === "live";
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const tickets = useMemo(() => buildStationTickets(tasks, mode, nowSeconds, timers, stationId), [tasks, mode, nowSeconds, timers, stationId]);
  useStationChime(tickets.flatMap((ticket) => [
    ...ticket.items.map((item) => item.taskId),
    ...(ticket.tone === "red" ? [`red:${ticket.id}`] : []),
  ]), live ? onChime : undefined);
  const done = readyTables(tasks, mode, stationId);
  const clock = new Date(nowSeconds * 1000).toLocaleTimeString(stationClockLocale(boardLang), { hour: "2-digit", minute: "2-digit" });

  function switchLanguage(next: string) {
    switched.current = true;
    setBoardLang(next);
    onLocaleChange?.(next);
  }

  async function markReady(ticket: StationTicket) {
    if (!canCook || !live || busyId) return;
    setBusyId(ticket.id);
    setError(null);
    try {
      await advanceCard("READY", ticket.tableSessionId, ticket.items);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.failed);
    } finally {
      setBusyId(null);
    }
  }

  async function undoTable(table: ReadyTable) {
    if (!canCook || !live || busyId) return;
    setBusyId(table.id);
    setError(null);
    try {
      await advanceCard("UNDO_READY", table.sessionId, table.tasks, table.batchId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : copy.failed);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="station-board" dir={stationDir(boardLang)} lang={boardLang} aria-label={heading}>
      <header className="station-head">
        <h2>{heading}</h2>
        <time dateTime={new Date(nowSeconds * 1000).toISOString()}>{clock}</time>
        {live ? <span className="station-live"><i />{t("online", "מחובר", "متصل", "в сети")}</span>
          : state === "loading" ? <span role="status">{t("Loading", "טוען", "جارٍ التحميل", "Загрузка")}</span>
            : <span role={announceConnection ? "alert" : "status"}>{t("Offline · retrying", "מנותק · מנסה שוב", "غير متصل · إعادة المحاولة", "Нет связи · повтор")}</span>}
        <div className="lang-switch" role="group" aria-label={copy.language}>
          {BOARD_LOCALES.map((code) => (
            <button key={code} type="button" className={boardLang === code ? "lang-btn is-active" : "lang-btn"}
              aria-pressed={boardLang === code} onClick={() => switchLanguage(code)}>
              {LOCALE_META[code].nativeLabel}
            </button>
          ))}
        </div>
      </header>
      {onModeChange ? (
        <div className="station-switch" role="group" aria-label={copy.kitchen}>
          <button type="button" aria-pressed={mode === "kitchen"} className={mode === "kitchen" ? "secondary-action is-active" : "secondary-action"} onClick={() => onModeChange("kitchen")}>{copy.kitchen}</button>
          <button type="button" aria-pressed={mode === "bar"} className={mode === "bar" ? "secondary-action is-active" : "secondary-action"} onClick={() => onModeChange("bar")}>{copy.bar}</button>
        </div>
      ) : null}
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <div className="station-ticket-grid">
        {live && tickets.length === 0 ? <div className="empty" role="status"><strong>{copy.empty}</strong></div> : tickets.map((ticket) => {
          const guests = [...new Set(ticket.items.map((item) => item.guestName).filter(Boolean))];
          const allergyLines = ticket.items.filter((item) => item.allergy);
          const body = (
            <>
              <span className="station-job-main">
                <strong><bdi>T{ticket.tableLabel}</bdi> {stationHeading(boardLang, ticket.heading)}{ticket.stationName ? <> · <bdi>{ticket.stationName}</bdi></> : null}</strong>
                {guests.length ? <span>{guests.map((name) => <bdi key={name}>{name}</bdi>)}</span> : null}
                <StationMoveBadge locale={boardLang} movedFromTableLabel={ticket.movedFromTableLabel} movedFromTableId={ticket.movedFromTableId} />
                <StationRemakeBadge locale={boardLang} remake={ticket.remake} remakeReason={ticket.remakeReason} />
                {canCook ? <span className="station-sr">{copy.ready}</span> : null}
              </span>
              <StationAge locale={boardLang} ageSeconds={ticket.ageSeconds} tone={ticket.tone} />
              {allergyLines.map((item) => (
                <span key={`allergy-${item.taskId}`} className="prep-allergy">
                  <strong>⚠ {t("ALLERGY", "אלרגיה", "حساسية", "АЛЛЕРГИЯ")} · <bdi>{item.guestName || copy.missing}</bdi></strong>
                  <span>{t("Approved by", "אישר", "وافق عليه", "Подтвердил")}: <bdi>{item.approvedByName || copy.missing}</bdi></span>
                </span>
              ))}
              {ticket.items.map((item) => <StationLine key={item.taskId} item={item} locale={boardLang} cardBadge />)}
            </>
          );
          const className = `station-job is-${ticket.tone}${ticket.allergy ? " is-allergy" : ""}${ticket.remake ? " is-remake" : ""}`;
          return canCook ? (
            <button key={ticket.id} type="button" className={className} aria-busy={busyId === ticket.id} disabled={!live || busyId !== null} onClick={() => void markReady(ticket)}>
              {body}
            </button>
          ) : (
            <article key={ticket.id} className={className}>{body}</article>
          );
        })}
      </div>
      <div className="station-done">
        <span>{copy.ready}</span>
        {live && done.length === 0 ? <span>{copy.empty}</span> : done.map((table) => (
          <button key={table.id} type="button" className="text-button" disabled={!live || !canCook || busyId !== null} onClick={() => void undoTable(table)}>
            <bdi>T{table.tableLabel}</bdi> · {stationHeading(boardLang, table.heading)} · <bdi>{table.summary}</bdi>
            {table.movedFromTableLabel ? <> · <StationMoveBadge locale={boardLang} movedFromTableLabel={table.movedFromTableLabel} /></> : null}
            {table.remake ? <> · <StationRemakeBadge locale={boardLang} remake /></> : null}
            {table.readyAtSeconds ? ` · ${new Date(table.readyAtSeconds * 1000).toLocaleTimeString(stationClockLocale(boardLang))}` : null}
            <span> · {copy.undo}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
