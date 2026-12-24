import type { Locale, Messages } from "@voice-iot-waiter/i18n";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { GuestComplaintKind, GuestServiceKind, GuestServiceRequestRow, GuestServices, GuestTableBill } from "./entryFlow";
import { guestFlowLabels } from "./guestFlowLabels";
import { clearRetryKey, readRetryKey, writeRetryKey } from "./retryKey";

const QUICK: GuestServiceKind[] = ["WATER", "NAPKINS", "CUTLERY", "HIGH_CHAIR", "TAKEAWAY", "STAFF"];
const REPORTS: GuestComplaintKind[] = ["MISSING_ITEM", "RETURN_DISH"];

export type GuestComplaintDish = { orderId: string; lineId: string; name: string; quantity: number };

export function submittedBillDishes(bill: GuestTableBill | null | undefined, viewerId?: string | null): GuestComplaintDish[] {
  if (!bill) return [];
  return bill.orders.flatMap((ticket) => {
    if (ticket.status === "CANCELLED" || ticket.status === "DRAFT" || (viewerId && !ticket.shared && ticket.guestId && ticket.guestId !== viewerId)) return [];
    return ticket.lines.flatMap((line) => {
      if (!line.lineId || line.quantity <= 0 || line.lock === "held") return [];
      return [{ orderId: ticket.orderId, lineId: line.lineId, name: line.name, quantity: line.quantity }];
    });
  });
}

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

function dishKey(dish: GuestComplaintDish): string {
  return `${dish.orderId}:${dish.lineId}`;
}

export function GuestServiceScreen({
  sessionId,
  services,
  t,
  locale = "en",
  bill,
  enabledButtons,
  onBack,
  onOpenChat,
}: {
  sessionId: string;
  services: GuestServices;
  t: Messages;
  locale?: Locale;
  bill?: GuestTableBill | null;
  enabledButtons?: Partial<Record<GuestServiceKind, boolean>>;
  onBack: () => void;
  onOpenChat?: () => void;
}) {
  const labels = guestFlowLabels(locale);
  const dishes = submittedBillDishes(bill, services.viewerId?.());
  const [rows, setRows] = useState<GuestServiceRequestRow[]>([]);
  const [sheet, setSheet] = useState<GuestComplaintKind | null>(null);
  const [note, setNote] = useState("");
  const [remakeRequested, setRemakeRequested] = useState(false);
  const [selectedDish, setSelectedDish] = useState("");
  const [busyKind, setBusyKind] = useState<GuestServiceKind | null>(null);
  const [error, setError] = useState(false);
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  const retryScope = `service:${sessionId}`;
  function requestKey(input: unknown) {
    const signature = JSON.stringify([sessionId, input]);
    if (attempt.current?.signature === signature) return attempt.current.key;
    const restored = readRetryKey(retryScope, signature);
    const key = restored ?? crypto.randomUUID();
    attempt.current = { signature, key };
    writeRetryKey(retryScope, signature, key);
    return key;
  }
  function clearAttempt() {
    attempt.current = null;
    clearRetryKey(retryScope);
  }
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => services.subscribeServiceRequests?.(sessionId, setRows) ?? (() => undefined), [services, sessionId]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const sheetRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const sheetOpen = sheet !== null;
  useLayoutEffect(() => {
    if (!sheetOpen) return;
    const dialog = sheetRef.current!;
    const opener = openerRef.current;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLElement>("h3")?.focus();
    return () => {
      dialog.close?.();
      if (opener?.isConnected) opener.focus();
    };
  }, [sheetOpen]);
  function openReport(kind: GuestComplaintKind, opener: HTMLElement) {
    openerRef.current = opener;
    setError(false);
    setNote("");
    setRemakeRequested(false);
    setSelectedDish("");
    setSheet(kind);
  }
  function closeSheet() {
    setSheet(null);
    setNote("");
    setRemakeRequested(false);
    setSelectedDish("");
  }
  async function send(kind: GuestServiceKind, requestNote = "") {
    if (busyKind) return false;
    if (REPORTS.includes(kind as GuestComplaintKind)) {
      if (!services.requestComplaint || !requestNote.trim()) return false;
      const dish = remakeRequested ? dishes.find((entry) => dishKey(entry) === selectedDish) : undefined;
      if (remakeRequested && !dish) return false;
      setBusyKind(kind);
      setError(false);
      try {
        const input = {
          kind: kind as GuestComplaintKind,
          note: requestNote.trim(),
          remakeRequested,
          ...(dish ? { orderId: dish.orderId, lineId: dish.lineId } : {}),
        };
        await services.requestComplaint(sessionId, input, requestKey(input));
        clearAttempt();
        closeSheet();
        return true;
      } catch {
        setError(true);
        return false;
      } finally {
        setBusyKind(null);
      }
    }
    if (!services.requestService) return false;
    setBusyKind(kind);
    setError(false);
    try {
      await services.requestService(sessionId, kind, requestNote.trim(), requestKey([kind, requestNote.trim()]));
      clearAttempt();
      closeSheet();
      return true;
    } catch {
      setError(true);
      return false;
    } finally {
      setBusyKind(null);
    }
  }
  async function cancel(kind: GuestServiceKind, requestId?: string) {
    if (!services.cancelService || busyKind) return;
    setBusyKind(kind);
    setError(false);
    try {
      if (requestId) await services.cancelService(sessionId, kind, requestId);
      else await services.cancelService(sessionId, kind);
    } catch {
      setError(true);
    } finally {
      setBusyKind(null);
    }
  }
  const visible = [...rows].sort((left, right) => right.requestedAtMs - left.requestedAtMs);
  const remakeReady = !remakeRequested || Boolean(dishes.find((entry) => dishKey(entry) === selectedDish));
  return (
    <section className="guest-service" aria-label={t.guest.serviceHelp}>
      <header className="guest-service-head">
        <h2>{t.guest.serviceHelp}</h2>
        <button type="button" onClick={onBack}>{t.guest.serviceBack}</button>
      </header>
      <div className="guest-service-body">
        <div className="guest-service-grid">
          {QUICK.filter((kind) => enabledButtons?.[kind] !== false).map((kind) => (
            <button key={kind} type="button" disabled={busyKind !== null} onClick={() => void send(kind)}>
              <span className="guest-service-icon" aria-hidden="true"><ServiceGlyph kind={kind} /></span>
              {labelFor(kind, t)}
            </button>
          ))}
        </div>
        {onOpenChat ? (
          <button type="button" className="guest-service-else" onClick={onOpenChat}>{t.guest.serviceSomethingElse}</button>
        ) : null}
        <button type="button" className="guest-service-bill" disabled={busyKind !== null} onClick={() => void send("BILL")}>
          <ServiceGlyph kind="BILL" />
          {t.guest.serviceBillRequest}
        </button>
        <section className="guest-service-report" aria-label={t.guest.serviceReport}>
          <h3>{t.guest.serviceReport}</h3>
          {REPORTS.map((kind) => (
            <button key={kind} type="button" disabled={busyKind !== null} onClick={(event) => openReport(kind, event.currentTarget)}>
              <span>{labelFor(kind, t)}</span>
              <span aria-hidden="true">{locale === "he" || locale === "ar" ? "‹" : "›"}</span>
            </button>
          ))}
        </section>
        <section className="guest-service-mine" aria-label={t.guest.serviceMine}>
          <h3>{t.guest.serviceMineCount(visible.length)}</h3>
          {visible.length === 0 ? <p>{t.guest.serviceMineEmpty}</p> : (
            <ul>
              {visible.map((row) => (
                <li key={row.requestId ?? `${row.kind}:${row.requestedAtMs}`}>
                  <span>
                    <strong>{row.kind === "COLD" ? labels.complaintCold : row.kind === "WRONG" ? labels.complaintWrong : labelFor(row.kind, t)}</strong>
                    {row.note ? <small>{row.note}</small> : null}
                    <small>{ageLabel(row.requestedAtMs, t, now)}</small>
                  </span>
                  <span className="guest-status-badge" data-status={row.status === "COMPLETED" ? "SERVED" : "SENT"}>
                    {row.status === "COMPLETED" ? t.guest.serviceDone : t.guest.serviceSent}
                  </span>
                  {row.status === "PENDING" && !row.complaint ? (
                    <button type="button" disabled={busyKind !== null} onClick={() => void cancel(row.kind, row.requestId)}>{t.guest.serviceCancel}</button>
                  ) : row.status === "COMPLETED" ? <span className="guest-service-check" aria-hidden="true">✓</span> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
        {error && !sheet ? <p className="guest-error-inline" role="alert">{t.guest.serviceFailed}</p> : null}
      </div>
      {sheet ? (
        <dialog ref={sheetRef} className="guest-service-sheet" aria-modal="true" aria-labelledby="guest-service-sheet-title"
          onCancel={(event) => { event.preventDefault(); if (!busyKind) closeSheet(); }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              if (!busyKind) closeSheet();
            }
            if (event.key !== "Tab") return;
            const controls = event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), textarea:not(:disabled), input:not(:disabled)");
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (event.shiftKey && (event.target === first || event.target === event.currentTarget.querySelector("h3"))) {
              event.preventDefault();
              last?.focus();
            } else if (!event.shiftKey && event.target === last) {
              event.preventDefault();
              first?.focus();
            }
          }}>
          <form onSubmit={(event) => { event.preventDefault(); void send(sheet, note); }}>
            <header>
              <h3 id="guest-service-sheet-title" tabIndex={-1}>{labelFor(sheet, t)}</h3>
              <button type="button" disabled={busyKind !== null} onClick={closeSheet} aria-label={t.guest.serviceBack}>×</button>
            </header>
            <label htmlFor="guest-service-note">{t.guest.serviceNoteLabel}</label>
            <textarea id="guest-service-note" rows={2} value={note} placeholder={t.guest.serviceOtherNote} onChange={(event) => setNote(event.target.value)} />
            <label className="guest-service-remake">
              <input
                type="checkbox"
                checked={remakeRequested}
                onChange={(event) => {
                  setRemakeRequested(event.target.checked);
                  if (!event.target.checked) setSelectedDish("");
                }}
              />
              {labels.remakeRequested}
            </label>
            {remakeRequested ? (
              <fieldset className="guest-service-dishes">
                <legend>{labels.remakeDish}</legend>
                {dishes.length === 0 ? <p>{labels.remakeDishEmpty}</p> : dishes.map((dish) => (
                  <label key={dishKey(dish)}>
                    <input
                      type="radio"
                      name="guest-service-dish"
                      checked={selectedDish === dishKey(dish)}
                      onChange={() => setSelectedDish(dishKey(dish))}
                    />
                    {dish.quantity} × {dish.name}
                  </label>
                ))}
              </fieldset>
            ) : null}
            {error ? <p className="guest-error-inline" role="alert">{t.guest.serviceFailed}</p> : null}
            <button type="submit" disabled={busyKind !== null || !note.trim() || !remakeReady}>{t.guest.serviceSubmit}</button>
          </form>
        </dialog>
      ) : null}
    </section>
  );
}
