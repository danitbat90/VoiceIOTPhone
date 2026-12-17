import { httpsCallable } from "firebase/functions";
import { useEffect, useState } from "react";
import { allergenList, unverifiedAllergy } from "./allergenNames";
import { staffCanDecideApproval } from "./approvalQueue";
import { getFirebaseFunctions } from "./firebase";
import { StaffOrderEntry } from "./StaffOrderEntry";

interface TableRow {
  sessionId: string;
  tableLabel: string;
  grossTotalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  tipTotalMinor: number;
  paymentsWithTipsCount: number;
  openOrderCount: number;
  activeTaskCount: number;
  currency: string;
  alerts?: string[];
}

interface FloorDetail {
  session: TableRow & { status: string; reservedMinor: number; sharedPayableMinor: number };
  orders: Array<{ orderId: string; status: string; lines: Array<{ name: string; quantity: number }> }>;
  tasks: Array<{ taskId: string; approvalPending?: boolean; allergyFlag?: boolean; alcoholApproval?: boolean; quantityApproval?: boolean; guestAllergens?: string[]; allergyText?: string; guestName?: string; name: string; quantity: number; status: string; stationName: string }>;
  accounts: Array<{ accountId: string; status: string; billAmountMinor: number; lines: Array<{ name: string; quantity: number }> }>;
  payments: Array<{ paymentId: string; method: string; billAmountMinor: number; tipAmountMinor: number; totalCollectedMinor: number }>;
  requests: Array<{ intentId: string; billAmountMinor: number; tipAmountMinor: number }>;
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
    EXTERNAL_CARD_TERMINAL: ["מסוף", "Terminal"],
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
  };
  const row = labels[kind];
  if (!row) return kind;
  return ru ? row[2] : he ? row[0] : row[1];
}

export function FloorPanel({ restaurantId, branchId, role, he, locale = he ? "he" : "en" }: { restaurantId: string; branchId: string; role: string; he: boolean; locale?: string }) {
  const [serviceRequests, setServiceRequests] = useState<{ id: string; sessionId: string; tableLabel: string; kind: string; note?: string }[]>([]);
  const [tables, setTables] = useState<TableRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<FloorDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});

  async function refresh(sessionId = selected) {
    const floor = httpsCallable<{ restaurantId: string; branchId: string }, { tables: TableRow[]; serviceRequests?: typeof serviceRequests }>(getFirebaseFunctions(), "getBranchFloor");
    const result = await floor({ restaurantId, branchId });
    setTables(result.data.tables);
    setServiceRequests(result.data.serviceRequests ?? []);
    if (!sessionId) return;
    const table = httpsCallable<{ sessionId: string }, FloorDetail>(getFirebaseFunctions(), "getTableFloor");
    setDetail((await table({ sessionId })).data);
  }

  useEffect(() => {
    const load = () => void refresh(null).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Floor unavailable"));
    load();
    const timer = window.setInterval(load, 5000);
    return () => window.clearInterval(timer);
  }, [restaurantId, branchId]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Action failed");
    } finally {
      setBusy(false);
    }
  }

  const currency = detail?.session.currency ?? "ILS";
  const ru = locale === "ru";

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
        <button type="button" className="secondary-action" disabled={busy} onClick={() => void refresh().catch((cause: unknown) => setError(cause instanceof Error ? cause.message : (he ? "הרצפה לא זמינה" : "Floor unavailable")))}>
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
            onClick={() => { setSelected(table.sessionId); void refresh(table.sessionId); }}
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
              <span><em>{he ? "טיפ" : "Tips"}</em> {money(table.tipTotalMinor, table.currency, he)}</span>
              <span><em>{he ? "הזמנות" : "Orders"}</em> {table.openOrderCount}</span>
              <span><em>{he ? "במטבח" : "Kitchen"}</em> {table.activeTaskCount}</span>
            </span>
          </button>
        ))}
      </div>
      {detail && selected ? (
        <article className="floor-detail">
          <header className="floor-detail-head">
            <h3>{he ? "שולחן" : "Table"} {detail.session.tableLabel}</h3>
            <p>
              <span>{he ? "נשאר לתשלום" : "Left to pay"}</span>
              <strong>{money(detail.session.outstandingMinor, currency, he)}</strong>
            </p>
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
                    <span>{order.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")}</span>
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
                    <span className={`floor-status ${statusTone(task.status)}`}>{statusLabel(task.status, he)}</span>
                    <span>
                      {task.guestName ? <strong>{task.guestName}: </strong> : null}
                      <strong>{task.quantity} × {task.name}</strong><small>{task.stationName}</small>
                    </span>
                    {task.approvalPending && staffCanDecideApproval(role, task) ? (
                      <span className="floor-inline-actions">
                        {task.alcoholApproval ? <strong>{he ? "אלכוהול" : ru ? "Алкоголь" : "Alcohol"}</strong> : null}
                        {task.quantityApproval ? <strong>{he ? "כמות" : ru ? "Количество" : "Quantity"}</strong> : null}
                        {task.allergyFlag ? (
                          <strong className="floor-allergy-label">
                            {he ? "אלרגיה" : "Allergy"}
                            {task.guestAllergens?.length ? ` (${allergenList(locale, task.guestAllergens)})` : ""}
                      {task.allergyText ? ` (${unverifiedAllergy(locale, task.allergyText)})` : ""}
                          </strong>
                        ) : null}
                        <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() =>
                          httpsCallable(getFirebaseFunctions(), "approveTableOrderLine")({ sessionId: selected, taskId: task.taskId, decision: "APPROVE" })
                        )}>{role === "WAITER" ? (he ? "אישור" : ru ? "Подтвердить" : "Approve") : (he ? "אישור מנהל" : "Approve item")}</button>
                        <input
                          className="floor-reject-reason"
                          value={rejectReasons[task.taskId] ?? ""}
                          maxLength={200}
                          aria-label={he ? "סיבת דחייה" : "Rejection reason"}
                          placeholder={he ? "סיבת דחייה" : "Rejection reason"}
                          onChange={(event) => setRejectReasons((current) => ({ ...current, [task.taskId]: event.target.value }))}
                        />
                        <button type="button" className="secondary-action" disabled={busy || !(rejectReasons[task.taskId] ?? "").trim()} onClick={() => void run(() =>
                          httpsCallable(getFirebaseFunctions(), "approveTableOrderLine")({
                            sessionId: selected,
                            taskId: task.taskId,
                            decision: "REJECT",
                            reason: (rejectReasons[task.taskId] ?? "").trim(),
                          })
                        )}>{he ? "דחייה" : "Reject item"}</button>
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
                    {account.status === "RESERVED" ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({ sessionId: selected, idempotencyKey: crypto.randomUUID(), method: "EXTERNAL_CARD_TERMINAL", accountId: account.accountId, billAmountMinor: account.billAmountMinor, tipAmountMinor: 0 }))}>{he ? "מסוף" : "Terminal"}</button> : null}
                    {account.status === "RESERVED" ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "cancelItemPaymentAccount")({ accountId: account.accountId }))}>{he ? "ביטול" : "Cancel"}</button> : null}
                    {account.status === "PAID" ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "closeItemPaymentAccount")({ accountId: account.accountId }))}>{he ? "סגירת חשבון מנות" : "Close item account"}</button> : null}
                  </span>
                </li>
              ))}
              {detail.payments.map((payment) => (
                <li key={payment.paymentId}>
                  <span className="floor-status is-done">{statusLabel(payment.method, he)}</span>
                  <span>{he ? "חשבון" : "Bill"} {money(payment.billAmountMinor, currency, he)} · {he ? "טיפ" : "Tip"} {money(payment.tipAmountMinor, currency, he)}</span>
                </li>
              ))}
              {detail.requests.map((request) => (
                <li key={request.intentId}>
                  <span className="floor-status is-wait">{he ? "בקשת תשלום" : "Payment request"}</span>
                  <span>{money(request.billAmountMinor, currency, he)}</span>
                  <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({ sessionId: selected, idempotencyKey: crypto.randomUUID(), method: "CASH", intentId: request.intentId, billAmountMinor: request.billAmountMinor, tipAmountMinor: request.tipAmountMinor }))}>{he ? "רישום מזומן" : "Record cash"}</button>
                </li>
              ))}
            </ul>
            <form className="floor-pay" onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void run(() => httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({
                sessionId: selected,
                idempotencyKey: crypto.randomUUID(),
                method: String(data.get("method") ?? "CASH"),
                billAmountMinor: Math.round(Number(data.get("amount") ?? 0) * 100),
                tipAmountMinor: Math.round(Number(data.get("tip") ?? 0) * 100),
              }));
            }}>
              <label>{he ? "סכום לחשבון" : "Bill amount"}<input name="amount" type="number" min="0" step="0.01" required /></label>
              <label>{he ? "טיפ" : "Tip"}<input name="tip" type="number" min="0" step="0.01" defaultValue="0" /></label>
              <label>{he ? "אמצעי" : "Method"}
                <select name="method">
                  <option value="CASH">{he ? "מזומן" : "Cash"}</option>
                  <option value="EXTERNAL_CARD_TERMINAL">{he ? "מסוף המסעדה" : "Restaurant terminal"}</option>
                </select>
              </label>
              <button type="submit" className="primary-action" disabled={busy}>{he ? "רישום תשלום" : "Record payment"}</button>
            </form>
          </section>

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
        </article>
      ) : null}
    </section>
  );
}
