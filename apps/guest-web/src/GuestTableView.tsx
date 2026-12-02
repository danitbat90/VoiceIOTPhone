import type { Messages } from "@voice-iot-waiter/i18n";
import { useState } from "react";
import { formatMenuPrice, type GuestTableParticipant, type GuestTableSharedItem, type GuestTableView } from "./entryFlow";

function paidGuestShares(item: GuestTableSharedItem): number {
  const guests = Math.max(0, item.participantCount);
  if (guests === 0 || item.quantity <= 0 || item.paidQuantity <= 0) return 0;
  return Math.min(guests, Math.round((item.paidQuantity / item.quantity) * guests));
}

function initial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toLocaleUpperCase() : "?";
}

function dishTitle(dish: GuestTableParticipant["dishes"][number]): string {
  return dish.quantity > 1 ? `${dish.quantity} × ${dish.name}` : dish.name;
}

function allergenName(t: Messages, id: string): string {
  const key = id.trim().toLowerCase();
  const labels = t.guest.allergenLabels as Record<string, string>;
  return labels[key] ?? id.trim();
}

function allergyNote(participant: GuestTableParticipant, t: Messages): string | null {
  const names = [...new Set(participant.dishes.flatMap((dish) => dish.allergens ?? [])
    .map((id) => allergenName(t, id))
    .filter(Boolean))];
  return names.length ? t.guest.tableView.allergy(names.join(", ")) : null;
}

function personStatus(participant: GuestTableParticipant, t: Messages): { label: string; tone: string } {
  const labels = t.guest.tableView;
  const active = participant.dishes.filter((dish) => ["PENDING", "IN_PROGRESS", "READY", "SERVED"].includes(dish.status));
  if (participant.status === "CHOOSING") return { label: labels.statusChoosing, tone: "CHOOSING" };
  if (participant.status === "READY") return { label: labels.statusReady, tone: "READY" };
  if (participant.status === "SERVED") return { label: labels.statusServed, tone: "SERVED" };
  if (participant.status === "SENT" || active.length > 0) {
    const stations = [...new Set(active.map((dish) => dish.stationName).filter((name): name is string => Boolean(name)))];
    return { label: stations.length === 1 ? labels.sentToStation(stations[0]) : labels.statusSent, tone: "SENT" };
  }
  return { label: labels.statusConfirmed, tone: "CONFIRMED" };
}

export function GuestTableParticipantCard({
  participant,
  t,
}: {
  participant: GuestTableParticipant;
  t: Messages;
}) {
  const status = personStatus(participant, t);
  const allergy = allergyNote(participant, t);
  const alcoholHeld = participant.dishes.some((dish) => dish.alcohol && dish.approvalPending);
  const otherHeld = participant.dishes.some((dish) => dish.approvalPending && !dish.alcohol);
  const rejected = participant.dishes.some((dish) => dish.approvalRejected);
  const orderedBy = [...new Set(participant.dishes.map((dish) => dish.orderedByName).filter((name): name is string => Boolean(name)))];
  return (
    <article className="guest-person">
      <header className="guest-person-head">
        <span className="guest-person-id">
          <span className="guest-avatar" aria-hidden="true">{initial(participant.displayName)}</span>
          <h3>{participant.displayName || t.guest.tableView.guestFallback}</h3>
        </span>
        <span className="guest-status-badge" data-status={status.tone}>{status.label}</span>
      </header>
      {participant.dishes.length ? (
        <p className="guest-person-order">
          {participant.dishes.map((dish, index) => (
            <span key={`${participant.id}-${dish.lineId}-${dish.name}`}>
              {index > 0 ? <span aria-hidden="true"> • </span> : null}
              {dishTitle(dish)}
            </span>
          ))}
        </p>
      ) : null}
      {allergy ? <p className="guest-person-note">{allergy}</p> : null}
      {alcoholHeld ? <p className="guest-person-note">{t.guest.tableView.alcoholHold}</p> : null}
      {otherHeld ? <p className="guest-person-note">{t.guest.tableView.approvalPending}</p> : null}
      {rejected ? <p className="guest-person-note is-rejected">{t.guest.tableView.approvalRejected}</p> : null}
      {orderedBy.map((name) => <p key={name} className="guest-person-note">{t.guest.tableView.orderedBy(name)}</p>)}
    </article>
  );
}

function withViewerFirst(participants: GuestTableParticipant[], viewerId: string | null): GuestTableParticipant[] {
  if (!viewerId) return participants;
  const index = participants.findIndex((participant) => participant.id === viewerId);
  if (index <= 0) return participants;
  return [participants[index], ...participants.slice(0, index), ...participants.slice(index + 1)];
}

export function GuestTableParticipants({
  participants,
  viewerId,
  t,
}: {
  participants: GuestTableParticipant[];
  viewerId: string | null;
  t: Messages;
}) {
  const ordered = withViewerFirst(participants, viewerId);
  return (
    <section className="guest-people" aria-label={t.guest.tableView.participants}>
      <h2>{t.guest.tableView.participants}</h2>
      {ordered.length === 0 ? <p className="guest-empty">{t.guest.tableView.empty}</p> : ordered.map((participant) => (
        <GuestTableParticipantCard
          key={participant.id}
          participant={participant}
          t={t}
        />
      ))}
    </section>
  );
}

export function GuestTableAllocationEditor({
  item,
  participants,
  t,
  busy,
  onClose,
  onSave,
}: {
  item: GuestTableSharedItem;
  participants: GuestTableParticipant[];
  t: Messages;
  busy: boolean;
  onClose: () => void;
  onSave: (mode: "ALL" | "SUBSET", participantIds: string[]) => void;
}) {
  const [mode, setMode] = useState<"ALL" | "SUBSET">(item.allocationMode);
  const [selected, setSelected] = useState<string[]>(item.allocationMode === "SUBSET" ? item.participantIds : []);
  return (
    <div className="guest-allocation" role="dialog" aria-label={t.guest.tableView.allocationTitle}>
      <p>{item.name}</p>
      {item.locked ? <p className="guest-hold-badge">{t.guest.tableView.allocationLocked}</p> : (
        <>
          <label>
            <input type="radio" name={`alloc-${item.orderId}`} checked={mode === "ALL"} onChange={() => setMode("ALL")} />
            <span>{t.guest.tableView.allocationAll}</span>
          </label>
          <label>
            <input type="radio" name={`alloc-${item.orderId}`} checked={mode === "SUBSET"} onChange={() => setMode("SUBSET")} />
            <span>{t.guest.tableView.allocationSome}</span>
          </label>
          {mode === "SUBSET" ? (
            <ul>
              {participants.map((participant) => (
                <li key={participant.id}>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(participant.id)}
                      onChange={(event) => {
                        setSelected((current) => (
                          event.target.checked
                            ? [...current, participant.id]
                            : current.filter((id) => id !== participant.id)
                        ));
                      }}
                    />
                    <span>{participant.displayName || t.guest.tableView.guestFallback}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            disabled={busy || (mode === "SUBSET" && selected.length < 1)}
            onClick={() => onSave(mode, mode === "ALL" ? [] : selected)}
          >
            {t.guest.tableView.saveAllocation}
          </button>
        </>
      )}
      <button type="button" onClick={onClose}>{t.guest.tableView.closeAllocation}</button>
    </div>
  );
}

export function GuestTableSharedItemCard({
  item,
  participants,
  currency,
  locale,
  t,
  busy,
  onSave,
}: {
  item: GuestTableSharedItem;
  participants: GuestTableParticipant[];
  currency: string;
  locale: string;
  t: Messages;
  busy: boolean;
  onSave: (orderId: string, mode: "ALL" | "SUBSET", participantIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const price = formatMenuPrice(item.totalMinor / 100, currency, locale);
  const eachMinor = item.participantCount > 0 ? item.totalMinor / item.participantCount : item.totalMinor;
  const each = formatMenuPrice(eachMinor / 100, currency, locale);
  return (
    <article className="guest-shared-card" data-locked={item.locked ? "true" : "false"}>
      <div className="guest-shared-row">
        {item.imageUrl ? <img src={item.imageUrl} alt="" /> : <span className="guest-shared-fallback" aria-hidden="true">{t.guest.tableView.noSharedImage}</span>}
        <span className="guest-shared-copy">
          <strong>{item.name}</strong>
          <span>{each ? t.guest.tableView.sharedSplit(item.participantCount, each) : t.guest.tableView.shareCount(item.participantCount)}</span>
          <span>{t.guest.tableView.paidShares(paidGuestShares(item), item.participantCount)}</span>
        </span>
        {price ? <span className="guest-price-chip">{price}</span> : null}
      </div>
      <button type="button" className="guest-shared-open" onClick={() => setOpen(true)}>
        {item.locked ? t.guest.tableView.allocationLocked : t.guest.tableView.editAllocation}
      </button>
      {open ? (
        <GuestTableAllocationEditor
          item={item}
          participants={participants}
          t={t}
          busy={busy}
          onClose={() => setOpen(false)}
          onSave={(mode, participantIds) => {
            onSave(item.orderId, mode, participantIds);
            if (!item.locked) setOpen(false);
          }}
        />
      ) : null}
    </article>
  );
}

export function GuestTableSharedItems({
  items,
  participants,
  currency,
  locale,
  t,
  busy,
  onSave,
}: {
  items: GuestTableSharedItem[];
  participants: GuestTableParticipant[];
  currency: string;
  locale: string;
  t: Messages;
  busy: boolean;
  onSave: (orderId: string, mode: "ALL" | "SUBSET", participantIds: string[]) => void;
}) {
  return (
    <section className="guest-shared" aria-label={t.guest.tableView.sharedTitle}>
      <h2>{t.guest.tableView.sharedTitle}</h2>
      {items.length === 0 ? <p>{t.guest.tableView.sharedEmpty}</p> : items.map((item) => (
        <GuestTableSharedItemCard
          key={item.orderId}
          item={item}
          participants={participants}
          currency={currency}
          locale={locale}
          t={t}
          busy={busy}
          onSave={onSave}
        />
      ))}
    </section>
  );
}

export function GuestTableView({
  view,
  loading,
  error,
  locale,
  t,
  busy,
  onRetry,
  onStartMains,
  onSaveAllocation,
  onAddDish,
  viewerId,
}: {
  view: GuestTableView | null;
  loading: boolean;
  error: boolean;
  locale: string;
  t: Messages;
  busy: boolean;
  onRetry: () => void;
  onStartMains?: () => void;
  onSaveAllocation: (orderId: string, mode: "ALL" | "SUBSET", participantIds: string[]) => void;
  onAddDish: () => void;
  viewerId?: string | null;
}) {
  return (
    <section className="guest-table-panel guest-table-view" aria-label={t.guest.navTable}>
      {loading ? <p className="guest-status" role="status">{t.guest.tableView.loading}</p> : null}
      {error ? (
        <div className="guest-card guest-error" role="alert">
          <p>{t.guest.tableView.unavailable}</p>
          <button type="button" onClick={onRetry}>{t.guest.tableView.retry}</button>
        </div>
      ) : null}
      {view ? (
        <>
          {view.course.mainsReady && onStartMains ? (
            <button type="button" className="guest-course" disabled={busy} onClick={onStartMains}>{t.guest.tableView.startMains}</button>
          ) : null}
          <GuestTableParticipants
            participants={view.participants}
            viewerId={viewerId ?? null}
            t={t}
          />
          <GuestTableSharedItems
            items={view.sharedItems}
            participants={view.participants}
            currency={view.currency}
            locale={locale}
            t={t}
            busy={busy}
            onSave={onSaveAllocation}
          />
        </>
      ) : null}
      <div className="guest-table-action">
        <button type="button" onClick={onAddDish}>{t.guest.tableView.addShared}</button>
      </div>
    </section>
  );
}
