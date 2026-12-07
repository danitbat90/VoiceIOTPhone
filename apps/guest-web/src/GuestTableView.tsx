import type { Messages } from "@voice-iot-waiter/i18n";
import { useState } from "react";
import { formatMenuPrice, type GuestMenuItem, type GuestTableDish, type GuestTableParticipant, type GuestTableSharedItem, type GuestTableView } from "./entryFlow";
import { localizeGuestTableNames } from "./guestMenuBrowse";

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

function waitingToSend(dish: GuestTableDish): boolean {
  return dish.status === "UNSENT" || dish.approvalPending;
}

function dishBadge(dish: GuestTableDish, t: Messages): { label: string; tone: string } {
  const labels = t.guest.tableView;
  if (dish.approvalRejected) return { label: labels.approvalRejected, tone: "REJECTED" };
  if (dish.status === "UNSENT") return { label: labels.notSent, tone: "CHOOSING" };
  if (dish.approvalPending) return { label: labels.approvalPending, tone: "HELD" };
  if (dish.status === "READY") return { label: labels.dishReady, tone: "READY" };
  if (dish.status === "SERVED") return { label: labels.dishServed, tone: "SERVED" };
  if (dish.status === "IN_PROGRESS") return { label: labels.dishProgress, tone: "SENT" };
  if (dish.status === "CANCELLED") return { label: labels.dishCancelled, tone: "REJECTED" };
  const station = dish.stationName?.trim();
  return { label: station ? labels.sentToStation(station) : labels.statusSent, tone: "SENT" };
}

function dishNotes(dish: GuestTableDish, t: Messages): string[] {
  const names = [...new Set((dish.allergens ?? []).map((id) => allergenName(t, id)).filter(Boolean))];
  const pending = dish.status === "UNSENT" || dish.approvalPending;
  const notes: string[] = [];
  if (dish.alcohol && dish.approvalPending) notes.push(t.guest.tableView.alcoholHold);
  else if (dish.alcohol && dish.status === "UNSENT") notes.push(t.guest.tableView.alcoholReview);
  if (names.length) notes.push(pending ? t.guest.tableView.allergyReview(names.join(", ")) : t.guest.tableView.allergy(names.join(", ")));
  else if (dish.approvalPending && !dish.alcohol) notes.push(t.guest.tableView.approvalPending);
  if (dish.approvalRejected) notes.push(t.guest.tableView.approvalRejected);
  if (dish.orderedByName) notes.push(t.guest.tableView.orderedBy(dish.orderedByName));
  return notes;
}

export function GuestParticipantOrder({
  participant,
  viewerId,
  currency,
  locale,
  t,
  onBack,
}: {
  participant: GuestTableParticipant;
  viewerId: string | null;
  currency: string;
  locale: string;
  t: Messages;
  onBack: () => void;
}) {
  const labels = t.guest.tableView;
  const mine = viewerId != null && participant.id === viewerId;
  const name = participant.displayName || labels.guestFallback;
  const dishes = [...participant.dishes].sort((left, right) => Number(waitingToSend(right)) - Number(waitingToSend(left)));
  const unsentMinor = participant.dishes
    .filter((dish) => dish.status === "UNSENT")
    .reduce((sum, dish) => sum + Math.max(0, dish.unitPriceMinor ?? 0) * Math.max(0, dish.quantity), 0);
  const unsentPrice = unsentMinor > 0 ? formatMenuPrice(unsentMinor / 100, currency, locale) : null;
  return (
    <section className="guest-order-detail" aria-label={mine ? labels.myOrder : labels.orderOf(name)}>
      <header className="guest-order-detail-head">
        <h2>{mine ? labels.myOrder : labels.orderOf(name)}</h2>
        <button type="button" onClick={onBack}>{labels.backToGuests}</button>
      </header>
      {dishes.length === 0 ? <p className="guest-empty">{labels.waitingConfirm}</p> : (
        <ul>
          {dishes.map((dish) => {
            const badge = dishBadge(dish, t);
            const price = (dish.unitPriceMinor ?? 0) > 0
              ? formatMenuPrice((dish.unitPriceMinor ?? 0) * Math.max(dish.quantity, 1) / 100, currency, locale)
              : null;
            return (
              <li key={`${participant.id}-${dish.lineId}-${dish.name}`} className="guest-order-card" data-waiting={waitingToSend(dish) ? "true" : "false"}>
                <div className="guest-order-card-main">
                  {dish.imageUrl ? <img src={dish.imageUrl} alt="" /> : <span className="guest-shared-fallback" aria-hidden="true">{labels.noSharedImage}</span>}
                  <span>
                    <strong>{dishTitle(dish)}</strong>
                    {dish.description ? <em>{dish.description}</em> : null}
                    {price ? <span className="guest-order-price">{price}</span> : null}
                    {dishNotes(dish, t).map((note) => <em key={note} className="guest-order-caution">{note}</em>)}
                  </span>
                </div>
                <span className="guest-status-badge" data-status={badge.tone}>{badge.label}</span>
              </li>
            );
          })}
        </ul>
      )}
      {unsentPrice ? (
        <p className="guest-order-total"><span>{labels.unsentTotal}</span><strong>{unsentPrice}</strong></p>
      ) : null}
    </section>
  );
}

export function GuestTableParticipantCard({
  participant,
  t,
  onOpen,
}: {
  participant: GuestTableParticipant;
  t: Messages;
  onOpen: () => void;
}) {
  const status = personStatus(participant, t);
  const allergy = allergyNote(participant, t);
  const alcoholHeld = participant.dishes.some((dish) => dish.alcohol && dish.approvalPending);
  const otherHeld = participant.dishes.some((dish) => dish.approvalPending && !dish.alcohol);
  const rejected = participant.dishes.some((dish) => dish.approvalRejected);
  const orderedBy = [...new Set(participant.dishes.map((dish) => dish.orderedByName).filter((name): name is string => Boolean(name)))];
  return (
    <button type="button" className="guest-person" onClick={onOpen}>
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
    </button>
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
  onOpen,
}: {
  participants: GuestTableParticipant[];
  viewerId: string | null;
  t: Messages;
  onOpen: (participantId: string) => void;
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
          onOpen={() => onOpen(participant.id)}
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
  menuItems = [],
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
  menuItems?: GuestMenuItem[];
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
  const displayView = view ? localizeGuestTableNames(view, menuItems, locale) : null;
  const [openGuestId, setOpenGuestId] = useState<string | null>(null);
  const openGuest = displayView?.participants.find((participant) => participant.id === openGuestId) ?? null;
  return (
    <section className="guest-table-panel guest-table-view" aria-label={t.guest.navTable}>
      {loading ? <p className="guest-status" role="status">{t.guest.tableView.loading}</p> : null}
      {error ? (
        <div className="guest-card guest-error" role="alert">
          <p>{t.guest.tableView.unavailable}</p>
          <button type="button" onClick={onRetry}>{t.guest.tableView.retry}</button>
        </div>
      ) : null}
      {displayView ? (
        <>
          {openGuest ? (
            <GuestParticipantOrder
              participant={openGuest}
              viewerId={viewerId ?? null}
              currency={displayView.currency}
              locale={locale}
              t={t}
              onBack={() => setOpenGuestId(null)}
            />
          ) : (
            <>
          {displayView.course.mainsReady && onStartMains ? (
            <button type="button" className="guest-course" disabled={busy} onClick={onStartMains}>{t.guest.tableView.startMains}</button>
          ) : null}
          <GuestTableParticipants
            participants={displayView.participants}
            viewerId={viewerId ?? null}
            t={t}
            onOpen={setOpenGuestId}
          />
          <GuestTableSharedItems
            items={displayView.sharedItems}
            participants={displayView.participants}
            currency={displayView.currency}
            locale={locale}
            t={t}
            busy={busy}
            onSave={onSaveAllocation}
          />
            </>
          )}
        </>
      ) : null}
      {openGuest ? null : (
        <div className="guest-table-action">
          <button type="button" onClick={onAddDish}>{t.guest.tableView.addShared}</button>
        </div>
      )}
    </section>
  );
}
