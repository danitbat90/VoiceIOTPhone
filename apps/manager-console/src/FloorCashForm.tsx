import { httpsCallable } from "firebase/functions";
import { useState } from "react";
import { getFirebaseFunctions } from "./firebase";
import { pendingAttempt, sendAttempt } from "./floorRetry";

export interface CashItem {
  orderId: string;
  lineId: string;
  shareParticipantId?: string;
  participantId: string | null;
  name: string;
  quantity: number;
  unitMinor: number;
}

type CashMode = "REMAINDER" | "GUESTS" | "ITEMS";
type CashRequest = {
  sessionId: string;
  method: "CASH";
  billAmountMinor: number;
  participantIds?: string[];
  selections?: Array<{ orderId: string; lineId: string; quantity: number; shareParticipantId?: string }>;
};
type Copy = (hebrew: string, english: string, russian: string, arabic: string) => string;

const itemKey = (item: CashItem) => JSON.stringify([item.orderId, item.lineId, item.shareParticipantId ?? null]);

export function FloorCashForm({ sessionId, items, coversAll, payableMinor, participants, busy, copy, price, run }: {
  sessionId: string;
  items: CashItem[];
  coversAll: boolean;
  payableMinor: number;
  participants: Array<{ participantId: string; displayName: string }>;
  busy: boolean;
  copy: Copy;
  price: (minor: number) => string;
  run: (action: () => Promise<unknown>) => Promise<void>;
}) {
  const scope = `cash:${sessionId}`;
  const [mode, setMode] = useState<CashMode>("REMAINDER");
  const [guests, setGuests] = useState<string[]>([]);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [pending, setPending] = useState(() => pendingAttempt<CashRequest>(scope));

  const guestName = (id: string | null) => participants.find((person) => person.participantId === id)?.displayName
    || copy("סועד", "Guest", "Гость", "ضيف");
  const guestIds = [...new Set(items.map((item) => item.participantId).filter((id): id is string => Boolean(id)))];
  const chosenGuests = guests.filter((id) => guestIds.includes(id));
  const quantityOf = (item: CashItem) => mode === "GUESTS"
    ? (item.participantId && chosenGuests.includes(item.participantId) ? item.quantity : 0)
    : Math.min(item.quantity, picked[itemKey(item)] ?? 0);
  const chosen = mode === "REMAINDER" ? [] : items.map((item) => ({ item, quantity: quantityOf(item) })).filter((row) => row.quantity > 0);
  const selectionMinor = chosen.reduce((sum, row) => sum + row.item.unitMinor * row.quantity, 0);
  const everything = coversAll && chosen.length === items.length && chosen.every((row) => row.quantity === row.item.quantity);
  const overBalance = mode !== "REMAINDER" && !everything && selectionMinor > payableMinor;
  const amount = mode === "REMAINDER" ? payableMinor : !chosen.length || overBalance ? 0 : everything ? payableMinor : selectionMinor;

  function submit(request: CashRequest) {
    void run(async () => {
      try {
        await sendAttempt(scope, request, (body) => httpsCallable(getFirebaseFunctions(), "recordStaffPayment")(body));
        setGuests([]);
        setPicked({});
        setMode("REMAINDER");
      } finally {
        setPending(pendingAttempt<CashRequest>(scope));
      }
    });
  }

  if (pending) {
    return (
      <div className="floor-pay" role="status">
        <p>{copy("לא ידוע אם תשלום המזומן נרשם. נסו שוב את אותו תשלום.", "It is unknown whether this cash payment was recorded. Retry the same payment.", "Неизвестно, записан ли платёж наличными. Повторите тот же платёж.", "لم يُعرف إن سُجّلت الدفعة النقدية. أعيدوا محاولة الدفعة نفسها.")} {price(pending.payload.billAmountMinor)}</p>
        <button type="button" className="primary-action" disabled={busy} onClick={() => submit(pending.payload)}>{copy("ניסיון חוזר", "Retry payment", "Повторить платёж", "إعادة محاولة الدفع")}</button>
      </div>
    );
  }

  return (
    <form className="floor-pay" onSubmit={(event) => {
      event.preventDefault();
      if (amount <= 0) return;
      const base = { sessionId, method: "CASH" as const, billAmountMinor: amount };
      if (mode === "GUESTS") submit({ ...base, participantIds: chosenGuests });
      else if (mode === "ITEMS") submit({ ...base, selections: chosen.map(({ item, quantity }) => ({
        orderId: item.orderId, lineId: item.lineId, quantity, ...(item.shareParticipantId ? { shareParticipantId: item.shareParticipantId } : {}),
      })) });
      else submit(base);
    }}>
      <label>{copy("כיסוי התשלום", "Payment covers", "Платёж покрывает", "تغطي الدفعة")}
        <select value={mode} onChange={(event) => setMode(event.target.value as CashMode)}>
          <option value="REMAINDER">{copy("כל היתרה", "Full remainder", "Весь остаток", "كامل المتبقي")}</option>
          <option value="GUESTS">{copy("סועדים", "Guests", "Гости", "الضيوف")}</option>
          <option value="ITEMS">{copy("פריטים", "Items", "Позиции", "الأصناف")}</option>
        </select>
      </label>
      {mode === "GUESTS" ? (
        <ul className="floor-lines">
          {guestIds.map((id) => (
            <li key={id}>
              <label>
                <input type="checkbox" checked={chosenGuests.includes(id)} onChange={(event) => setGuests(event.target.checked
                  ? [...chosenGuests, id] : chosenGuests.filter((guest) => guest !== id))} />
                {guestName(id)} · {price(items.filter((item) => item.participantId === id).reduce((sum, item) => sum + item.unitMinor * item.quantity, 0))}
              </label>
            </li>
          ))}
        </ul>
      ) : null}
      {mode === "ITEMS" ? (
        <ul className="floor-lines">
          {items.map((item) => {
            const key = itemKey(item);
            const quantity = quantityOf(item);
            const label = `${guestName(item.participantId)} · ${item.name}`;
            return (
              <li key={key}>
                <label>
                  <input type="checkbox" checked={quantity > 0} onChange={(event) => setPicked((current) => ({ ...current, [key]: event.target.checked ? item.quantity : 0 }))} />
                  {label} · {price(item.unitMinor)}
                </label>
                {item.quantity > 1 && quantity > 0 ? (
                  <input type="number" min={1} max={item.quantity} value={quantity} aria-label={label}
                    onChange={(event) => setPicked((current) => ({ ...current, [key]: Math.max(1, Math.min(item.quantity, Math.trunc(Number(event.target.value)) || 1)) }))} />
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {overBalance ? <p role="alert">{copy("הבחירה גבוהה מהיתרה. רשמו את כל היתרה.", "This selection is above the remaining bill. Record the full remainder instead.", "Выбор превышает остаток. Запишите весь остаток.", "الاختيار يتجاوز المتبقي. سجّلوا كامل المتبقي.")}</p> : null}
      <output>{copy("סכום לחשבון", "Bill amount", "Сумма счёта", "مبلغ الحساب")} {price(Math.max(0, amount))}</output>
      <button type="submit" className="primary-action" disabled={busy || amount <= 0}>{copy("רישום מזומן", "Record cash", "Записать наличные", "تسجيل نقد")}</button>
    </form>
  );
}
