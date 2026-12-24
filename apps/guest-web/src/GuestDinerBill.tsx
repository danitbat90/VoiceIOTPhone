import type { Messages } from "@voice-iot-waiter/i18n";
import { formatMenuPrice, type GuestMenuItem, type GuestTableBill } from "./entryFlow";
import { dinerBillCards, dinerRowLock, type DinerBillCard } from "./guestBillCards";
import { shownDishName } from "./guestMenuBrowse";

function lockLabel(lock: DinerBillCard["status"], t: Messages) {
  if (lock === "paid") return t.guest.billPaid;
  if (lock === "reserved") return t.guest.billReserved;
  if (lock === "waiting_for_runner") return t.guest.billWaiting;
  if (lock === "open") return t.guest.billOpen;
  return null;
}

function methodLabel(method: string | null, cash: string, demo: string, recorded: string, terminal: string, payplus: string) {
  if (!method) return null;
  if (method === "CASH") return cash;
  if (method === "DEMO_CARD") return demo;
  if (method === "PAYPLUS_CARD") return payplus;
  if (method === "EXTERNAL_CARD_TERMINAL") return terminal;
  return recorded;
}

export function GuestDinerBill({
  bill,
  diners,
  locale,
  menuItems,
  t,
  labels,
  payOthers,
  splitQty,
  onToggle,
  onQuantity,
}: {
  bill: GuestTableBill;
  diners: Array<{ id: string; displayName: string }>;
  locale: string;
  menuItems: GuestMenuItem[];
  t: Messages;
  labels: {
    paidBy: string;
    cashCollected: string;
    recordedPayment: string;
    payplusCard: string;
    externalTerminal: string;
    vatInclusive: string;
    expandDiner: (name: string) => string;
  };
  payOthers: boolean;
  splitQty: Record<string, number>;
  onToggle: (key: string, checked: boolean) => void;
  onQuantity: (key: string, quantity: number) => void;
}) {
  const cards = dinerBillCards(bill, diners, t.guest.tableView.guestFallback);
  const price = (amount: number) => formatMenuPrice(amount / 100, bill.currency, locale) ?? "";
  return (
    <>
      <p className="guest-note" role="note">{labels.vatInclusive}</p>
      <ul className="guest-bill-cards">
        {cards.map((card) => {
          const status = lockLabel(card.status, t);
          const method = methodLabel(card.method, labels.cashCollected, t.guest.demoPay, labels.recordedPayment, labels.externalTerminal, labels.payplusCard);
          return (
            <li key={card.guestId} className="guest-bill-card">
              <details open={payOthers || undefined}>
                <summary aria-label={labels.expandDiner(card.name)}>
                  <strong><bdi>{card.name}</bdi></strong>
                  <bdi>{price(card.amountMinor)}</bdi>
                  {status ? <span className="guest-status-badge" data-status={card.status}>{status}</span> : null}
                  {card.coveredByName ? <em className="guest-line-note">{labels.paidBy} <bdi>{card.coveredByName}</bdi></em>
                    : card.payerName && card.status === "paid" ? <em className="guest-line-note">{labels.paidBy} <bdi>{card.payerName}</bdi></em>
                      : null}
                  {method && card.status !== "open" ? <em className="guest-line-note">{method}</em> : null}
                </summary>
                <ul>
                  {card.rows.map((row) => {
                    const chosen = Math.min(splitQty[row.key] ?? 0, row.available);
                    const name = shownDishName(row.line.name, menuItems, locale);
                    const lock = dinerRowLock(bill, row);
                    const lineStatus = lockLabel(lock, t);
                    const quantity = row.selection.shareParticipantId ? 1 : row.line.quantity;
                    return (
                      <li key={row.key} className="guest-pay-line">
                        {payOthers && row.available > 0 ? (
                          <input
                            type="checkbox"
                            checked={chosen > 0}
                            aria-label={row.selection.shareParticipantId ? `${card.name} · ${name} · ${price(row.unitMinor)}` : name}
                            onChange={(event) => onToggle(row.key, event.target.checked)}
                          />
                        ) : null}
                        <span>
                          {row.ticket.orderedByName ? <em className="guest-line-note">{t.guest.tableView.orderedBy(row.ticket.orderedByName)}</em> : null}
                          {row.selection.shareParticipantId ? `${t.guest.forTheTable} · ` : `${row.line.quantity} × `}{name}
                          {row.line.modifiers.length ? ` (${row.line.modifiers.join(", ")})` : ""}
                          {row.line.drinkTiming ? <em className="guest-line-note">{({
                            NOW: t.guest.drinkNow, WITH_STARTERS: t.guest.drinkWithStarters, WITH_MAINS: t.guest.drinkWithMains,
                          } as Record<string, string>)[row.line.drinkTiming]}</em> : null}
                          {lock === "held" && <span className="guest-status-badge">{t.guest.tableView.dishHeld}</span>}
                          {lineStatus && <span className="guest-status-badge" data-status={lock}>{lineStatus}</span>}
                          {lock === "paid" && method ? <em className="guest-line-note">{method}</em> : null}
                          {lock === "paid" && card.payerName ? <em className="guest-line-note">{labels.paidBy} <bdi>{card.payerName}</bdi></em> : null}
                          {row.available > 1 && chosen > 0 && !row.line.shares?.length ? (
                            <input
                              className="guest-pay-qty"
                              type="number"
                              min={1}
                              max={row.available}
                              value={chosen}
                              aria-label={t.guest.quantity}
                              onChange={(event) => onQuantity(row.key, Math.min(row.available, Math.max(1, Number(event.target.value) || 1)))}
                            />
                          ) : null}
                        </span>
                        {row.unitMinor > 0 ? <bdi>{price(row.unitMinor * quantity)}</bdi> : null}
                      </li>
                    );
                  })}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </>
  );
}
