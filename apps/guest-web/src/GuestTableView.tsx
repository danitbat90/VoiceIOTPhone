import type { Messages } from "@voice-iot-waiter/i18n";
import { useState } from "react";
import { formatMenuPrice, type GuestTableParticipant, type GuestTableSharedItem, type GuestTableView } from "./entryFlow";

function initial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toLocaleUpperCase() : "?";
}

function dishLabel(status: string, stationName: string | null | undefined, t: Messages): string {
  const labels = t.guest.tableView;
  if (status === "UNSENT" || status === "CHOOSING") return t.guest.unsentCart;
  if (status === "HELD") return labels.dishHeld;
  if (status === "SUBMITTED") return labels.statusConfirmed;
  if (status === "PENDING") return stationName ? labels.sentToStation(stationName) : labels.dishPending;
  if (status === "IN_PROGRESS") return labels.dishProgress;
  if (status === "READY") return labels.dishReady;
  if (status === "SERVED") return labels.dishServed;
  if (status === "CANCELLED") return labels.dishCancelled;
  return status;
}

function courseCopy(view: GuestTableView, t: Messages): { title: string; message: string } {
  const labels = t.guest.tableView;
  const course = view.course.course;
  const title = course === "main" ? labels.courseMain : course === "dessert" ? labels.courseDessert : labels.courseStarter;
  const message = view.course.phase === "mainsPrompt" ? labels.mainsPrompt
    : view.course.phase === "mains" ? labels.mainsKitchen
      : view.course.phase === "dessert" ? labels.dessertKitchen
        : view.course.phase === "starters" ? labels.startersKitchen
          : labels.waitingConfirm;
  return { title, message };
}

export function GuestTableCourseProgress({
  view,
  t,
  onStartMains,
  starting,
}: {
  view: GuestTableView;
  t: Messages;
  onStartMains?: () => void;
  starting?: boolean;
}) {
  const copy = courseCopy(view, t);
  return (
    <section className="guest-course" aria-label={copy.title}>
      <p className="guest-course-kicker">{copy.title}</p>
      <p className="guest-course-message">{copy.message}</p>
      {view.course.mainsReady && onStartMains ? (
        <button type="button" disabled={starting} onClick={onStartMains}>{t.guest.tableView.startMains}</button>
      ) : null}
    </section>
  );
}

export function GuestTableParticipantCard({
  participant,
  t,
}: {
  participant: GuestTableParticipant;
  t: Messages;
}) {
  return (
    <article className="guest-person">
      <header className="guest-person-head">
        <span className="guest-avatar" aria-hidden="true">{initial(participant.displayName)}</span>
        <h3>{participant.displayName || t.guest.tableView.guestFallback}</h3>
      </header>
      {participant.dishes.length ? (
        <ul className="guest-person-dishes">
          {participant.dishes.map((dish) => (
            <li key={`${participant.id}-${dish.lineId}-${dish.name}`}>
              <span>{dish.quantity} × {dish.name}</span>
              <span className="guest-dish-status" data-status={dish.status}>{dishLabel(dish.status, dish.stationName, t)}</span>
              {dish.approvalPending ? <em className="guest-hold-badge">{t.guest.tableView.approvalPending}</em> : null}
              {dish.approvalRejected ? <em className="guest-hold-badge is-rejected">{t.guest.tableView.approvalRejected}</em> : null}
              {dish.orderedByName ? <small>{t.guest.tableView.orderedBy(dish.orderedByName)}</small> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

export function GuestTableParticipants({
  participants,
  t,
}: {
  participants: GuestTableParticipant[];
  t: Messages;
}) {
  return (
    <section className="guest-people" aria-label={t.guest.tableView.participants}>
      <h2>{t.guest.tableView.participants}</h2>
      {participants.length === 0 ? <p className="guest-empty">{t.guest.tableView.empty}</p> : participants.map((participant) => (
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
  return (
    <article className="guest-shared-card" data-locked={item.locked ? "true" : "false"}>
      <button type="button" className="guest-shared-open" onClick={() => setOpen(true)}>
        {item.imageUrl ? <img src={item.imageUrl} alt="" /> : <span className="guest-shared-fallback" aria-hidden="true">{t.guest.tableView.noSharedImage}</span>}
        <span>
          <strong>{item.name}</strong>
          {price ? <span>{price}</span> : null}
          <span>{t.guest.tableView.shareCount(item.participantCount)}</span>
          <span>{item.locked ? t.guest.tableView.allocationLocked : t.guest.tableView.allocationUnlocked}</span>
          <span>{t.guest.tableView.paidShares(item.paidQuantity, item.quantity)}</span>
        </span>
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
          <GuestTableCourseProgress view={view} t={t} onStartMains={onStartMains} starting={busy} />
          <GuestTableParticipants
            participants={view.participants}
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
