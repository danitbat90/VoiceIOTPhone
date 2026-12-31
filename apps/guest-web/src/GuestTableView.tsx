import type { Locale, Messages } from "@voice-iot-waiter/i18n";
import { guestFlowLabels } from "./guestFlowLabels";
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { formatMenuPrice, type GuestMenuItem, type GuestTableDish, type GuestTableParticipant, type GuestTableSharedItem, type GuestTableView } from "./entryFlow";
import { localizeGuestTableNames, shownDishName } from "./guestMenuBrowse";
import { groundedSafeAlternative, recordedRejectionReason } from "./guestRejection";

function paidGuestShares(item: GuestTableSharedItem): number {
  if (item.shares?.length) {
    return item.participantIds.filter(id => {
      const shares = item.shares!.filter(share => share.participantId === id);
      return shares.length && shares.every(share => share.status === "PAID");
    }).length;
  }
  const guests = Math.max(0, item.participantCount);
  if (guests === 0 || item.quantity <= 0 || item.paidQuantity <= 0) return 0;
  return Math.min(guests, Math.round((item.paidQuantity / item.quantity) * guests));
}

function initial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1).toLocaleUpperCase() : "?";
}

function dishTitle(dish: GuestTableDish, items: GuestMenuItem[], locale: string): string {
  const name = shownDishName(dish.name, items, locale, dish.menuItemId);
  return dish.quantity > 1 ? `${dish.quantity} × ${name}` : name;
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
  return dish.status === "UNSENT" || dish.approvalPending || dish.waitingForTiming === true;
}

function dishBadge(dish: GuestTableDish, t: Messages): { label: string; tone: string } {
  const labels = t.guest.tableView;
  if (dish.approvalRejected) return { label: labels.approvalRejected, tone: "REJECTED" };
  if (dish.status === "UNSENT") return { label: labels.notSent, tone: "CHOOSING" };
  if (dish.approvalPending) return { label: labels.approvalPending, tone: "HELD" };
  if (dish.waitingForTiming) return { label: labels.waitingForTiming, tone: "HELD" };
  if (dish.status === "READY") return { label: labels.dishReady, tone: "READY" };
  if (dish.status === "SERVED") return { label: labels.dishServed, tone: "SERVED" };
  if (dish.status === "IN_PROGRESS") return { label: labels.dishProgress, tone: "SENT" };
  if (dish.status === "CANCELLED") return { label: labels.dishCancelled, tone: "REJECTED" };
  const station = dish.stationName?.trim();
  return { label: station ? labels.sentToStation(station) : labels.statusSent, tone: "SENT" };
}

function rejectionNotes(
  dish: GuestTableDish,
  t: Messages,
  menuItems: GuestMenuItem[],
  locale: string,
  showReason = false,
): Array<{ text: string; flag: boolean }> {
  if (!dish.approvalRejected) return [];
  const reason = showReason ? recordedRejectionReason(dish.rejectedReason) : null;
  const notes = [{ text: reason ? t.guest.tableView.approvalRejectedReason(reason) : t.guest.tableView.approvalRejected, flag: false }];
  const alternative = showReason ? groundedSafeAlternative({
    ...dish,
    allergyFlag: dish.allergyFlag === true,
    hasUnverifiedAllergy: dish.allergyFlag === true && !(dish.guestAllergens ?? []).length,
  }, menuItems) : null;
  notes.push({
    text: alternative
      ? t.guest.tableView.approvalRejectedAlternative(shownDishName(alternative.name, menuItems, locale, alternative.id))
      : t.guest.tableView.approvalRejectedAskStaff,
    flag: false,
  });
  return notes;
}

function dishNotes(
  dish: GuestTableDish,
  t: Messages,
  menuItems: GuestMenuItem[] = [],
  locale = "en",
  showReason = false,
): Array<{ text: string; flag: boolean }> {
  const names = [...new Set((dish.allergens ?? []).map((id) => allergenName(t, id)).filter(Boolean))];
  const pending = dish.status === "UNSENT" || dish.approvalPending;
  const notes: Array<{ text: string; flag: boolean }> = [];
  if (dish.allergyFlag) {
    notes.push({ text: pending ? t.guest.tableView.allergyFlagHold : t.guest.tableView.allergyFlag, flag: true });
  }
  if (dish.alcohol && dish.approvalPending) notes.push({ text: t.guest.tableView.alcoholHold, flag: false });
  else if (dish.alcohol && dish.status === "UNSENT") notes.push({ text: t.guest.tableView.alcoholReview, flag: false });
  if (names.length) notes.push({ text: pending ? t.guest.tableView.allergyReview(names.join(", ")) : t.guest.tableView.allergy(names.join(", ")), flag: false });
  else if (dish.approvalPending && !dish.alcohol && !dish.allergyFlag) notes.push({ text: t.guest.tableView.approvalPending, flag: false });
  notes.push(...rejectionNotes(dish, t, menuItems, locale, showReason));
  if (dish.orderedByName) notes.push({ text: t.guest.tableView.orderedBy(dish.orderedByName), flag: false });
  return notes;
}

export function GuestParticipantOrder({
  participant,
  viewerId,
  currency,
  locale,
  t,
  menuItems = [],
  onBack,
}: {
  participant: GuestTableParticipant;
  viewerId: string | null;
  currency: string;
  locale: string;
  t: Messages;
  menuItems?: GuestMenuItem[];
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
      {dishes.length === 0 ? <p className="guest-empty">{participant.status === "CHOOSING" ? labels.waitingConfirm : personStatus(participant, t).label}</p> : (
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
                    <strong>{dishTitle(dish, menuItems, locale)}</strong>
                    {dish.description ? <em>{menuItems.find(item => dish.menuItemId
                      ? item.id === dish.menuItemId : item.name === dish.name)?.localizedDescriptions?.[locale] || dish.description}</em> : null}
                    {price ? <span className="guest-order-price">{price}</span> : null}
                    {dishNotes(dish, t, menuItems, locale, mine).map((note) => <em key={note.text} className={note.flag ? "guest-allergy-flag-note" : "guest-order-caution"}>{note.text}</em>)}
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
  menuItems = [],
  locale = "en",
  viewerId = null,
  onOpen,
}: {
  participant: GuestTableParticipant;
  t: Messages;
  menuItems?: GuestMenuItem[];
  locale?: string;
  viewerId?: string | null;
  onOpen: () => void;
}) {
  const mine = viewerId != null && participant.id === viewerId;
  const status = personStatus(participant, t);
  const allergy = allergyNote(participant, t);
  const alcoholHeld = participant.dishes.some((dish) => dish.alcohol && dish.approvalPending);
  const otherHeld = participant.dishes.some((dish) => dish.approvalPending && !dish.alcohol);
  const rejectedDishes = participant.dishes.filter((dish) => dish.approvalRejected);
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
              {dishTitle(dish, menuItems, locale)}
            </span>
          ))}
        </p>
      ) : null}
      {allergy ? <p className="guest-person-note">{allergy}</p> : null}
      {alcoholHeld ? <p className="guest-person-note">{t.guest.tableView.alcoholHold}</p> : null}
      {otherHeld ? <p className="guest-person-note">{t.guest.tableView.approvalPending}</p> : null}
      {rejectedDishes.flatMap((dish) => rejectionNotes(dish, t, menuItems, locale, mine)).map((note) => (
        <p key={note.text} className="guest-person-note is-rejected">{note.text}</p>
      ))}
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
  menuItems = [],
  locale = "en",
  onOpen,
}: {
  participants: GuestTableParticipant[];
  viewerId: string | null;
  t: Messages;
  menuItems?: GuestMenuItem[];
  locale?: string;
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
          menuItems={menuItems}
          locale={locale}
          viewerId={viewerId}
          onOpen={() => onOpen(participant.id)}
        />
      ))}
    </section>
  );
}

function previewShares(totalMinor: number, ids: string[]): Array<{ id: string; amountMinor: number }> {
  const roster = [...new Set(ids.filter(Boolean))].sort();
  if (!roster.length || totalMinor <= 0) return [];
  return roster.map((id, index) => ({
    id,
    amountMinor: Math.floor(totalMinor / roster.length) + Number(index < totalMinor % roster.length),
  }));
}

export function GuestTableAllocationEditor({
  item,
  participants,
  t,
  busy,
  stale = false,
  currency = "ILS",
  locale = "en",
  onClose,
  onSave,
}: {
  item: {
    orderId: string;
    name: string;
    allocationMode?: "ALL" | "SUBSET";
    allocationVersion?: number;
    participantIds: string[];
    locked: boolean;
    totalMinor?: number;
  };
  participants: GuestTableParticipant[];
  t: Messages;
  busy: boolean;
  stale?: boolean;
  currency?: string;
  locale?: string;
  onClose: () => void;
  onSave: (mode: "ALL" | "SUBSET", participantIds: string[], expectedVersion?: number) => void;
}) {
  const [mode, setMode] = useState<"ALL" | "SUBSET" | "">(
    item.allocationMode === "SUBSET" || item.allocationMode === "ALL" ? item.allocationMode : "",
  );
  const [selected, setSelected] = useState<string[]>(item.allocationMode === "SUBSET" ? item.participantIds : []);
  const [initialVersion] = useState(item.allocationVersion);
  const changed = initialVersion !== item.allocationVersion;
  const shareIds = mode === "ALL" ? participants.map((participant) => participant.id) : mode === "SUBSET" ? selected : [];
  const shares = previewShares(item.totalMinor ?? 0, shareIds);
  const editor = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const opener = document.activeElement;
    editor.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <div ref={editor} className="guest-allocation" role="region" tabIndex={-1}
      aria-label={t.guest.tableView.allocationTitle} onKeyDown={(event) => {
        if (event.key === "Escape" && !busy) {
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }
      }}>
      <p>{item.name}</p>
      {changed && <p role="alert">{t.guest.tableView.allocationChanged}</p>}
      <p className="guest-note">{t.guest.shareAskPrompt}</p>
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
          {shares.length ? (
            <ul className="guest-allocation-shares">
              {shares.map((share) => (
                <li key={share.id}>
                  {t.guest.allocationShare(
                    participants.find((participant) => participant.id === share.id)?.displayName || t.guest.tableView.guestFallback,
                    formatMenuPrice(share.amountMinor / 100, currency, locale) ?? "",
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          <button
            type="button"
            disabled={busy || stale || changed || !mode || (mode === "SUBSET" && selected.length < 1)}
            onClick={() => { if (mode === "ALL" || mode === "SUBSET") onSave(mode, mode === "ALL" ? [] : selected); }}
          >
            {t.guest.tableView.saveAllocation}
          </button>
        </>
      )}
      <button type="button" disabled={busy} onClick={onClose}>{t.guest.tableView.closeAllocation}</button>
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
  stale,
  onSave,
}: {
  item: GuestTableSharedItem;
  participants: GuestTableParticipant[];
  currency: string;
  locale: string;
  t: Messages;
  busy: boolean;
  stale: boolean;
  onSave: (orderId: string, mode: "ALL" | "SUBSET", participantIds: string[], expectedVersion?: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const allergy = item.allergyFlag ? t.guest.tableView.allergyFlag : null;
  const price = formatMenuPrice(item.totalMinor / 100, currency, locale);
  const each = !item.shares?.length && item.participantCount > 0 && item.totalMinor % item.participantCount === 0
    ? formatMenuPrice(item.totalMinor / item.participantCount / 100, currency, locale) : null;
  const locked = item.locked || Boolean(item.shares?.some(share => share.status !== "OPEN"));
  return (
    <article className="guest-shared-card" data-locked={locked ? "true" : "false"}>
      <div className="guest-shared-row">
        {item.imageUrl ? <img src={item.imageUrl} alt="" /> : <span className="guest-shared-fallback" aria-hidden="true">{t.guest.tableView.noSharedImage}</span>}
        <span className="guest-shared-copy">
          <strong>{item.name}</strong>
          <span>{each ? t.guest.tableView.sharedSplit(item.participantCount, each) : t.guest.tableView.shareCount(item.participantCount)}</span>
          <span>{t.guest.tableView.paidShares(paidGuestShares(item), item.participantCount)}</span>
          {item.shares?.map(share => <span key={`${share.lineId}:${share.participantId}`}>
            <bdi>{participants.find(p => p.id === share.participantId)?.displayName || t.guest.tableView.guestFallback}</bdi>
            {" · "}<bdi>{formatMenuPrice(share.amountMinor / 100, currency, locale)}</bdi>
            {" · "}{share.status === "PAID" ? t.guest.billPaid : share.status === "RESERVED" ? t.guest.billReserved
              : share.status === "WRITTEN_OFF" ? guestFlowLabels(locale as Locale).writtenOff ?? t.guest.billNotCharged : t.guest.billOpen}
          </span>)}
          {allergy ? <span className="guest-allergy-notice">{allergy}</span> : null}
          {item.approvalPending && !item.approvalRejected && <span className="guest-hold-badge">{t.guest.tableView.approvalPending}</span>}
          {item.waitingForTiming && !item.approvalRejected && <span className="guest-hold-badge">{t.guest.tableView.waitingForTiming}</span>}
          {item.approvalRejected ? <span className="guest-hold-badge">{t.guest.tableView.approvalRejected}</span> : null}
          {item.notes ? <span>{item.notes}</span> : null}
        </span>
        {price ? <span className="guest-price-chip">{price}</span> : null}
      </div>
      {item.approvalRejected ? null : (
      <button type="button" className="guest-shared-open" onClick={() => setOpen(true)}>
        {locked ? t.guest.tableView.allocationLocked : t.guest.tableView.editAllocation}
      </button>
      )}
      {open ? (
        <GuestTableAllocationEditor
          item={{ ...item, locked }}
          participants={participants}
          t={t}
          busy={busy}
          stale={stale}
          currency={currency}
          locale={locale}
          onClose={() => setOpen(false)}
          onSave={(mode, participantIds) => {
            onSave(item.orderId, mode, participantIds, item.allocationVersion);
            if (!item.locked) setOpen(false);
          }}
        />
      ) : null}
    </article>
  );
}

function countOrNull(value: number | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : null;
}

type CourseBanner =
  | { state: "pending"; title: string; note: string; confirmed: number; ordering: number }
  | { state: "success"; title: string; confirmed: number | null; ordering: number | null; showCount: boolean };

/** Banner copy follows the published course phase. A missing count never becomes a completed confirmation. */
export function courseBannerState(view: GuestTableView, t: Messages): CourseBanner | null {
  const labels = t.guest.tableView;
  const ordering = countOrNull(view.course.orderingGuests);
  const confirmedRaw = countOrNull(view.course.confirmedGuests);
  const confirmed = ordering != null && confirmedRaw != null ? Math.min(confirmedRaw, ordering) : null;
  if (view.course.phase === "dessert") return { state: "success", title: labels.dessertKitchen, confirmed, ordering, showCount: false };
  if (view.course.phase === "mains") return { state: "success", title: labels.mainsKitchen, confirmed, ordering, showCount: false };
  if (view.course.phase === "starters") return { state: "success", title: labels.startersKitchen, confirmed, ordering, showCount: true };
  if (view.course.startersFired || view.course.phase !== "waiting" || ordering == null || confirmed == null || ordering === 0) return null;
  return { state: "pending", title: labels.startersConfirm, note: labels.startersConfirmNote, confirmed, ordering };
}

export function GuestCourseBanner({
  view,
  loading,
  error,
  t,
}: {
  view: GuestTableView | null;
  loading: boolean;
  error: boolean;
  t: Messages;
}) {
  if (loading || error || !view) return null;
  const banner = courseBannerState(view, t);
  if (!banner) return null;
  const counted = banner.state === "pending" || (banner.state === "success" && banner.showCount)
    ? banner.confirmed != null && banner.ordering != null && banner.ordering > 0
      ? { confirmed: banner.confirmed, ordering: banner.ordering }
      : null
    : null;
  const fraction = counted ? `${counted.confirmed}/${counted.ordering}` : null;
  return (
    <section
      className="guest-course-banner"
      data-state={banner.state}
      role="status"
      aria-label={fraction ? `${banner.title} ${fraction}` : banner.title}
    >
      <div className="guest-course-banner-row">
        <p className="guest-course-title">{banner.title}</p>
        {fraction ? <p className="guest-course-fraction">{fraction}</p> : null}
      </div>
      {counted ? (
        <div
          className="guest-course-track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={counted.ordering}
          aria-valuenow={counted.confirmed}
          aria-valuetext={fraction ?? undefined}
          style={{ "--course-progress": String(counted.confirmed / counted.ordering) } as CSSProperties}
        >
          <span className="guest-course-fill" data-empty={counted.confirmed === 0 ? "true" : "false"} />
        </div>
      ) : null}
      {banner.state === "pending" ? <p className="guest-course-message">{banner.note}</p> : null}
    </section>
  );
}

export function GuestTableSharedItems({
  items,
  participants,
  currency,
  locale,
  t,
  busy,
  stale = false,
  onSave,
}: {
  items: GuestTableSharedItem[];
  participants: GuestTableParticipant[];
  currency: string;
  locale: string;
  t: Messages;
  busy: boolean;
  stale?: boolean;
  onSave: (orderId: string, mode: "ALL" | "SUBSET", participantIds: string[], expectedVersion?: number) => void;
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
          stale={stale}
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
  onSaveAllocation: (orderId: string, mode: "ALL" | "SUBSET", participantIds: string[], expectedVersion?: number) => void;
  onAddDish?: () => void;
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
              menuItems={menuItems}
              onBack={() => setOpenGuestId(null)}
            />
          ) : (
            <>
          <GuestCourseBanner
            view={displayView}
            loading={loading}
            error={error}
            t={t}
          />
          <GuestTableParticipants
            participants={displayView.participants}
            viewerId={viewerId ?? null}
            t={t}
            menuItems={menuItems}
            locale={locale}
            onOpen={setOpenGuestId}
          />
          <GuestTableSharedItems
            items={displayView.sharedItems}
            participants={displayView.participants}
            currency={displayView.currency}
            locale={locale}
            t={t}
            busy={busy}
            stale={loading || error}
            onSave={onSaveAllocation}
          />
            </>
          )}
        </>
      ) : null}
      {openGuest || !onAddDish ? null : (
        <div className="guest-table-action">
          <button type="button" disabled={loading || error} onClick={onAddDish}>{t.guest.tableView.addShared}</button>
        </div>
      )}
    </section>
  );
}
