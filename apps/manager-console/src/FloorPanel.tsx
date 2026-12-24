import { httpsCallable } from "firebase/functions";
import { useCallback, useEffect, useRef, useState } from "react";
import { allergenList, unverifiedAllergy } from "./allergenNames";
import { staffCanCloseUnpaidSeat, staffCanCorrectSentItems, staffCanDecideApproval } from "./approvalQueue";
import { getFirebaseFunctions } from "./firebase";
import { StaffOrderEntry } from "./StaffOrderEntry";

interface TableRow {
  sessionId: string;
  tableLabel: string;
  grossTotalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  openOrderCount: number;
  activeTaskCount: number;
  currency: string;
  alerts?: string[];
}

interface FloorDetail {
  session: TableRow & { status: string; reservedMinor: number; sharedPayableMinor: number };
  orders: Array<{ orderId: string; status: string; guestName?: string | null; shared?: boolean; subtotalMinor?: number; lines: Array<{ lineId: string; name: string; quantity: number; quantityCancelled?: number; quantityPaid?: number; quantityReserved?: number; unitPriceMinor?: number; notes?: string; comped?: boolean }> }>;
  tasks: Array<{ taskId: string; approvalPending?: boolean; allergyFlag?: boolean; hasAllergyDisclosure?: boolean; alcoholApproval?: boolean; quantityApproval?: boolean; guestAllergens?: string[]; allergyText?: string; guestName?: string; name: string; quantity: number; status: string; stationName: string; remake?: boolean; pinned?: boolean }>;
  participants?: Array<{ participantId: string; displayName: string; unpaidClosed?: boolean }>;
  remakes?: Array<{ remakeId: string; name: string; guestName?: string | null; reason?: string | null; charge?: string | null; status: string }>;
  complaints?: Array<{ requestId: string; kind: string; note: string; status: string; remakeRequested?: boolean }>;
  accounts: Array<{ accountId: string; status: string; providerId?: string | null; billAmountMinor: number; lines: Array<{ name: string; quantity: number }> }>;
  payments: Array<{ paymentId: string; method: string; billAmountMinor: number; totalCollectedMinor: number; participantAuthUid?: string | null; coverage?: Array<{participantId: string | null; name: string; quantity: number}> }>;
  requests: Array<{ intentId: string; billAmountMinor: number }>;
}

function money(minor: number, currency: string, he: boolean): string {
  const code = /^[A-Z]{3}$/.test(currency) ? currency : "ILS";
  try {
    return new Intl.NumberFormat(he ? "he-IL" : "en-US", {
      style: "currency",
      currency: code,
      maximumFractionDigits: 2,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${code}`;
  }
}

function statusLabel(status: string, he: boolean): string {
  const labels: Record<string, [string, string]> = {
    SUBMITTED: ["נשלחה", "Sent"],
    PENDING: ["ממתינה", "Waiting"],
    HELD: ["מוחזקת", "Held"],
    IN_PROGRESS: ["בהכנה", "Preparing"],
    READY: ["מוכנה", "Ready"],
    SERVED: ["הוגשה", "Served"],
    CANCELLED: ["בוטלה", "Cancelled"],
    RESERVED: ["ממתינה לתשלום", "Awaiting payment"],
    PAID: ["שולמה", "Paid"],
    CASH: ["מזומן", "Cash"],
    PAYPLUS_CARD: ["אשראי PayPlus", "PayPlus card"],
    DEMO_CARD: ["כרטיס דמו", "Demo card"],
  };
  return labels[status]?.[he ? 0 : 1] ?? status;
}

function statusTone(status: string): string {
  if (status === "READY" || status === "SERVED" || status === "PAID") return "is-done";
  if (status === "CANCELLED") return "is-muted";
  if (status === "IN_PROGRESS") return "is-active";
  return "is-wait";
}

function alertLabel(kind: string, he: boolean, ru: boolean): string {
  const labels: Record<string, [string, string, string]> = {
    allergy: ["אלרגיה", "Allergy", "Аллергия"],
    alcohol: ["אלכוהול", "Alcohol", "Алкоголь"],
    quantity: ["כמות", "Quantity", "Количество"],
    cash: ["מזומן", "Cash", "Наличные"],
    late: ["איחור", "Late", "Опоздание"],
    remake: ["הכנה חוזרת", "Remake", "Повтор"],
    complaint: ["תלונה", "Complaint", "Жалоба"],
    payment: ["תשלום נכשל", "Failed payment", "Ошибка оплаты"],
    failedPayment: ["תשלום נכשל", "Failed payment", "Ошибка оплаты"],
  };
  const row = labels[kind];
  if (!row) return kind;
  return ru ? row[2] : he ? row[0] : row[1];
}

type FloorProps = { restaurantId: string; branchId: string; role: string; he: boolean; locale?: string; cashEnabled?: boolean; initialSessionId?: string };

export function FloorPanel(props: FloorProps) {
  if (!["SHIFT_MANAGER", "RESTAURANT_OWNER", "PLATFORM_ADMIN"].includes(props.role)) return null;
  return <ManagerFloor {...props} />;
}

function ManagerFloor({ restaurantId, branchId, role, he, locale = he ? "he" : "en", cashEnabled = false, initialSessionId }: FloorProps) {
  const [serviceRequests, setServiceRequests] = useState<{ id: string; sessionId: string; tableLabel: string; kind: string; note?: string }[]>([]);
  const [tables, setTables] = useState<TableRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<FloorDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [correctionReason, setCorrectionReason] = useState("");
  const [seatId, setSeatId] = useState("");
  const [editing, setEditing] = useState<{ orderId: string; lineId: string; quantity: string; notes: string } | null>(null);
  const [voidQty, setVoidQty] = useState<Record<string, string>>({});

  const [stale, setStale] = useState(true);
  const sequence = useRef(0);
  const lock = useRef(false);
  const refresh = useCallback(async (sessionId: string | null) => {
    const version = ++sequence.current;
    if (!navigator.onLine) { setStale(true); return; }
    const floor = httpsCallable<{ restaurantId: string; branchId: string }, { tables: TableRow[]; serviceRequests?: typeof serviceRequests }>(getFirebaseFunctions(), "getBranchFloor");
    const result = await floor({ restaurantId, branchId });
    if (version !== sequence.current || !navigator.onLine) return;
    setTables(result.data.tables);
    setServiceRequests(result.data.serviceRequests ?? []);
    if (!sessionId) { setStale(false); return; }
    const table = httpsCallable<{ sessionId: string }, FloorDetail>(getFirebaseFunctions(), "getTableFloor");
    const next = (await table({ sessionId })).data;
    if (version !== sequence.current || !navigator.onLine) return;
    setDetail(next);
    setStale(false);
    setError(null);
  }, [restaurantId, branchId]);

  useEffect(() => {
    const load = () => { if (!lock.current) void refresh(selected).catch((cause: unknown) => {
      setStale(true); setError(cause instanceof Error ? cause.message : "Floor unavailable");
    }); };
    const offline = () => { sequence.current++; setStale(true); };
    window.addEventListener("offline", offline);
    window.addEventListener("online", load);
    load();
    const timer = window.setInterval(load, 5000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", load);
    };
  }, [refresh, selected]);

  const initialOpened = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (initialOpened.current === initialSessionId || !initialSessionId || !tables.some(row => row.sessionId === initialSessionId)) return;
    initialOpened.current = initialSessionId;
    if (selected !== initialSessionId) { setSelected(initialSessionId); setStale(true); }
  }, [initialSessionId, tables, selected]);

  useEffect(() => {
    if (detail?.session.sessionId === initialSessionId && selected === initialSessionId) {
      document.getElementById("manager-table-detail")?.scrollIntoView?.({ block: "start" });
    }
  }, [detail?.session.sessionId, initialSessionId, selected]);

  async function run(action: () => Promise<unknown>) {
    if (stale || lock.current || !navigator.onLine) return;
    lock.current = true;
    setBusy(true);
    setError(null);
    try {
      await action();
      await refresh(selected);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Action failed");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const currency = detail?.session.currency ?? "ILS";
  const ru = locale === "ru";
  const ar = locale === "ar";
  const floorCopy = (hebrew: string, english: string, russian: string, arabic: string) => (
    ar ? arabic : ru ? russian : he ? hebrew : english
  );

  return (
    <section className="floor-board">
      {serviceRequests.length > 0 ? <section aria-label={he ? "בקשות שירות" : "Service requests"}>
        <h2>{he ? "בקשות שירות" : "Service requests"}</h2>
        <ul>{serviceRequests.map((request) => <li key={`${request.sessionId}/${request.id}`}>
          {he ? "שולחן" : "Table"} {request.tableLabel} · {he
            ? (({ CUTLERY: "סכו״ם", NAPKINS: "מפיות", WATER: "מים", STAFF: "איש צוות", TAKEAWAY: "קופסה לדרך", HIGH_CHAIR: "כיסא תינוק", BILL: "חשבון", MISSING_ITEM: "פריט חסר", RETURN_DISH: "להחזיר את המנה", OTHER: "אחר" } as Record<string, string>)[request.kind] ?? request.kind)
            : (({ CUTLERY: "Cutlery", NAPKINS: "Napkins", WATER: "Water", STAFF: "Staff", TAKEAWAY: "Takeaway box", HIGH_CHAIR: "High chair", BILL: "Bill", MISSING_ITEM: "Missing item", RETURN_DISH: "Return the dish", OTHER: "Other" } as Record<string, string>)[request.kind] ?? request.kind)}
          {request.note ? ` · ${request.note}` : ""}
          <button type="button" disabled={busy} onClick={() => void run(() =>
            httpsCallable(getFirebaseFunctions(), "completeTableServiceRequest")({
              sessionId: request.sessionId, requestId: request.id,
            }))}>{he ? "סימון כבוצע" : "Mark done"}</button>
        </li>)}</ul>
      </section> : null}
      <header className="floor-head">
        <div>
          <h2>{he ? "רצפה" : "Floor"}</h2>
          <p>{he ? "שולחנות פתוחים. לחצי על שולחן כדי לראות את החשבון, ההזמנה והמטבח." : "Open tables. Choose a table to see the bill, order, and kitchen."}</p>
        </div>
        <button type="button" className="secondary-action" disabled={busy} onClick={() => void refresh(selected).catch((cause: unknown) => { setStale(true); setError(cause instanceof Error ? cause.message : (he ? "הרצפה לא זמינה" : "Floor unavailable")); })}>
          {he ? "רענון" : "Refresh"}
        </button>
      </header>
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      <div className="floor-tables">
        {tables.length === 0 ? <div className="empty"><strong>{he ? "אין שולחנות פתוחים" : "No open tables"}</strong></div> : tables.map((table) => (
          <button
            key={table.sessionId}
            type="button"
            className={selected === table.sessionId ? "floor-table is-selected" : "floor-table"}
            aria-pressed={selected === table.sessionId}
            onClick={() => {
              if (selected === table.sessionId) return;
              setSelected(table.sessionId);
              setStale(true);
              setDetail(null);
              setError(null);

            }}
          >
            <span className="floor-table-id">{he ? "שולחן" : ru ? "Стол" : "Table"} {table.tableLabel}</span>
            {(table.alerts ?? []).length > 0 ? (
              <span className="floor-alerts">
                {(table.alerts ?? []).map((kind) => <span key={kind} className="floor-alert" data-alert={kind}>{alertLabel(kind, he, ru)}</span>)}
              </span>
            ) : null}
            <span className="floor-due">
              <em>{he ? "נשאר" : "Left"}</em>
              <strong>{money(table.outstandingMinor, table.currency, he)}</strong>
            </span>
            <span className="floor-facts">
              <span><em>{he ? "חשבון" : "Bill"}</em> {money(table.grossTotalMinor, table.currency, he)}</span>
              <span><em>{he ? "שולם" : "Paid"}</em> {money(table.paidMinor, table.currency, he)}</span>
              <span><em>{he ? "הזמנות" : "Orders"}</em> {table.openOrderCount}</span>
              <span><em>{he ? "במטבח" : "Kitchen"}</em> {table.activeTaskCount}</span>
            </span>
          </button>
        ))}
      </div>
      {detail && selected && detail.session.sessionId === selected ? (
        <article className="floor-detail" id="manager-table-detail">
          {stale && <p role="alert">{he ? "החשבון אינו מעודכן. הפעולות מושבתות עד לסנכרון." : "Bill is out of date. Actions resume after sync."}</p>}
          <fieldset disabled={stale || busy} style={{display:"contents"}}>
          <header className="floor-detail-head">
            <h3>{he ? "שולחן" : "Table"} {detail.session.tableLabel}</h3>
            <p>
              <span>{he ? "נשאר לתשלום" : "Left to pay"}</span>
              <strong>{money(detail.session.outstandingMinor, currency, he)}</strong>
            </p>
            <p>{he ? "סה״כ" : "Total"} {money(detail.session.grossTotalMinor, currency, he)} · {he ? "שולם" : "Paid"} {money(detail.session.paidMinor, currency, he)} · {he ? "שמור לתשלום" : "Reserved"} {money(detail.session.reservedMinor, currency, he)}</p>
          </header>

          {detail.session.status === "OPEN" && detail.session.sessionId === selected && ["RESTAURANT_OWNER", "SHIFT_MANAGER"].includes(role) ? (
            <StaffOrderEntry key={selected} sessionId={selected} locale={locale} onSubmitted={() => refresh(selected)} />
          ) : null}

          <section className="floor-section">
            <h4>{he ? "הזמנות" : "Orders"}</h4>
            {detail.orders.length === 0 ? <p>{he ? "עדיין אין הזמנה בשולחן הזה." : "This table has no order yet."}</p> : (
              <ul className="floor-lines">
                {detail.orders.map((order) => (
                  <li key={order.orderId}>
                    <span className={`floor-status ${statusTone(order.status)}`}>{statusLabel(order.status, he)}</span>
                    <span>{order.shared ? (he ? "לשולחן" : "For the table") : order.guestName || (he ? "סועד" : "Guest")} · {money(order.subtotalMinor ?? 0, currency, he)}</span>
                    <ul>{order.lines.map(line => <li key={line.lineId}>{line.quantity} × {line.name} · {money(line.unitPriceMinor ?? 0, currency, he)} · {he ? "שולם" : "Paid"} {line.quantityPaid ?? 0} / {line.quantity} {line.quantityCancelled ? ` · ${he ? "בוטל" : "Cancelled"} ${line.quantityCancelled}` : ""}</li>)}</ul>
                    {detail.session.status === "OPEN" && staffCanCorrectSentItems(role) ? order.lines.filter((line) => (line.quantityCancelled ?? 0) < line.quantity).map((line) => (
                      <span key={line.lineId} className="floor-inline-actions">
                        <label>{he ? "כמות לביטול" : ru ? "Количество к отмене" : "Void quantity"}
                          <input type="number" min={1} max={line.quantity - (line.quantityCancelled ?? 0)} value={voidQty[line.lineId] ?? String(line.quantity - (line.quantityCancelled ?? 0))}
                            onChange={(event) => setVoidQty((current) => ({ ...current, [line.lineId]: event.target.value }))} />
                        </label>
                        <button type="button" className="secondary-action" disabled={busy || correctionReason.trim().length < 1} onClick={() => void run(() =>
                          httpsCallable(getFirebaseFunctions(), "adjustSubmittedOrderLine")({
                            sessionId: selected, orderId: order.orderId, lineId: line.lineId, action: "VOID", reason: correctionReason.trim(),
                            quantity: Number(voidQty[line.lineId] ?? line.quantity - (line.quantityCancelled ?? 0)),
                          })
                        )}>{he ? "ביטול פריט" : ru ? "Отменить" : "Void item"}</button>
                        <button type="button" className="secondary-action" disabled={busy || correctionReason.trim().length < 1 || line.comped === true} onClick={() => void run(() =>
                          httpsCallable(getFirebaseFunctions(), "adjustSubmittedOrderLine")({
                            sessionId: selected, orderId: order.orderId, lineId: line.lineId, action: "COMP", reason: correctionReason.trim(),
                          })
                        )}>{he ? "על חשבון הבית" : ru ? "За счёт заведения" : "Comp item"}</button>
                        <button type="button" className="secondary-action" disabled={busy} onClick={() => setEditing({
                          orderId: order.orderId, lineId: line.lineId, quantity: String(line.quantity), notes: line.notes ?? "",
                        })}>{he ? "עריכת פריט" : ru ? "Изменить" : "Edit item"}</button>
                        {editing?.lineId === line.lineId && editing.orderId === order.orderId ? (
                          <span className="floor-inline-actions">
                            <label>{he ? "כמות" : "Quantity"}
                              <input type="number" min={1} max={line.quantity} value={editing.quantity} onChange={(event) => setEditing({ ...editing, quantity: event.target.value })} />
                            </label>
                            <label>{he ? "הערות" : "Notes"}
                              <input value={editing.notes} maxLength={240} onChange={(event) => setEditing({ ...editing, notes: event.target.value })} />
                            </label>
                            <button type="button" className="secondary-action" disabled={busy || correctionReason.trim().length < 1} onClick={() => void run(async () => {
                              await httpsCallable(getFirebaseFunctions(), "adjustSubmittedOrderLine")({
                                sessionId: selected, orderId: order.orderId, lineId: line.lineId, action: "EDIT",
                                reason: correctionReason.trim(), notes: editing.notes, quantity: Number(editing.quantity),
                              });
                              setEditing(null);
                            })}>{he ? "שמירת עריכה" : "Save edit"}</button>
                          </span>
                        ) : null}
                      </span>
                    )) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="floor-section">
            <h4>{he ? "מטבח" : "Kitchen"}</h4>
            {detail.tasks.length === 0 ? <p>{he ? "אין מנות במטבח." : "Nothing is in the kitchen."}</p> : (
              <ul className="floor-lines">
                {detail.tasks.map((task) => (
                  <li key={task.taskId}>
                    <span className={`floor-status ${statusTone(task.status)}`}>{task.remake ? (he ? "הכנה חוזרת" : ru ? "Повтор" : "Remake") : statusLabel(task.status, he)}</span>
                    <span>
                      {task.guestName ? <strong>{task.guestName}: </strong> : null}
                      <strong>{task.quantity} × {task.name}</strong><small>{task.stationName}</small>
                    </span>
                    {task.approvalPending && staffCanDecideApproval(role, task) ? (
                      <span className="floor-inline-actions">
                        {task.alcoholApproval ? <strong>{floorCopy("אלכוהול", "Alcohol", "Алкоголь", "كحول")}</strong> : null}
                        {task.quantityApproval ? <strong>{floorCopy("כמות", "Quantity", "Количество", "الكمية")}</strong> : null}
                        {task.allergyFlag ? (
                          <strong className="floor-allergy-label">
                            {floorCopy("אלרגיה", "Allergy", "Аллергия", "حساسية")}
                            {task.guestAllergens?.length ? ` (${allergenList(locale, task.guestAllergens)})` : ""}
                      {task.allergyText ? ` (${unverifiedAllergy(locale, task.allergyText)})` : ""}
                          </strong>
                        ) : null}
                        <button type="button" className="secondary-action" disabled={busy || (task.hasAllergyDisclosure === true && !task.allergyText)} onClick={() => void run(() =>
                          httpsCallable(getFirebaseFunctions(), "approveTableOrderLine")({ sessionId: selected, taskId: task.taskId, decision: "APPROVE" })
                        )}>{floorCopy("אישור מנהל", "Approve item", "Подтвердить позицию", "موافقة")}</button>
                        <input
                          className="floor-reject-reason"
                          value={rejectReasons[task.taskId] ?? ""}
                          maxLength={200}
                          aria-label={floorCopy("סיבת דחייה", "Rejection reason", "Причина отказа", "سبب الرفض")}
                          placeholder={floorCopy("סיבת דחייה", "Rejection reason", "Причина отказа", "سبب الرفض")}
                          onChange={(event) => setRejectReasons((current) => ({ ...current, [task.taskId]: event.target.value }))}
                        />
                        <button type="button" className="secondary-action" disabled={busy || !(rejectReasons[task.taskId] ?? "").trim()} onClick={() => void run(() =>
                          httpsCallable(getFirebaseFunctions(), "approveTableOrderLine")({
                            sessionId: selected,
                            taskId: task.taskId,
                            decision: "REJECT",
                            reason: (rejectReasons[task.taskId] ?? "").trim(),
                          })
                        )}>{floorCopy("דחייה", "Reject item", "Отклонить", "رفض")}</button>
                      </span>
                    ) : null}
                    {task.status !== "HELD" && task.status !== "SERVED" && task.status !== "CANCELLED" ? (
                      <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "advancePreparationTask")({ taskId: task.taskId, status: "SERVED" }))}>{he ? "סמן כהוגש" : "Mark served"}</button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="floor-section">
            <h4>{he ? "תשלום" : "Payment"}</h4>
            {detail.accounts.length === 0 && detail.payments.length === 0 && detail.requests.length === 0 ? (
              <p>{he ? "עדיין אין תשלום רשום." : "No payment has been recorded yet."}</p>
            ) : null}
            <ul className="floor-lines">
              {detail.accounts.map((account) => (
                <li key={account.accountId}>
                  <span className={`floor-status ${statusTone(account.status)}`}>{statusLabel(account.status, he)}</span>
                  <span>{money(account.billAmountMinor, currency, he)} · {account.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")}</span>
                  <span className="floor-inline-actions">
                    {account.status === "RESERVED" && account.providerId === "payplus" && <span role="status">{he ? "ממתין לאימות PayPlus" : "Awaiting PayPlus verification"}</span>}
                    {account.status === "RESERVED" && account.providerId !== "payplus" ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "cancelItemPaymentAccount")({ accountId: account.accountId }))}>{he ? "ביטול" : "Cancel"}</button> : null}
                    {account.status === "PAID" ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "closeItemPaymentAccount")({ accountId: account.accountId }))}>{he ? "סגירת חשבון מנות" : "Close item account"}</button> : null}
                  </span>
                </li>
              ))}
              {detail.payments.map((payment) => (
                <li key={payment.paymentId}>
                  <span className="floor-status is-done">{payment.method === "CASH" || payment.method === "DEMO_CARD" || payment.method === "PAYPLUS_CARD"
                    ? statusLabel(payment.method, he) : he ? "תשלום קודם" : ru ? "Прошлый платёж" : "Previous payment"}</span>
                  <span>{he ? "חשבון" : "Bill"} {money(payment.billAmountMinor, currency, he)} · {detail.participants?.find(p => p.participantId === payment.participantAuthUid)?.displayName ?? ""}</span>
                  {payment.coverage?.length ? <ul>{payment.coverage.map((row, index) => <li key={index}>{detail.participants?.find(p => p.participantId === row.participantId)?.displayName ?? (he ? "לשולחן" : "Table")} · {row.quantity} × {row.name}</li>)}</ul> : null}
                </li>
              ))}
              {detail.requests.map((request) => (
                <li key={request.intentId}>
                  <span className="floor-status is-wait">{he ? "בקשת תשלום" : "Payment request"}</span>
                  <span>{money(request.billAmountMinor, currency, he)}</span>
                  {cashEnabled && <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({ sessionId: selected, idempotencyKey: crypto.randomUUID(), method: "CASH", intentId: request.intentId, billAmountMinor: request.billAmountMinor }))}>{he ? "רישום מזומן" : ru ? "Записать наличные" : "Record cash"}</button>}
                </li>
              ))}
            </ul>
            {cashEnabled && <form className="floor-pay" onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void run(() => httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({
                sessionId: selected,
                idempotencyKey: crypto.randomUUID(),
                method: "CASH",
                billAmountMinor: Math.round(Number(data.get("amount") ?? 0) * 100),
              }));
            }}>
              <label>{he ? "סכום לחשבון" : "Bill amount"}<input name="amount" type="number" min="0.01" step="0.01" required /></label>
              <button type="submit" className="primary-action" disabled={busy}>{he ? "רישום מזומן" : ru ? "Записать наличные" : "Record cash"}</button>
            </form>}
          </section>

          {(detail.complaints ?? []).length > 0 || (detail.remakes ?? []).length > 0 ? (
            <section className="floor-section">
              <h4>{he ? "תלונות והכנה חוזרת" : ru ? "Жалобы и повторы" : "Complaints and remakes"}</h4>
              <ul className="floor-lines">
                {(detail.complaints ?? []).map((complaint) => (
                  <li key={complaint.requestId}>{complaint.kind} · {complaint.note}</li>
                ))}
                {(detail.remakes ?? []).filter((remake) => !remake.charge).map((remake) => (
                  <li key={remake.remakeId}>
                    <span>{remake.guestName ? `${remake.guestName}: ` : ""}{remake.name}{remake.reason ? ` · ${remake.reason}` : ""}</span>
                    {staffCanCorrectSentItems(role) ? (
                      <span className="floor-inline-actions">
                        {(["ONCE", "TWICE", "NONE"] as const).map((charge) => (
                          <button key={charge} type="button" className="secondary-action" disabled={busy || correctionReason.trim().length < 1} onClick={() => void run(() =>
                            httpsCallable(getFirebaseFunctions(), "priceRemake")({
                              sessionId: selected, remakeId: remake.remakeId, charge, reason: correctionReason.trim(),
                            })
                          )}>{charge === "ONCE" ? (he ? "חיוב פעם אחת" : "Charge once") : charge === "TWICE" ? (he ? "חיוב פעמיים" : "Charge twice") : (he ? "ללא חיוב" : "No charge")}</button>
                        ))}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {detail.session.status === "OPEN" && (staffCanCorrectSentItems(role) || staffCanCloseUnpaidSeat(role)) ? (
            <section className="floor-section">
              <h4>{he ? "תיקון מנהל" : ru ? "Исправление менеджера" : "Manager correction"}</h4>
              <label>{he ? "סיבה" : ru ? "Причина" : "Reason"}
                <input className="floor-reject-reason" value={correctionReason} maxLength={200} onChange={(event) => setCorrectionReason(event.target.value)} />
              </label>
              {staffCanCloseUnpaidSeat(role) ? (
                <form className="floor-pay" onSubmit={(event) => {
                  event.preventDefault();
                  void run(() => httpsCallable(getFirebaseFunctions(), "closeUnpaidSeat")({
                    sessionId: selected, participantId: seatId, reason: correctionReason.trim(),
                  }));
                }}>
                  <label>{he ? "סועד" : "Guest"}
                    <select value={seatId} onChange={(event) => setSeatId(event.target.value)} required>
                      <option value="">{he ? "בחירת סועד" : "Choose guest"}</option>
                      {(detail.participants ?? []).filter((person) => !person.unpaidClosed).map((person) => (
                        <option key={person.participantId} value={person.participantId}>{person.displayName || person.participantId}</option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" className="secondary-action" disabled={busy || correctionReason.trim().length < 1 || !seatId}>{he ? "סגירת מקום שלא שולם" : "Close unpaid seat"}</button>
                </form>
              ) : null}
            </section>
          ) : null}

          <section className="floor-section floor-close">
            <h4>{he ? "סגירת ביקור" : "Close table session"}</h4>
            <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "closeTableSession")({ sessionId: selected, mode: "NORMAL" }))}>{he ? "סגירת ביקור השולחן" : "Close table session"}</button>
            {role === "SHIFT_MANAGER" || role === "PLATFORM_ADMIN" ? (
              <form className="floor-pay" onSubmit={(event) => {
                event.preventDefault();
                void run(() => httpsCallable(getFirebaseFunctions(), "closeTableSession")({ sessionId: selected, mode: "EXCEPTIONAL", reason }));
              }}>
                <label>{he ? "סיבה לחוב" : "Reason for the balance"}
                  <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder={he ? "למה נשאר חוב" : "Why a balance remains"} />
                </label>
                <button type="submit" className="secondary-action" disabled={busy || reason.trim().length < 3}>{he ? "סגירה עם חוב" : "Close with balance"}</button>
              </form>
            ) : null}
          </section>
        </fieldset>
        </article>
      ) : null}
    </section>
  );
}
