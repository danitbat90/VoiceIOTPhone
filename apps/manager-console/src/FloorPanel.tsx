import { money, RemakeChargeOptions } from "./RemakeChargeOptions";
import type { RemakePricing } from "./approvalQueue";
import { statusLabel } from "./floorStatus";
import { httpsCallable } from "firebase/functions";
import { useCallback, useEffect, useRef, useState } from "react";
import { allergenList, unverifiedAllergy } from "./allergenNames";
import { staffCanCloseUnpaidSeat, staffCanCorrectSentItems, staffCanDecideApproval, staffCanRecoverExceptionalClosure } from "./approvalQueue";
import { getFirebaseFunctions } from "./firebase";
import { FloorCashForm, type CashItem } from "./FloorCashForm";
import { pendingAttempt, sendAttempt } from "./floorRetry";

type CorrectionRequest = {
  sessionId: string; orderId: string; lineId: string; action: "EDIT" | "VOID" | "COMP"; reason: string; quantity?: number; notes?: string;
};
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

interface StuckTable {
  sessionId: string;
  tableLabel: string;
  outstandingMinor: number;
  activeTaskCount: number;
  reason: string;
  currency: string;
}

export interface FloorDetail {
  cashItems?: CashItem[];
  cashItemsCoverAll?: boolean;
  session: TableRow & { status: string; reservedMinor: number; sharedPayableMinor: number };
  orders: Array<{ orderId: string; status: string; guestId?: string | null; guestName?: string | null; shared?: boolean; subtotalMinor?: number; lines: Array<{ lineId: string; name: string; quantity: number; quantityCancelled?: number; quantityPaid?: number; quantityReserved?: number; unitPriceMinor?: number; notes?: string; comped?: boolean }> }>;
  tasks: Array<{ taskId: string; orderId?: string; orderComponentId?: string; readyBatchId?: string | null; preparationVersion?: number; approvalPending?: boolean; allergyFlag?: boolean; hasAllergyDisclosure?: boolean; alcoholApproval?: boolean; quantityApproval?: boolean; guestAllergens?: string[]; allergyText?: string; guestName?: string; name: string; quantity: number; status: string; stationName: string; remake?: boolean; pinned?: boolean }>;
  participants?: Array<{ participantId: string; displayName: string; unpaidClosed?: boolean; unpaidMinor?: number; unpaidBalanceMinor?: number }>;
  remakes?: Array<RemakePricing & { remakeId: string; name: string; guestName?: string | null; reason?: string | null; charge?: string | null; status: string }>;
  complaints?: Array<{ requestId: string; kind: string; note: string; status: string; remakeRequested?: boolean }>;
  accounts: Array<{ accountId: string; status: string; providerId?: string | null; billAmountMinor: number; lines: Array<{ name: string; quantity: number }> }>;
  payments: Array<{
    paymentId: string;
    itemPaymentAccountId?: string | null;
    method: string;
    recordingSource?: string;
    billAmountMinor: number;
    totalCollectedMinor: number;
    participantAuthUid?: string | null;
    coverage?: Array<{participantId: string | null; name: string; quantity: number}>;
  }>;
  requests: Array<{ intentId: string; billAmountMinor: number }>;
}

function floorUnavailable(locale: string, he: boolean): string {
  if (locale === "ar") return "الصالة غير متاحة";
  if (locale === "ru") return "Зал недоступен";
  if (he || locale === "he") return "הרצפה לא זמינה";
  return "Floor unavailable";
}

function floorActionFailed(locale: string, he: boolean): string {
  if (locale === "ar") return "فشل الإجراء";
  if (locale === "ru") return "Не удалось выполнить действие";
  if (he || locale === "he") return "הפעולה נכשלה";
  return "Action failed";
}

function statusTone(status: string): string {
  if (status === "READY" || status === "SERVED" || status === "PAID") return "is-done";
  if (status === "CANCELLED") return "is-muted";
  if (status === "IN_PROGRESS") return "is-active";
  return "is-wait";
}

function alertLabel(kind: string, locale: string): string {
  const labels: Record<string, [string, string, string, string]> = {
    allergy: ["אלרגיה", "Allergy", "Аллергия", "حساسية"],
    alcohol: ["אלכוהול", "Alcohol", "Алкоголь", "كحول"],
    quantity: ["כמות", "Quantity", "Количество", "الكمية"],
    cash: ["מזומן", "Cash", "Наличные", "نقداً"],
    late: ["איחור", "Late", "Опоздание", "تأخير"],
    kitchenLate: ["איחור במטבח", "Kitchen late", "Задержка на кухне", "تأخير في المطبخ"],
    barLate: ["איחור בבר", "Bar late", "Задержка в баре", "تأخير في البار"],
    remake: ["הכנה חוזרת", "Remake", "Повтор", "إعادة تحضير"],
    complaint: ["תלונה", "Complaint", "Жалоба", "شكوى"],
    payment: ["בעיית תשלום", "Payment issue", "Проблема с оплатой", "مشكلة في الدفع"],
    failedPayment: ["תשלום נכשל", "Failed payment", "Ошибка оплаты", "فشل الدفع"],
  };
  const row = labels[kind];
  if (!row) return kind;
  if (locale === "he") return row[0];
  if (locale === "ru") return row[2];
  if (locale === "ar") return row[3];
  return row[1];
}

function complaintKindLabel(kind: string, locale: string): string {
  const he: Record<string, string> = {
    MISSING_ITEM: "פריט חסר", RETURN_DISH: "להחזיר את המנה", COLD: "קר", WRONG: "לא נכון", OTHER: "אחר",
  };
  const en: Record<string, string> = {
    MISSING_ITEM: "Missing item", RETURN_DISH: "Return the dish", COLD: "Cold", WRONG: "Wrong dish", OTHER: "Other",
  };
  const ru: Record<string, string> = {
    MISSING_ITEM: "Не хватает блюда", RETURN_DISH: "Возврат блюда", COLD: "Холодное", WRONG: "Не то блюдо", OTHER: "Другое",
  };
  const ar: Record<string, string> = {
    MISSING_ITEM: "صنف ناقص", RETURN_DISH: "إرجاع الطبق", COLD: "بارد", WRONG: "طبق خاطئ", OTHER: "أخرى",
  };
  const table = locale === "he" ? he : locale === "ar" ? ar : locale === "ru" ? ru : en;
  return table[kind] ?? kind;
}

function serviceKindLabel(kind: string, locale: string): string {
  const he: Record<string, string> = {
    CUTLERY: "סכו״ם", NAPKINS: "מפיות", WATER: "מים", STAFF: "איש צוות", TAKEAWAY: "קופסה לדרך",
    HIGH_CHAIR: "כיסא תינוק", BILL: "חשבון", MISSING_ITEM: "פריט חסר", RETURN_DISH: "להחזיר את המנה", OTHER: "אחר",
  };
  const en: Record<string, string> = {
    CUTLERY: "Cutlery", NAPKINS: "Napkins", WATER: "Water", STAFF: "Staff", TAKEAWAY: "Takeaway box",
    HIGH_CHAIR: "High chair", BILL: "Bill", MISSING_ITEM: "Missing item", RETURN_DISH: "Return the dish", OTHER: "Other",
  };
  const ar: Record<string, string> = {
    CUTLERY: "أدوات مائدة", NAPKINS: "مناديل", WATER: "ماء", STAFF: "موظف", TAKEAWAY: "علبة للخارج",
    HIGH_CHAIR: "كرسي أطفال", BILL: "الحساب", MISSING_ITEM: "صنف ناقص", RETURN_DISH: "إرجاع الطبق", OTHER: "أخرى",
  };
  const ru: Record<string, string> = {
    CUTLERY: "Приборы", NAPKINS: "Салфетки", WATER: "Вода", STAFF: "Сотрудник", TAKEAWAY: "Контейнер с собой",
    HIGH_CHAIR: "Детский стул", BILL: "Счёт", MISSING_ITEM: "Не хватает блюда", RETURN_DISH: "Вернуть блюдо", OTHER: "Другое",
  };
  const table = locale === "he" ? he : locale === "ar" ? ar : locale === "ru" ? ru : en;
  return table[kind] ?? kind;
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
  const [stuck, setStuck] = useState<StuckTable[]>([]);
  const [recoveryReasons, setRecoveryReasons] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [correctionReason, setCorrectionReason] = useState("");
  const [seatId, setSeatId] = useState("");
  const [dialog, setDialog] = useState<CorrectionTarget | null>(null);
  const seat = detail?.participants?.find(person => person.participantId === seatId && !person.unpaidClosed);


  const [stale, setStale] = useState(true);
  useEffect(() => { setDialog(null); }, [selected, stale]);
  const sequence = useRef(0);
  const lock = useRef(false);
  const refresh = useCallback(async (sessionId: string | null) => {
    const version = ++sequence.current;
    if (!navigator.onLine) { setStale(true); return; }
    const floor = httpsCallable<{ restaurantId: string; branchId: string }, { tables: TableRow[]; stuckTables?: StuckTable[]; serviceRequests?: typeof serviceRequests }>(getFirebaseFunctions(), "getBranchFloor");
    const result = await floor({ restaurantId, branchId });
    if (version !== sequence.current || !navigator.onLine) return;
    setTables(result.data.tables);
    setStuck(result.data.stuckTables ?? []);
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
      setStale(true); setError(cause instanceof Error ? cause.message : floorUnavailable(locale, he));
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
  }, [refresh, selected, locale, he]);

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
      setError(cause instanceof Error ? cause.message : floorActionFailed(locale, he));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function markServed(task: FloorDetail["tasks"][number]) {
    if (!detail || detail.session.sessionId !== selected) return;
    const batchId = task.readyBatchId;
    const payload = batchId ? {
      action: "SERVED", sessionId: detail.session.sessionId, batchId,
      tasks: detail.tasks.filter(row => row.readyBatchId === batchId && row.status === "READY")
        .map(row => ({ taskId: row.taskId, version: row.preparationVersion ?? 0 })),
    } : { taskId: task.taskId, status: "SERVED" };
    void run(() => httpsCallable(getFirebaseFunctions(), "advancePreparationTask")(payload));
  }

  const correctionScope = `correction:${selected ?? ""}`;
  const pendingCorrection = selected ? pendingAttempt<CorrectionRequest>(correctionScope) : null;
  function correct(request: CorrectionRequest) {
    void run(async () => {
      await sendAttempt(correctionScope, request, (body) => httpsCallable(getFirebaseFunctions(), "adjustSubmittedOrderLine")(body));
    });
  }

  const currency = detail?.session.currency ?? "ILS";
  const ru = locale === "ru";
  const ar = locale === "ar";
  const floorCopy = (hebrew: string, english: string, russian: string, arabic: string) => (
    ar ? arabic : ru ? russian : he ? hebrew : english
  );

  const labels = {
    VOID: floorCopy("ביטול פריט", "Void item", "Отменить", "إلغاء الصنف"),
    COMP: floorCopy("על חשבון הבית", "Comp item", "За счёт заведения", "على حساب المطعم"),
    EDIT: floorCopy("עריכת פריט", "Edit item", "Изменить", "تعديل الصنف"),
    SEAT: floorCopy("סגירת מקום שלא שולם", "Close unpaid seat", "Закрыть неоплаченное место", "إغلاق مقعد غير مدفوع"),
  };
  return (
    <section className="floor-board">
      {serviceRequests.length > 0 ? <section aria-label={floorCopy("בקשות שירות", "Service requests", "Запросы обслуживания", "طلبات الخدمة")}>
        <h2>{floorCopy("בקשות שירות", "Service requests", "Запросы обслуживания", "طلبات الخدمة")}</h2>
        <ul>{serviceRequests.map((request) => <li key={`${request.sessionId}/${request.id}`}>
          {floorCopy("שולחן", "Table", "Стол", "طاولة")} {request.tableLabel} · {serviceKindLabel(request.kind, locale)}
          {request.note ? ` · ${request.note}` : ""}
          <button type="button" disabled={busy} onClick={() => void run(() =>
            httpsCallable(getFirebaseFunctions(), "completeTableServiceRequest")({
              sessionId: request.sessionId, requestId: request.id,
            }))}>{floorCopy("סימון כבוצע", "Mark done", "Отметить выполненным", "تعليم كمنجز")}</button>
        </li>)}</ul>
      </section> : null}
      <header className="floor-head">
        <div>
          <h2>{floorCopy("רצפה", "Floor", "Зал", "الصالة")}</h2>
          <p>{floorCopy("שולחנות פתוחים. לחצי על שולחן כדי לראות את החשבון, ההזמנה והמטבח.", "Open tables. Choose a table to see the bill, order, and kitchen.", "Открытые столы. Выберите стол, чтобы увидеть счёт, заказ и кухню.", "الطاولات المفتوحة. اختاروا طاولة لرؤية الحساب والطلب والمطبخ.")}</p>
        </div>
        <button type="button" className="secondary-action" disabled={busy} onClick={() => void refresh(selected).catch((cause: unknown) => { setStale(true); setError(cause instanceof Error ? cause.message : floorCopy("הרצפה לא זמינה", "Floor unavailable", "Зал недоступен", "الصالة غير متاحة")); })}>
          {floorCopy("רענון", "Refresh", "Обновить", "تحديث")}
        </button>
      </header>
      {error ? <p className="login-error" role="alert">{error}</p> : null}
      {stuck.length > 0 && staffCanRecoverExceptionalClosure(role) ? (
        <section className="floor-section" aria-label={floorCopy("שולחנות תקועים", "Stuck tables", "Заблокированные столы", "طاولات عالقة")}>
          <h4>{floorCopy("שולחנות תקועים", "Stuck tables", "Заблокированные столы", "طاولات عالقة")}</h4>
          <ul className="floor-lines">
            {stuck.map((table) => {
              const reason = recoveryReasons[table.sessionId] ?? "";
              return (
                <li key={table.sessionId}>
                  <span>{floorCopy("שולחן", "Table", "Стол", "طاولة")} {table.tableLabel} · {floorCopy("חוב", "Balance", "Долг", "الرصيد")} {money(table.outstandingMinor, table.currency, locale)}
                    {table.reason ? ` · ${table.reason}` : ""} · {floorCopy("משימות פתוחות", "Open tasks", "Открытые задачи", "مهام مفتوحة")} {table.activeTaskCount}</span>
                  <p>{floorCopy("הטיפול ימחק את החוב של כל סועד שלא שילם, יסגור את המשימות הפתוחות וישמור את ההיסטוריה.", "Resolving writes off each unpaid guest's balance, closes the open tasks and keeps the history.", "Разрешение спишет долг каждого неоплатившего гостя, закроет открытые задачи и сохранит историю.", "تؤدي المعالجة إلى شطب رصيد كل ضيف لم يدفع وإغلاق المهام المفتوحة مع حفظ السجل.")}</p>
                  <form className="floor-pay" onSubmit={(event) => {
                    event.preventDefault();
                    void run(() => httpsCallable(getFirebaseFunctions(), "closeTableSession")({ sessionId: table.sessionId, mode: "RECOVER_EXCEPTIONAL", reason: reason.trim() }));
                  }}>
                    <label>{floorCopy("סיבה", "Reason", "Причина", "السبب")}
                      <input value={reason} maxLength={200} onChange={(event) => setRecoveryReasons((current) => ({ ...current, [table.sessionId]: event.target.value }))} />
                    </label>
                    <button type="submit" className="secondary-action" disabled={busy || stale || reason.trim().length < 3}>{floorCopy("טיפול בשולחן", "Resolve table", "Разрешить стол", "معالجة الطاولة")}</button>
                  </form>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      <div className="floor-tables">
        {tables.length === 0 ? <div className="empty"><strong>{floorCopy("אין שולחנות פתוחים", "No open tables", "Нет открытых столов", "لا توجد طاولات مفتوحة")}</strong></div> : tables.map((table) => (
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
            <span className="floor-table-id">{floorCopy("שולחן", "Table", "Стол", "طاولة")} {table.tableLabel}</span>
            {(table.alerts ?? []).length > 0 ? (
              <span className="floor-alerts">
                {(table.alerts ?? []).map((kind) => <span key={kind} className="floor-alert" data-alert={kind}>{alertLabel(kind, locale)}</span>)}
              </span>
            ) : null}
            <span className="floor-due">
              <em>{floorCopy("נשאר", "Left", "Осталось", "المتبقي")}</em>
              <strong>{money(table.outstandingMinor, table.currency, locale)}</strong>
            </span>
            <span className="floor-facts">
              <span><em>{floorCopy("חשבון", "Bill", "Счёт", "الحساب")}</em> {money(table.grossTotalMinor, table.currency, locale)}</span>
              <span><em>{floorCopy("שולם", "Paid", "Оплачено", "مدفوع")}</em> {money(table.paidMinor, table.currency, locale)}</span>
              <span><em>{floorCopy("הזמנות", "Orders", "Заказы", "الطلبات")}</em> {table.openOrderCount}</span>
              <span><em>{floorCopy("במטבח", "Kitchen", "Кухня", "المطبخ")}</em> {table.activeTaskCount}</span>
            </span>
          </button>
        ))}
      </div>
      {detail && selected && detail.session.sessionId === selected ? (
        <article className="floor-detail" id="manager-table-detail">
          {stale && <p role="alert">{floorCopy("החשבון אינו מעודכן. הפעולות מושבתות עד לסנכרון.", "Bill is out of date. Actions resume after sync.", "Счёт устарел. Действия возобновятся после синхронизации.", "الحساب غير محدّث. تستأنف الإجراءات بعد المزامنة.")}</p>}
          <fieldset disabled={stale || busy} style={{display:"contents"}}>
          <header className="floor-detail-head">
            <h3>{floorCopy("שולחן", "Table", "Стол", "طاولة")} {detail.session.tableLabel}</h3>
            <p>
              <span>{floorCopy("נשאר לתשלום", "Left to pay", "Осталось оплатить", "المتبقي للدفع")}</span>
              <strong>{money(detail.session.outstandingMinor, currency, locale)}</strong>
            </p>
            <p>{floorCopy("סה״כ", "Total", "Итого", "المجموع")} {money(detail.session.grossTotalMinor, currency, locale)} · {floorCopy("שולם", "Paid", "Оплачено", "مدفوع")} {money(detail.session.paidMinor, currency, locale)} · {floorCopy("שמור לתשלום", "Reserved", "Зарезервировано", "محجوز")} {money(detail.session.reservedMinor, currency, locale)}</p>
          </header>

          {detail.session.status === "OPEN" && detail.session.sessionId === selected && ["RESTAURANT_OWNER", "SHIFT_MANAGER"].includes(role) ? (
            <StaffOrderEntry key={selected} sessionId={selected} locale={locale} onSubmitted={() => refresh(selected)} />
          ) : null}

          <section className="floor-section">
            <h4>{floorCopy("הזמנות", "Orders", "Заказы", "الطلبات")}</h4>
            {pendingCorrection ? (
              <div className="floor-inline-actions" role="status">
                <span>{floorCopy("לא ידוע אם התיקון נשמר. נסו שוב את אותו תיקון.", "It is unknown whether the correction was saved. Retry the same correction.", "Неизвестно, сохранено ли исправление. Повторите то же исправление.", "لم يُعرف إن حُفظ التصحيح. أعيدوا محاولة التصحيح نفسه.")}</span>
                <button type="button" className="secondary-action" disabled={busy} onClick={() => correct(pendingCorrection.payload)}>{floorCopy("ניסיון חוזר", "Retry correction", "Повторить исправление", "إعادة محاولة التصحيح")}</button>
              </div>
            ) : null}
            {detail.orders.length === 0 ? <p>{floorCopy("עדיין אין הזמנה בשולחן הזה.", "This table has no order yet.", "На этом столе ещё нет заказа.", "لا يوجد طلب على هذه الطاولة بعد.")}</p> : (
              <ul className="floor-lines">
                {detail.orders.map((order) => (
                  <li key={order.orderId}>
                    <span className={`floor-status ${statusTone(order.status)}`}>{statusLabel(order.status, locale)}</span>
                    <span>{order.shared ? floorCopy("לשולחן", "For the table", "На стол", "للطاولة") : order.guestName || floorCopy("סועד", "Guest", "Гость", "ضيف")} · {money(order.subtotalMinor ?? 0, currency, locale)}</span>
                    <ul>{order.lines.map(line => <li key={line.lineId}>{line.quantity} × {line.name} · {money(line.unitPriceMinor ?? 0, currency, locale)} · {floorCopy("שולם", "Paid", "Оплачено", "مدفوع")} {line.quantityPaid ?? 0} / {line.quantity} {line.quantityCancelled ? ` · ${floorCopy("בוטל", "Cancelled", "Отменено", "ملغى")} ${line.quantityCancelled}` : ""}</li>)}</ul>
                    {detail.session.status === "OPEN" && staffCanCorrectSentItems(role) ? order.lines.filter((line) => (line.quantityCancelled ?? 0) < line.quantity).map((line) => {
                      const remaining = line.quantity - (line.quantityCancelled ?? 0);
                      const target = { sessionId: selected, orderId: order.orderId, lineId: line.lineId, name: line.name, remaining, notes: line.notes ?? "" };
                      return (
                      <span key={line.lineId} className="floor-inline-actions">
                        <strong>{line.name}</strong>
                        {(["VOID", "COMP", "EDIT"] as const).map(action => (
                          <button key={action} type="button" className="secondary-action"
                            disabled={busy || pendingCorrection !== null || (action === "COMP" && line.comped === true)}
                            onClick={() => setDialog({ ...target, action, title: labels[action] })}>{labels[action]}</button>
                        ))}
                      </span>
                      );
                    }) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="floor-section">
            <h4>{floorCopy("מטבח", "Kitchen", "Кухня", "المطبخ")}</h4>
            {detail.tasks.length === 0 ? <p>{floorCopy("אין מנות במטבח.", "Nothing is in the kitchen.", "На кухне ничего нет.", "لا توجد أطباق في المطبخ.")}</p> : (
              <ul className="floor-lines">
                {detail.tasks.map((task) => (
                  <li key={task.taskId}>
                    <span className={`floor-status ${statusTone(task.status)}`}>{task.remake ? floorCopy("הכנה חוזרת", "Remake", "Повтор", "إعادة تحضير") : statusLabel(task.status, locale)}</span>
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
                      <button type="button" className="secondary-action" disabled={busy} onClick={() => markServed(task)}>{floorCopy("סמן כהוגש", "Mark served", "Отметить поданным", "تعليم كمقدَّم")}</button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="floor-section">
            <h4>{floorCopy("תשלום", "Payment", "Оплата", "الدفع")}</h4>
            {detail.accounts.length === 0 && detail.payments.length === 0 && detail.requests.length === 0 ? (
              <p>{floorCopy("עדיין אין תשלום רשום.", "No payment has been recorded yet.", "Оплата ещё не записана.", "لم يُسجَّل دفع بعد.")}</p>
            ) : null}
            <ul className="floor-lines">
              {detail.accounts.map((account) => (
                <li key={account.accountId}>
                  <span className={`floor-status ${statusTone(account.status)}`}>{statusLabel(account.status, locale)}</span>
                  <span>{money(account.billAmountMinor, currency, locale)} · {account.lines.map((line) => `${line.quantity} × ${line.name}`).join(", ")}</span>
                  <span className="floor-inline-actions">
                    {account.status === "RESERVED" && account.providerId === "payplus" && <span role="status">{floorCopy("ממתין לאימות PayPlus", "Awaiting PayPlus verification", "Ожидание подтверждения PayPlus", "بانتظار تأكيد PayPlus")}</span>}
                    {account.status === "RESERVED" && account.providerId !== "payplus" ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "cancelItemPaymentAccount")({ accountId: account.accountId }))}>{floorCopy("ביטול", "Cancel", "Отмена", "إلغاء")}</button> : null}
                    {account.status === "PAID" && !detail.payments.some(payment => payment.method === "CASH" && payment.itemPaymentAccountId === account.accountId) ? <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "closeItemPaymentAccount")({ accountId: account.accountId }))}>{floorCopy("סגירת חשבון מנות", "Close item account", "Закрыть счёт блюд", "إغلاق حساب الأصناف")}</button> : null}
                  </span>
                </li>
              ))}
              {detail.payments.map((payment) => (
                <li key={payment.paymentId}>
                  <span className="floor-status is-done">{payment.method === "CASH" || payment.method === "DEMO_CARD" || payment.method === "PAYPLUS_CARD"
                    ? statusLabel(payment.method, locale) : floorCopy("תשלום קודם", "Previous payment", "Прошлый платёж", "دفعة سابقة")}
                    {payment.method === "PAYPLUS_CARD" && payment.recordingSource !== "PAYPLUS_LIVE"
                      ? floorCopy(" · בדיקה", " · Test", " · Тест", " · اختبار") : null}
                  </span>
                  <span>{floorCopy("חשבון", "Bill", "Счёт", "الحساب")} {money(payment.billAmountMinor, currency, locale)} · {detail.participants?.find(p => p.participantId === payment.participantAuthUid)?.displayName ?? ""}</span>
                  {payment.method === "CASH" && detail.session.status === "OPEN" && ["SHIFT_MANAGER", "RESTAURANT_OWNER"].includes(role) && (
                    <button type="button" className="secondary-action" disabled={busy}
                      onClick={() => setDialog({ action: "CASH", paymentId: payment.paymentId, sessionId: selected,
                        amount: payment.billAmountMinor, name: statusLabel("CASH", locale),
                        title: floorCopy("ביטול תשלום מזומן", "Reverse cash payment", "Отменить оплату наличными", "عكس الدفع النقدي") })}>
                      {floorCopy("ביטול תשלום מזומן", "Reverse cash payment", "Отменить оплату наличными", "عكس الدفع النقدي")}
                    </button>
                  )}
                  {payment.coverage?.length ? <ul>{payment.coverage.map((row, index) => <li key={index}>{detail.participants?.find(p => p.participantId === row.participantId)?.displayName ?? floorCopy("לשולחן", "Table", "Стол", "طاولة")} · {row.quantity} × {row.name}</li>)}</ul> : null}
                </li>
              ))}
              {detail.requests.map((request) => (
                <li key={request.intentId}>
                  <span className="floor-status is-wait">{floorCopy("בקשת תשלום", "Payment request", "Запрос оплаты", "طلب دفع")}</span>
                  <span>{money(request.billAmountMinor, currency, locale)}</span>
                  <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({ sessionId: selected, idempotencyKey: crypto.randomUUID(), method: "CASH", intentId: request.intentId, billAmountMinor: request.billAmountMinor }))}>{floorCopy("רישום מזומן", "Record cash", "Записать наличные", "تسجيل نقد")}</button>
                </li>
              ))}
            </ul>
            {cashEnabled && <FloorCashForm key={selected} sessionId={selected} items={detail.cashItems ?? []}
              coversAll={detail.cashItemsCoverAll === true} payableMinor={detail.session.status === "OPEN" ? detail.session.sharedPayableMinor : 0}
              participants={detail.participants ?? []} busy={busy} copy={floorCopy} price={(minor) => money(minor, currency, locale)} run={run} />}
          </section>

          {(detail.complaints ?? []).length > 0 || (detail.remakes ?? []).length > 0 ? (
            <section className="floor-section">
              <h4>{floorCopy("תלונות והכנה חוזרת", "Complaints and remakes", "Жалобы и повторы", "الشكاوى وإعادة التحضير")}</h4>
              {staffCanCorrectSentItems(role) && detail.remakes?.some(remake => !remake.charge) && (
              <label>{floorCopy("סיבה", "Reason", "Причина", "السبب")}
                <input className="floor-reject-reason" value={correctionReason} maxLength={200} onChange={(event) => setCorrectionReason(event.target.value)} />
              </label>
              )}
              <ul className="floor-lines">
                {(detail.complaints ?? []).map((complaint) => (
                  <li key={complaint.requestId}>{complaintKindLabel(complaint.kind, locale)} · {complaint.note}</li>
                ))}
                {(detail.remakes ?? []).filter((remake) => !remake.charge).map((remake) => (
                  <li key={remake.remakeId}>
                    <span>{remake.guestName ? `${remake.guestName}: ` : ""}{remake.name}{remake.reason ? ` · ${remake.reason}` : ""}</span>
                    {staffCanCorrectSentItems(role) ? (
                      <span className="floor-inline-actions">
                        <RemakeChargeOptions pricing={remake} language={locale} disabled={busy || !correctionReason.trim()}
                          onChoose={charge => void run(() => httpsCallable(getFirebaseFunctions(), "priceRemake")({
                            sessionId: selected, remakeId: remake.remakeId, charge, reason: correctionReason.trim(),
                          }))} />
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {detail.session.status === "OPEN" && (staffCanCorrectSentItems(role) || staffCanCloseUnpaidSeat(role)) ? (
            <section className="floor-section">
              <h4>{floorCopy("תיקון מנהל", "Manager correction", "Исправление менеджера", "تصحيح المدير")}</h4>
              {staffCanCloseUnpaidSeat(role) ? (
                <div className="floor-pay">
                  <label>{floorCopy("סועד", "Guest", "Гость", "ضيف")}
                    <select value={seatId} onChange={(event) => setSeatId(event.target.value)} required>
                      <option value="">{floorCopy("בחירת סועד", "Choose guest", "Выберите гостя", "اختيار الضيف")}</option>
                      {(detail.participants ?? []).filter((person) => !person.unpaidClosed).map((person) => (
                        <option key={person.participantId} value={person.participantId}>{person.displayName || person.participantId}</option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="secondary-action" disabled={busy || !seat || !seat.unpaidBalanceMinor}
                    onClick={() => seat && setDialog({ action: "SEAT", title: labels.SEAT, sessionId: selected,
                      name: seat.displayName || seat.participantId, participantId: seat.participantId, amount: seat.unpaidBalanceMinor ?? 0
                    })}>{labels.SEAT}</button>
                </div>
              ) : null}
              {(detail.participants ?? []).some((person) => person.unpaidClosed) ? (
                <ul className="floor-lines">
                  {(detail.participants ?? []).filter((person) => person.unpaidClosed).map((person) => (
                    <li key={person.participantId}>
                      {person.displayName || person.participantId} · {floorCopy("מקום סגור, נמחק", "Seat closed, written off", "Место закрыто, списано", "مقعد مغلق، شُطب")} {money(person.unpaidMinor ?? 0, currency, locale)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <section className="floor-section floor-close">
            <h4>{floorCopy("סגירת ביקור", "Close table session", "Закрыть визит", "إغلاق زيارة الطاولة")}</h4>
            <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => httpsCallable(getFirebaseFunctions(), "closeTableSession")({ sessionId: selected, mode: "NORMAL" }))}>{floorCopy("סגירת ביקור השולחן", "Close table session", "Закрыть визит стола", "إغلاق زيارة الطاولة")}</button>
            {detail.session.outstandingMinor > 0 && staffCanCloseUnpaidSeat(role) ? (
              <p>{floorCopy("כדי לסגור שולחן עם חוב, גבו את התשלום או סגרו כל מקום שלא שולם.", "To close a table with a balance, collect payment or close each unpaid seat.", "Чтобы закрыть стол с долгом, примите оплату или закройте каждое неоплаченное место.", "لإغلاق طاولة عليها رصيد، حصّلوا الدفع أو أغلقوا كل مقعد غير مدفوع.")}</p>
            ) : null}
          </section>
        </fieldset>
          {dialog && dialog.sessionId === selected && !busy && !stale && (
            <CorrectionModal target={dialog} copy={floorCopy} price={minor => money(minor, currency, locale)}
              cancel={() => setDialog(null)} submit={(reason, quantity, notes) => {
                setDialog(null);
                if (dialog.action === "CASH") {
                  void run(() => httpsCallable(getFirebaseFunctions(), "recordStaffPayment")({
                    sessionId: selected, action: "REVERSE_CASH", paymentId: dialog.paymentId, reason,
                  }));
                  return;
                }
                if (dialog.action === "SEAT") {
                  void run(async () => {
                    await httpsCallable(getFirebaseFunctions(), "closeUnpaidSeat")({
                      sessionId: selected, participantId: dialog.participantId, expectedUnpaidMinor: dialog.amount, reason,
                    });
                    setSeatId("");
                  });
                  return;
                }
                correct({ sessionId: selected, orderId: dialog.orderId, lineId: dialog.lineId, action: dialog.action, reason,
                  ...(dialog.action === "EDIT" ? { notes } : {}),
                  ...(dialog.action === "VOID" || (dialog.action === "EDIT" && quantity !== dialog.remaining) ? { quantity } : {}),
                });
              }} />
          )}
        </article>
      ) : null}
    </section>
  );
}

type CorrectionTarget = { name: string; title: string; sessionId: string } & (
  | { action: "CASH"; paymentId: string; amount: number }
  | { action: "SEAT"; participantId: string; amount: number }
  | { action: CorrectionRequest["action"]; orderId: string; lineId: string; remaining: number; notes: string }
);

function CorrectionModal({ target, copy, price, cancel, submit }: {
  target: CorrectionTarget;
  copy: (hebrew: string, english: string, russian: string, arabic: string) => string;
  price: (amount: number) => string;
  cancel: () => void;
  submit: (reason: string, quantity: number, notes: string) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState("");
  const [quantity, setQuantity] = useState(target.action === "SEAT" || target.action === "CASH" ? "" : String(target.remaining));
  const [notes, setNotes] = useState(target.action === "EDIT" ? target.notes : "");
  useEffect(() => {
    const element = modal.current;
    element?.showModal?.();
    return () => element?.close?.();
  }, []);
  const valid = reason.trim() && (target.action === "CASH" || target.action === "SEAT" || target.action === "COMP" ||
    (Number.isInteger(Number(quantity)) && Number(quantity) >= 1 && Number(quantity) <= target.remaining));
  return (
    <dialog ref={modal} className="modal" aria-labelledby="correction-title" onCancel={cancel}>
      <form className="floor-pay" onSubmit={event => {
        event.preventDefault();
        if (valid) submit(reason.trim(), Number(quantity), notes);
      }}>
        <h2 id="correction-title">{target.title}</h2>
        <strong>{target.name}{(target.action === "SEAT" || target.action === "CASH") && " · " + price(target.amount)}</strong>
        {(target.action === "EDIT" || target.action === "VOID") && (
          <label>{target.action === "VOID" ? copy("כמות לביטול", "Void quantity", "Количество к отмене", "الكمية للإلغاء") : copy("כמות", "Quantity", "Количество", "الكمية")}
            <input type="number" required min={1} max={target.remaining} value={quantity} onChange={event => setQuantity(event.target.value)} />
          </label>
        )}
        {target.action === "EDIT" && (
          <label>{copy("הערות", "Notes", "Заметки", "ملاحظات")}
            <input maxLength={240} value={notes} onChange={event => setNotes(event.target.value)} />
          </label>
        )}
        <label>{copy("סיבה", "Reason", "Причина", "السبب")}
          <input required maxLength={200} value={reason} onChange={event => setReason(event.target.value)} />
        </label>
        <div className="form-actions">
          <button type="button" className="secondary-action" onClick={cancel}>{copy("ביטול", "Cancel", "Отмена", "إلغاء")}</button>
          <button type="submit" className="primary-action" disabled={!valid}>{target.action === "EDIT"
            ? copy("שמירת עריכה", "Save edit", "Сохранить", "حفظ التعديل")
            : copy("אישור", "Confirm", "Подтвердить", "تأكيد")}</button>
        </div>
      </form>
    </dialog>
  );
}
