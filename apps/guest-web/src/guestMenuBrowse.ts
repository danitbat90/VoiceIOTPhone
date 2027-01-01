import { menuDisplayName } from "@voice-iot-waiter/firebase-data";
import { MESSAGES, type Messages } from "@voice-iot-waiter/i18n";
import type { GuestCartLine, GuestMenuCategory, GuestMenuItem, GuestTableView } from "./entryFlow";

export type DishStockState = "hidden" | "out" | "limited" | "available";

export interface MenuBrowseFilters {
  query: string;
  categoryId: string | null;
  vegOnly: boolean;
  hiddenAllergens: string[];
}

/** Same ids as guest.allergenLabels. The server allow-list in functions/guestAllergens.js must stay in this order. */
export const GUEST_ALLERGEN_IDS: Array<keyof Messages["guest"]["allergenLabels"]> = Object.keys(
  MESSAGES.en.guest.allergenLabels,
) as Array<keyof Messages["guest"]["allergenLabels"]>;

const DIETARY_TAGS = ["vegan", "vegetarian", "gluten-free", "dairy", "fish", "pescatarian"] as const;

function normalizeTag(value: string): string {
  return value.trim().toLowerCase();
}

function allergenOverlaps(candidate: string, allergen: string): boolean {
  return candidate === allergen || candidate.includes(allergen) || allergen.includes(candidate);
}

function remainingCount(item: GuestMenuItem): number | null {
  if (typeof item.remainingQuantity === "number" && Number.isFinite(item.remainingQuantity)) {
    return item.remainingQuantity;
  }
  if (item.stockStatus === "LIMITED" && typeof item.stockLeft === "number" && Number.isFinite(item.stockLeft)) {
    return item.stockLeft;
  }
  return null;
}

export function quantityCap(item: GuestMenuItem): number {
  const remaining = remainingCount(item);
  if (remaining != null) {
    return Math.max(0, Math.min(20, Math.floor(remaining)));
  }
  return 20;
}

/** Limited stock is shown only when the payload includes a real remaining count. */
export function dishStockState(item: GuestMenuItem): DishStockState {
  if (item.hidden || item.stockStatus === "HIDDEN") return "hidden";
  if (item.stockStatus === "OUT_OF_STOCK") return "out";
  const remaining = remainingCount(item);
  const hasRemaining = remaining != null;
  if (hasRemaining && remaining <= 0) return "out";
  if (!item.available) return "out";
  if (item.stockStatus === "LIMITED" || (hasRemaining && remaining > 0)) return "limited";
  return "available";
}

export function categoryScopeIds(categories: GuestMenuCategory[], categoryId: string | null): Set<string> | null {
  if (!categoryId) return null;
  const ids = new Set<string>();
  const walk = (id: string) => {
    if (ids.has(id)) return;
    ids.add(id);
    for (const category of categories) {
      if ((category.parentCategoryId ?? "").trim() === id) walk(category.id);
    }
  };
  walk(categoryId);
  return ids;
}

const SERVICE_CATEGORY_NAME = /בקשות?\s*שירות|service\s*requests?/i;

export function isServiceRequestItem(item: GuestMenuItem): boolean {
  return (item.dietaryTags ?? []).some((tag) => normalizeTag(tag) === "service-request");
}

/** A service category is named as one, or holds items tagged service-request. */
export function isServiceCategory(
  category: GuestMenuCategory,
  categories: GuestMenuCategory[],
  items: GuestMenuItem[],
): boolean {
  if (SERVICE_CATEGORY_NAME.test(category.name)) return true;
  const scope = categoryScopeIds(categories, category.id);
  if (!scope) return false;
  return items.some((item) => !item.hidden && scope.has(item.categoryId) && isServiceRequestItem(item));
}

export function topLevelCategories(categories: GuestMenuCategory[]): GuestMenuCategory[] {
  const ids = new Set(categories.map((category) => category.id));
  return [...categories]
    .filter((category) => {
      const parentId = (category.parentCategoryId ?? "").trim();
      return !parentId || !ids.has(parentId);
    })
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
}

export function childCategories(categories: GuestMenuCategory[], parentId: string): GuestMenuCategory[] {
  return categories
    .filter((category) => (category.parentCategoryId ?? "").trim() === parentId)
    .sort((left, right) => left.sortOrder - right.sortOrder || left.name.localeCompare(right.name));
}

export function topLevelIdFor(categories: GuestMenuCategory[], categoryId: string | null): string | null {
  if (!categoryId) return null;
  return topLevelCategories(categories).find((category) => categoryScopeIds(categories, category.id)?.has(categoryId))?.id ?? null;
}

export function dishMatchesQuery(item: GuestMenuItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [item.name, item.description, ...Object.values(item.localizedNames ?? {})].join(" ").toLowerCase();
  return haystack.includes(needle);
}

export function shownDishName(
  storedName: string,
  items: Array<Pick<GuestMenuItem, "id" | "name" | "localizedNames">>,
  locale: string,
  menuItemId?: string | null,
): string {
  const id = String(menuItemId ?? "").trim();
  const match = (id ? items.find((item) => item.id === id) : undefined)
    ?? items.find((item) => item.name === storedName);
  if (match) return menuDisplayName(match.name, match.localizedNames, locale);
  if (storedName.includes(", ")) {
    const parts = storedName.split(", ").map((part) => {
      const hit = items.find((item) => item.name === part);
      return hit ? menuDisplayName(hit.name, hit.localizedNames, locale) : "";
    });
    if (parts.every(Boolean)) return parts.join(", ");
  }
  return storedName;
}

export function localizeGuestTableNames(view: GuestTableView, items: GuestMenuItem[], locale: string): GuestTableView {
  const label = (name: string, menuItemId?: string) => shownDishName(name, items, locale, menuItemId);
  return {
    ...view,
    participants: view.participants.map((participant) => ({
      ...participant,
      dishes: participant.dishes.map((dish) => ({ ...dish, name: label(dish.name, dish.menuItemId) })),
    })),
    sharedItems: view.sharedItems.map((item) => ({ ...item, name: label(item.name, item.menuItemId) })),
  };
}

/** Vegetarian / vegan comes only from dietaryTags, never from the dish name. */
export function isVegOrVegan(item: GuestMenuItem): boolean {
  const tags = new Set((item.dietaryTags ?? []).map(normalizeTag));
  return tags.has("vegetarian") || tags.has("vegan");
}

/**
 * Hide a dish when listed allergens overlap the guest's session selection.
 * Dishes with no listed allergens stay visible. A missing or unverified status
 * is never treated as proof that the dish is safe.
 */
export function matchesAllergenFilter(item: GuestMenuItem, hiddenAllergens: string[]): boolean {
  const selected = hiddenAllergens.map(normalizeTag).filter(Boolean);
  if (selected.length === 0) return true;
  const known = [...(item.allergens ?? []), ...(item.mayContain ?? [])].map(normalizeTag).filter(Boolean);
  const listed = selected.some((allergen) => known.some((candidate) => allergenOverlaps(candidate, allergen)));
  return !listed;
}

export function allergenNotice(item: GuestMenuItem): "partial" | "unverified" | null {
  const status = item.allergenDataStatus ?? "UNKNOWN";
  if (status === "VERIFIED") return null;
  if (status === "PARTIAL") return "partial";
  return "unverified";
}

export function dietaryTagIds(item: GuestMenuItem): string[] {
  const tags = new Set((item.dietaryTags ?? []).map(normalizeTag));
  return DIETARY_TAGS.filter((tag) => tags.has(tag));
}

/** Allergen pills are shown only for partial or verified lists. */
export function displayedAllergenTags(item: GuestMenuItem): string[] {
  const status = item.allergenDataStatus ?? "UNKNOWN";
  if (status !== "VERIFIED" && status !== "PARTIAL") return [];
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const value of [...(item.allergens ?? []), ...(item.mayContain ?? [])]) {
    const tag = normalizeTag(value);
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

export function allergenPickerOptions(items: GuestMenuItem[]): string[] {
  const values = new Set<string>(GUEST_ALLERGEN_IDS);
  for (const item of items) {
    if (item.hidden || dishStockState(item) === "hidden") continue;
    const status = item.allergenDataStatus ?? "UNKNOWN";
    if (status !== "VERIFIED" && status !== "PARTIAL") continue;
    for (const value of [...(item.allergens ?? []), ...(item.mayContain ?? [])]) {
      const tag = normalizeTag(value);
      if (tag) values.add(tag);
    }
  }
  return [...values].sort((left, right) => left.localeCompare(right));
}

export function categoryDishCount(items: GuestMenuItem[], categories: GuestMenuCategory[], categoryId: string): number {
  const scope = categoryScopeIds(categories, categoryId);
  if (!scope) return 0;
  return items.filter((item) => !item.hidden && scope.has(item.categoryId)).length;
}

export function visibleMenuItems(
  menu: { categories: GuestMenuCategory[]; items: GuestMenuItem[] },
  filters: MenuBrowseFilters,
): GuestMenuItem[] {
  const scope = filters.query.trim() ? null : categoryScopeIds(menu.categories, filters.categoryId);
  const categoryOrder = new Map(menu.categories.map((category) => [category.id, category.sortOrder]));
  return menu.items
    .filter((item) => dishStockState(item) !== "hidden")
    .filter((item) => !scope || scope.has(item.categoryId))
    .filter((item) => dishMatchesQuery(item, filters.query))
    .filter((item) => !filters.vegOnly || isVegOrVegan(item))
    .filter((item) => matchesAllergenFilter(item, filters.hiddenAllergens))
    .sort((left, right) => {
      const order = (categoryOrder.get(left.categoryId) ?? 0) - (categoryOrder.get(right.categoryId) ?? 0);
      if (order) return order;
      return left.name.localeCompare(right.name);
    });
}

export function itemCartQuantity(cart: GuestCartLine[], itemId: string): number {
  return cart
    .filter((line) => line.menuItemId === itemId)
    .reduce((sum, line) => sum + Math.max(0, line.quantity || 0), 0);
}

export function cartItemCount(cart: GuestCartLine[]): number {
  return cart.reduce((sum, line) => sum + Math.max(0, line.quantity || 0), 0);
}

export function lineUnitPrice(item: GuestMenuItem | undefined, line: GuestCartLine): number | null {
  if (!item || item.price === null || !Number.isFinite(item.price)) return null;
  const selected = new Set(line.modifierOptionIds);
  let extras = 0;
  for (const group of item.modifierGroups ?? []) {
    for (const option of group.options) {
      if (selected.has(option.id) && Number.isFinite(option.priceDelta)) extras += option.priceDelta;
    }
  }
  return item.price + extras;
}

export function cartTotalAmount(cart: GuestCartLine[], items: GuestMenuItem[]): number | null {
  const byId = new Map(items.map((item) => [item.id, item]));
  let total = 0;
  let priced = false;
  for (const line of cart) {
    const unit = lineUnitPrice(byId.get(line.menuItemId), line);
    if (unit === null) continue;
    priced = true;
    total += unit * Math.max(0, line.quantity || 0);
  }
  return priced ? total : null;
}
