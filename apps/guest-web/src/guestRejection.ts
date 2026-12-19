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
  },
  menuItems: GuestMenuItem[],
): GuestMenuItem | null {
  const rejectedItem = menuItems.find((item) => item.id === rejected.menuItemId)
    ?? menuItems.find((item) => item.name === rejected.name);
  if (!rejectedItem) return null;
  const blocked = blockedAllergens(rejected, rejectedItem);
  const allergySensitive = rejected.allergyFlag === true || blocked.size > 0;
  const candidates = menuItems.filter((item) => {
    if (!item.available || item.hidden || item.id === rejectedItem.id) return false;
    if (item.categoryId !== rejectedItem.categoryId) return false;
    if (!allergySensitive) return true;
    if (item.allergenDataStatus === "UNKNOWN" || item.allergenDataStatus === "PARTIAL") return false;
    const itemAllergens = [...(item.allergens ?? []), ...(item.mayContain ?? [])].map(allergenKey);
    return itemAllergens.every((id) => !blocked.has(id));
  }).sort((left, right) => left.name.localeCompare(right.name));
  return candidates[0] ?? null;
}
