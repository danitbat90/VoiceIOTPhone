import { menuDisplayName } from "@voice-iot-waiter/firebase-data";
import type { Messages } from "@voice-iot-waiter/i18n";
import { useState } from "react";
import type { GuestCartLine, GuestJoinResult, GuestMenuItem } from "./entryFlow";
import {
  allergenNotice,
  dietaryTagIds,
  dishStockState,
  displayedAllergenTags,
  itemCartQuantity,
  quantityCap,
} from "./guestMenuBrowse";

function tagLabel(labels: object, id: string): string {
  const value = (labels as Record<string, string>)[id];
  return value ?? id;
}

export function GuestDishCard({
  item,
  visit,
  currency,
  locale,
  cart,
  addingId,
  canOrder,
  usingDraftCart,
  t,
  formatPrice,
  onOpen,
  onQuickAdd,
  onAdjust,
}: {
  item: GuestMenuItem;
  visit: GuestJoinResult;
  currency: string;
  locale: string;
  cart: GuestCartLine[];
  addingId: string | null;
  canOrder: boolean;
  usingDraftCart: boolean;
  t: Messages;
  formatPrice: (price: number | null, currency: string, locale: string) => string | null;
  onOpen: (item: GuestMenuItem) => void;
  onQuickAdd: (visit: GuestJoinResult, item: GuestMenuItem) => void;
  onAdjust: (visit: GuestJoinResult, item: GuestMenuItem, delta: number) => void;
}) {
  const stock = dishStockState(item);
  if (stock === "hidden") return null;
  const out = stock === "out";
  const price = formatPrice(item.price, item.currency || currency, locale);
  const draftQty = itemCartQuantity(cart, item.id);
  const inCart = usingDraftCart && draftQty > 0;
  const cap = quantityCap(item);
  const notice = allergenNotice(item);
  const diets = dietaryTagIds(item);
  const allergens = displayedAllergenTags(item);
  const title = menuDisplayName(item.name, item.localizedNames, locale);
  return (
    <li className={out ? "guest-item is-unavailable" : "guest-item"} data-stock={stock}>
      <FoodImage src={item.imageUrl} alt={title} />
      <div className="guest-item-body">
        <button
          type="button"
          className="guest-item-main"
          disabled={addingId === item.id}
          onClick={() => onOpen(item)}
        >
          <span className="guest-item-copy">
            <span className="guest-item-name">{title}</span>
            {stock === "limited" && typeof item.remainingQuantity === "number" ? (
              <span className="guest-stock-note">{t.guest.onlyLeft(item.remainingQuantity)}</span>
            ) : null}
            {item.description ? <span className="guest-item-description">{item.localizedDescriptions?.[locale] || item.description}</span> : null}
          </span>
        </button>
        {price ? <p className="guest-price">{price}</p> : null}
        {diets.length || allergens.length || notice ? (
          <span className="guest-tags">
            {diets.map((tag) => <span key={tag} className="guest-tag is-diet">{tagLabel(t.guest.dietaryLabels, tag)}</span>)}
            {allergens.map((tag) => <span key={tag} className="guest-tag is-allergen">{tagLabel(t.guest.allergenLabels, tag)}</span>)}
            {notice === "partial" ? <span className="guest-tag is-warning">{t.guest.allergensPartial}</span> : null}
            {notice === "unverified" ? <span className="guest-tag is-warning">{t.guest.allergensUnverified}</span> : null}
          </span>
        ) : null}
        {!out && canOrder ? (
          <div className="guest-item-actions">
            {inCart ? (
              <div className="guest-stepper" role="group" aria-label={t.guest.quantity}>
                <button
                  type="button"
                  aria-label={t.guest.decreaseQuantity}
                  disabled={addingId === item.id}
                  onClick={() => onAdjust(visit, item, -1)}
                >
                  −
                </button>
                <span>{draftQty}</span>
                <button
                  type="button"
                  aria-label={t.guest.increaseQuantity}
                  disabled={addingId === item.id || draftQty >= cap}
                  onClick={() => onAdjust(visit, item, 1)}
                >
                  +
                </button>
              </div>
            ) : (
              <button type="button" className="guest-add" disabled={addingId === item.id} onClick={() => onQuickAdd(visit, item)}>
                {addingId === item.id ? t.guest.adding : t.guest.add}
              </button>
            )}
          </div>
        ) : out ? <p className="guest-out-label">{t.guest.unavailableItem}</p> : null}
      </div>
    </li>
  );
}

function FoodImage({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  const photo = src.trim();
  if (!photo || failed) return <div className="guest-photo-fallback" aria-hidden="true" />;
  return <img src={photo} alt={alt} onError={() => setFailed(true)} />;
}
