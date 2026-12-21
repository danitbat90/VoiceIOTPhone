import type { GuestMenuItem } from "./entryFlow";

const REASON_MAX = 200;

export function recordedRejectionReason(value: unknown): string | null {
  const reason = String(value ?? "").trim();
  return reason ? reason.slice(0, REASON_MAX) : null;
}

function allergenKey(value: string): string {
  return value.trim().toLowerCase();
}

function blockedAllergens(rejected: {
  allergens?: string[];
  guestAllergens?: string[];
}, item?: GuestMenuItem): Set<string> {
  return new Set([
    ...(rejected.allergens ?? []),
    ...(rejected.guestAllergens ?? []),
    ...(item?.allergens ?? []),
  ].map(allergenKey).filter(Boolean));
}

/** Suggest another dish only when the loaded menu can ground a same-category, available option. */
export function groundedSafeAlternative(
  rejected: {
    menuItemId?: string;
    name: string;
    allergens?: string[];
    guestAllergens?: string[];
    allergyFlag?: boolean;
    allergyText?: string;
    hasUnverifiedAllergy?: boolean;
  },
  menuItems: GuestMenuItem[],
): GuestMenuItem | null {
  const rejectedItem = menuItems.find((item) => item.id === rejected.menuItemId)
    ?? menuItems.find((item) => item.name === rejected.name);
  if (!rejectedItem) return null;
  // A rejection without its verified allergy context cannot justify an alternative.
  // Free-text disclosures cannot be matched to the menu's predefined allergen codes.
  if (rejected.allergyFlag === undefined || rejected.allergyText?.trim() || rejected.hasUnverifiedAllergy === true) return null;
  if (rejected.allergyFlag && (rejected.hasUnverifiedAllergy !== false || !rejected.guestAllergens?.length)) return null;
  const blocked = blockedAllergens(rejected, rejectedItem);
  const allergySensitive = rejected.allergyFlag || blocked.size > 0;
  const candidates = menuItems.filter((item) => {
    if (!item.available || item.hidden || item.id === rejectedItem.id || item.stockStatus === "HIDDEN" || item.stockStatus === "OUT_OF_STOCK") return false;
    if (item.stockStatus === "LIMITED" && Number(item.remainingQuantity ?? item.stockLeft ?? 0) <= 0) return false;
    if (item.categoryId !== rejectedItem.categoryId) return false;
    if (!allergySensitive) return true;
    if (item.allergenDataStatus !== "VERIFIED") return false;
    const itemAllergens = [...(item.allergens ?? []), ...(item.mayContain ?? [])].map(allergenKey);
    return itemAllergens.every((id) => !blocked.has(id));
  }).sort((left, right) => left.name.localeCompare(right.name));
  return candidates[0] ?? null;
}
