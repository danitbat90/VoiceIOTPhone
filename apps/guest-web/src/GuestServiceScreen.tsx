import type { Messages } from "@voice-iot-waiter/i18n";
import { useEffect, useState } from "react";
import type { GuestServiceKind, GuestServiceRequestRow, GuestServices } from "./entryFlow";

const QUICK: GuestServiceKind[] = ["WATER", "NAPKINS", "CUTLERY", "STAFF", "TAKEAWAY", "HIGH_CHAIR"];
const REPORTS: GuestServiceKind[] = ["MISSING_ITEM", "RETURN_DISH", "OTHER"];

function ServiceGlyph({ kind }: { kind: GuestServiceKind }) {
  if (kind === "CUTLERY") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M8 4v7a2 2 0 0 0 2 2v7M8 4v6M10 4v6M14.5 4v16M14.5 4c1.6 2.2 1.6 4.2 0 6" /></svg>;
  }
  if (kind === "NAPKINS") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" d="M7 6h10v13H7z" /><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M9 9.5h6M9 12.5h6" /></svg>;
  }
  if (kind === "WATER") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3.5s5.2 5.6 5.2 9.1a5.2 5.2 0 0 1-10.4 0C6.8 9.1 12 3.5 12 3.5Z" /></svg>;
  }
  if (kind === "STAFF") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" d="M8 11.5c.4-2.2 1.6-4 4-4s3.6 1.8 4 4" /><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M7 14.5c1.2 2.8 3 4 5 4s3.8-1.2 5-4" /><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M9 18.5 8 21M15 18.5l1 2.5" /></svg>;
  }
  if (kind === "TAKEAWAY") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" d="M6 8h12l-1 11H7L6 8Z" /><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M9 8V6.5A3 3 0 0 1 12 3.5 3 3 0 0 1 15 6.5V8" /></svg>;
  }
  if (kind === "HIGH_CHAIR") {
    return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" /><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M8 16.5c.8-1.6 2.2-2.4 4-2.4s3.2.8 4 2.4" /><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M9 19h6" /></svg>;
  }
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" d="M7 5h10v14H7z" /><path fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" d="M9 9h6M9 12h4" /></svg>;
}

function labelFor(kind: GuestServiceKind, t: Messages): string {
  const copy = t.guest;
  if (kind === "CUTLERY") return copy.serviceCutlery;
  if (kind === "NAPKINS") return copy.serviceNapkins;
  if (kind === "WATER") return copy.serviceWater;
  if (kind === "STAFF") return copy.serviceStaff;
  if (kind === "TAKEAWAY") return copy.serviceTakeaway;
  if (kind === "HIGH_CHAIR") return copy.serviceHighChair;
  if (kind === "BILL") return copy.serviceBill;
  if (kind === "MISSING_ITEM") return copy.serviceMissing;
  if (kind === "RETURN_DISH") return copy.serviceReturn;
  return copy.serviceOther;
}

function ageLabel(requestedAtMs: number, t: Messages, now: number): string {
  const minutes = Math.max(0, Math.round((now - requestedAtMs) / 60000));
  return minutes < 1 ? t.guest.serviceJustNow : t.guest.serviceMinutesAgo(minutes);
}

export function GuestServiceScreen({
  sessionId,
  services,
  t,
  onBack: _onBack,
}: {
  sessionId: string;
  services: GuestServices;
  t: Messages;
  onBack: () => void;
}) {
  void _onBack;
  const [rows, setRows] = useState<GuestServiceRequestRow[]>([]);
  const [tab, setTab] = useState<"new" | "mine">("new");
  const [sheet, setSheet] = useState<GuestServiceKind | null>(null);
  const [note, setNote] = useState("");
  const [busyKind, setBusyKind] = useState<GuestServiceKind | null>(null);
  const [error, setError] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => services.subscribeServiceRequests?.(sessionId, setRows) ?? (() => undefined), [services, sessionId]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  async function send(kind: GuestServiceKind, requestNote = "") {
    if (!services.requestService || busyKind) return false;
    if (REPORTS.includes(kind) && !requestNote.trim()) return false;
    setBusyKind(kind);
    setError(false);
    try {
      await services.requestService(sessionId, kind, requestNote.trim());
      setSheet(null);
      setNote("");
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      setBusyKind(null);
    }
  }
  async function cancel(kind: GuestServiceKind) {
    if (!services.cancelService || busyKind) return;
    setBusyKind(kind);
    setError(false);
    try {
      await services.cancelService(sessionId, kind);
    } catch {
      setError(true);
    } finally {
      setBusyKind(null);
    }
  }
  const visible = [...rows].sort((left, right) => right.requestedAtMs - left.requestedAtMs);
  return (
    <section className="guest-service" aria-label={t.guest.serviceHelp}>
      <div className="guest-service-switch" role="tablist">
        <button type="button" aria-pressed={tab === "mine"} onClick={() => setTab("mine")}>{t.guest.serviceMineCount(visible.length)}</button>
        <button type="button" aria-pressed={tab === "new"} onClick={() => setTab("new")}>{t.guest.serviceNew}</button>
      </div>
      <div className="guest-service-body">
        {tab === "mine" ? (
          <section className="guest-service-mine" aria-label={t.guest.serviceMine}>
            {visible.length === 0 ? <p>{t.guest.tableView.empty}</p> : (
              <ul>
                {visible.map((row) => (
                  <li key={row.kind}>
                    <span>
                      <strong>{labelFor(row.kind, t)}</strong>
                      {row.note ? <small>{row.note}</small> : null}
                      <small>{ageLabel(row.requestedAtMs, t, now)}</small>
                    </span>
                    <span className="guest-status-badge" data-status={row.status === "COMPLETED" ? "SERVED" : "SENT"}>
                      {row.status === "COMPLETED" ? t.guest.serviceDone : t.guest.serviceSent}
                    </span>
                    {row.status === "PENDING" ? (
                      <button type="button" disabled={busyKind !== null} onClick={() => void cancel(row.kind)}>{t.guest.serviceCancel}</button>
                    ) : <span className="guest-service-check" aria-hidden="true">✓</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : (
          <>
            <h2>{t.guest.serviceHelp}</h2>
            <div className="guest-service-grid">
              {QUICK.map((kind) => (
                <button key={kind} type="button" disabled={busyKind !== null} onClick={() => void send(kind)}>
                  <span className="guest-service-icon" aria-hidden="true"><ServiceGlyph kind={kind} /></span>
                  {labelFor(kind, t)}
                </button>
              ))}
            </div>
            <button type="button" className="guest-service-bill" disabled={busyKind !== null} onClick={() => void send("BILL")}>
              <ServiceGlyph kind="BILL" />
              {t.guest.serviceBillRequest}
            </button>
            <section className="guest-service-report" aria-label={t.guest.serviceReport}>
              <h3>{t.guest.serviceReport}</h3>
              {REPORTS.map((kind) => (
                <button key={kind} type="button" onClick={() => { setNote(""); setSheet(kind); }}>
                  <span>{labelFor(kind, t)}</span>
                  <span aria-hidden="true">‹</span>
                </button>
              ))}
            </section>
          </>
        )}
        {error ? <p className="guest-error-inline" role="alert">{t.guest.serviceFailed}</p> : null}
      </div>
      {sheet ? (
        <div className="guest-service-sheet" role="dialog" aria-label={labelFor(sheet, t)}>
          <form onSubmit={(event) => { event.preventDefault(); void send(sheet, note); }}>
            <header>
              <h3>{labelFor(sheet, t)}</h3>
              <button type="button" onClick={() => setSheet(null)} aria-label={t.guest.serviceBack}>×</button>
            </header>
            <label htmlFor="guest-service-note">{t.guest.serviceNoteLabel}</label>
            <textarea id="guest-service-note" rows={2} value={note} placeholder={t.guest.serviceOtherNote} onChange={(event) => setNote(event.target.value)} />
            <button type="submit" disabled={busyKind !== null || !note.trim()}>{t.guest.serviceSubmit}</button>
          </form>
        </div>
      ) : null}
    </section>
  );
}
