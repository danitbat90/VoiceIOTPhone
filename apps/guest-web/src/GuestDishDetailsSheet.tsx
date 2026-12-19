import { menuDisplayName } from "@voice-iot-waiter/firebase-data";
import { useI18n } from "@voice-iot-waiter/i18n";
import { useId, useLayoutEffect, useRef, useState } from "react";
import type { GuestDrinkTiming, GuestMenuItem } from "./entryFlow";
import { formatMenuPrice } from "./entryFlow";
import {
  DISH_NOTE_LIMIT,
  GUEST_ALLERGEN_IDS,
  type DishDraft,
  draftIssue,
  draftLineTotal,
  groupRule,
  toggleGroupOption,
  toggleGuestAllergen,
} from "./guestDishDetails";
import { dishStockState } from "./guestMenuBrowse";

export function GuestDishDetailsSheet({
  item,
  currency,
  locale,
  initial,
  editing,
  busy,
  canShare,
  sharedTimingChoices,
  error,
  onClose,
  onAskGaia,
  onSubmit,
}: {
  item: GuestMenuItem;
  currency: string;
  locale: string;
  initial: DishDraft;
  editing: boolean;
  busy: boolean;
  canShare: boolean;
  sharedTimingChoices: ReadonlyArray<readonly [GuestDrinkTiming, string]>;
  error: string | null;
  onClose: () => void;
  onAskGaia: (name: string) => void;
  onSubmit: (draft: DishDraft, timing?: GuestDrinkTiming) => Promise<boolean>;
}) {
  const { t, dir } = useI18n();
  const titleId = useId();
  const noteId = useId();
  const [draft, setDraft] = useState(initial);
  const [sharedTiming, setSharedTiming] = useState<GuestDrinkTiming>();
  const sharedDrink = item.isDrink && draft.forTheTable && !editing;
  const timing = sharedDrink
    ? sharedTimingChoices.length === 1 ? sharedTimingChoices[0][0] : sharedTimingChoices.find(([id]) => id === sharedTiming)?.[0]
    : undefined;
  const [attempted, setAttempted] = useState(false);
  const [limitGroupId, setLimitGroupId] = useState<string | null>(null);
  const stock = dishStockState(item);
  const out = stock === "out" || stock === "hidden";
  const title = menuDisplayName(item.name, item.localizedNames, locale);
  const issue = draftIssue(item, draft);
  const total = draftLineTotal(item, draft);
  const totalLabel = formatMenuPrice(total, item.currency || currency, locale);
  const actionLabel = editing
    ? (totalLabel ? t.guest.updateDishPriced(totalLabel) : t.guest.updateDish)
    : (totalLabel ? t.guest.addToOrderPriced(totalLabel) : t.guest.addToOrder);
  const baseLabel = formatMenuPrice(item.price, item.currency || currency, locale);

  const dialogRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    const opener = document.activeElement;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    dialog.querySelector<HTMLHeadingElement>("h2")?.focus();
    return () => {
      dialog.close?.();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  function choose(groupId: string, optionId: string) {
    const group = (item.modifierGroups ?? []).find((candidate) => candidate.id === groupId);
    if (!group || out) return;
    const result = toggleGroupOption(group, draft.optionsByGroup[groupId] ?? [], optionId);
    setLimitGroupId(result.rejected ? groupId : null);
    setDraft((current) => ({
      ...current,
      optionsByGroup: { ...current.optionsByGroup, [groupId]: result.next },
    }));
  }

  async function submit() {
    setAttempted(true);
    if (issue || busy || (sharedDrink && !timing)) return;
    const saved = await onSubmit(draft, timing);
    if (saved) onClose();
  }

  return (
    <dialog ref={dialogRef} className="guest-dish-backdrop" data-stock={stock} dir={dir} role="dialog" aria-labelledby={titleId} aria-modal="true"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); if (!busy) onClose(); }
        if (event.key !== "Tab") return;
        const controls = event.currentTarget.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)");
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && (event.target === first || event.target === document.getElementById(titleId))) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && event.target === last) {
          event.preventDefault();
          first?.focus();
        }
      }}
      onClick={() => { if (!busy) onClose(); }}>
      <section
        className="guest-dish-sheet"
        dir={dir}
        data-stock={stock}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="guest-dish-head">
          <DishPhoto src={item.imageUrl} alt={title} />
          <div className="guest-dish-copy">
            <h2 id={titleId} tabIndex={-1}>{title}</h2>
            {item.description ? <p>{item.description}</p> : null}
            <div className="guest-dish-meta">
              {baseLabel ? <span className="guest-dish-price">{baseLabel}</span> : null}
              <button type="button" className="guest-dish-ask" disabled={busy} onClick={() => onAskGaia(title)}>
                {t.guest.askGaia}
              </button>
            </div>
          </div>
          <button type="button" className="guest-dish-close" disabled={busy} aria-label={t.guest.closeChat} onClick={onClose}>×</button>
        </header>
        {out ? <p className="guest-dish-feedback" role="status">{t.guest.dishOutOfStock}</p> : null}
        {(item.modifierGroups ?? []).map((group) => {
          const rule = groupRule(group);
          const selected = new Set(draft.optionsByGroup[group.id] ?? []);
          const badge = rule.required
            ? (rule.min === rule.max ? t.guest.requiredChoice(rule.min) : t.guest.requiredChoiceRange(rule.min, rule.max))
            : t.guest.optionalChoice;
          return (
            <fieldset key={group.id} className="guest-dish-group" disabled={out || busy}>
              <legend className="guest-dish-group-head">
                <span>{group.name || t.guest.options}</span>
                <span className="guest-dish-badge">{badge}</span>
              </legend>
              <div className={rule.control === "choice" ? "guest-dish-choices" : "guest-dish-checks"}>
                {group.options.map((option) => {
                  const on = selected.has(option.id);
                  const price = option.priceDelta > 0
                    ? formatMenuPrice(option.priceDelta, item.currency || currency, locale)
                    : null;
                  if (rule.control === "choice") {
                    return (
                      <button
                        key={option.id}
                        type="button"
                        className="guest-dish-choice"
                        aria-pressed={on}
                        disabled={out || option.available === false}
                        onClick={() => choose(group.id, option.id)}
                      >
                        <span>{option.name}</span>
                        {price ? <span className="guest-dish-extra">+{price}</span> : null}
                        {on ? <span aria-hidden="true">✓</span> : null}
                      </button>
                    );
                  }
                  return (
                    <button
                      key={option.id}
                      type="button"
                      className="guest-dish-check"
                      role="checkbox"
                      aria-checked={on}
                      disabled={out || option.available === false}
                      onClick={() => choose(group.id, option.id)}
                    >
                      <span className="guest-dish-check-copy">
                        <span className="guest-dish-tick" aria-hidden="true">{on ? "✓" : ""}</span>
                        <span>{option.name}</span>
                      </span>
                      {price ? <span className="guest-dish-extra">+{price}</span> : null}
                    </button>
                  );
                })}
              </div>
              {limitGroupId === group.id ? <p className="guest-dish-feedback" role="alert">{t.guest.optionLimit}</p> : null}
            </fieldset>
          );
        })}
        <button
          type="button"
          className="guest-dish-allergy"
          role="switch"
          aria-checked={draft.allergyFlag}
          disabled={out}
          onClick={() => setDraft((current) => ({
            ...current,
            allergyFlag: !current.allergyFlag,
            guestAllergens: current.allergyFlag ? [] : current.guestAllergens,
            allergyText: current.allergyFlag ? "" : current.allergyText,
          }))}
        >
          <ShieldMark />
          <span>
            <strong>{t.guest.allergyFlagDetail}</strong>
            <small>{t.guest.allergyFlagAuto}</small>
          </span>
          <span className="guest-dish-switch" aria-hidden="true" />
        </button>
        {draft.allergyFlag ? (
          <div className="guest-dish-allergens" role="group" aria-label={t.guest.allergyAllergens}>
            {GUEST_ALLERGEN_IDS.map((id) => (
              <button
                key={id}
                type="button"
                className="guest-dish-allergen"
                role="checkbox"
                aria-checked={draft.guestAllergens.includes(id)}
                disabled={out}
                onClick={() => setDraft((current) => ({
                  ...current,
                  allergyFlag: true,
                  guestAllergens: toggleGuestAllergen(current.guestAllergens, id),
                }))}
              >
                {t.guest.allergenLabels[id]}
              </button>
            ))}
          </div>
        ) : null}
        {draft.allergyFlag ? (
          <div className="guest-dish-note-row">
            <label>
              {t.guest.allergyTextLabel}
              <input value={draft.allergyText} maxLength={160} disabled={out}
                onChange={(event) => setDraft((current) => ({ ...current, allergyText: event.target.value }))} />
            </label>
            <small>{t.guest.allergyTextHint}</small>
          </div>
        ) : null}
        <div className="guest-dish-note-row">
          <label className="guest-sr" htmlFor={noteId}>{t.guest.kitchenNoteLabel}</label>
          <input
            id={noteId}
            value={draft.notes}
            maxLength={DISH_NOTE_LIMIT}
            placeholder={t.guest.kitchenNote}
            disabled={out}
            onChange={(event) => setDraft((current) => ({ ...current, notes: event.target.value }))}
          />
          {canShare ? (
            <button
              type="button"
              className="guest-dish-table"
              aria-pressed={draft.forTheTable}
              disabled={out}
              onClick={() => setDraft((current) => ({ ...current, forTheTable: !current.forTheTable }))}
            >
              <TableMark />
              {t.guest.forTheTable}
            </button>
          ) : null}
        </div>
        {sharedDrink && sharedTimingChoices.length > 1 ? (
          <div className="guest-drink-timing" role="group" aria-label={t.guest.drinkTiming}>
            <p>{t.guest.drinkTiming}</p>
            {sharedTimingChoices.map(([value, label]) =>
              <button type="button" className="guest-chip" key={value} aria-pressed={value === timing}
                disabled={busy} onClick={() => setSharedTiming(value)}>{label}</button>)}
          </div>
        ) : null}
        {sharedDrink && !sharedTimingChoices.length && <p role="alert">{t.guest.billUnavailable}</p>}
        {attempted && issue === "required" ? <p className="guest-dish-feedback" role="alert">{t.guest.chooseRequired}</p> : null}
        {attempted && issue === "unavailable" ? <p className="guest-dish-feedback" role="alert">{t.guest.optionLimit}</p> : null}
        {error ? <p className="guest-dish-feedback" role="alert">{error}</p> : null}
        <button type="button" className="guest-dish-submit" disabled={out || busy || (sharedDrink && !timing)} onClick={() => void submit()}>
          {busy ? t.guest.adding : actionLabel}
        </button>
      </section>
    </dialog>
  );
}

function DishPhoto({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const photo = src.trim();
  if (!photo || failed) return <div className="guest-dish-photo guest-photo-fallback" aria-hidden="true" />;
  return <img className="guest-dish-photo" src={photo} alt={alt} onError={() => setFailed(true)} />;
}

function ShieldMark() {
  return (
    <svg className="guest-dish-shield" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path fill="currentColor" d="M12 2.5 4.5 5.4v6.2c0 4.6 3.1 8.2 7.5 9.9 4.4-1.7 7.5-5.3 7.5-9.9V5.4L12 2.5Zm0 2.2 5.5 2.2v4.7c0 3.5-2.2 6.4-5.5 7.8-3.3-1.4-5.5-4.3-5.5-7.8V6.9L12 4.7Z" />
    </svg>
  );
}

function TableMark() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <circle cx="8" cy="8" r="2.2" fill="currentColor" />
      <circle cx="16" cy="8" r="2.2" fill="currentColor" />
      <path fill="currentColor" d="M4.5 18.5v-1.2c0-2 2.4-3.3 5.5-3.3s5.5 1.3 5.5 3.3v1.2H4.5Zm8.2 0v-1c0-1.3 1.6-2.2 3.6-2.2 1.8 0 3.2.7 3.2 2v1.2h-6.8Z" />
    </svg>
  );
}
