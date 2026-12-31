import { MESSAGES, type Messages } from "@voice-iot-waiter/i18n";
import type { GuestCartLine, GuestMenuItem, GuestMenuModifierGroup } from "./entryFlow";
import { dishStockState } from "./guestMenuBrowse";

/** Same ids as guest.allergenLabels. The server allow-list in functions/guestAllergens.js must stay in this order. */
export const GUEST_ALLERGEN_IDS: Array<keyof Messages["guest"]["allergenLabels"]> = Object.keys(
  MESSAGES.en.guest.allergenLabels,
) as Array<keyof Messages["guest"]["allergenLabels"]>;

/** Kitchen notes are stored on the cart line and trimmed to the server limit. */
export const DISH_NOTE_LIMIT = 500;

export interface DishDraft {
  quantity: number;
  optionsByGroup: Record<string, string[]>;
  notes: string;
  allergyFlag: boolean;
  guestAllergens: string[];
  allergyText: string;
  forTheTable: boolean;
}

export interface ModifierGroupRule {
  min: number;
  max: number;
  required: boolean;
  /** Required single choice uses the doneness buttons. Everything else is a checkbox row. */
  control: "choice" | "check";
}

export type DishDraftIssue = "required" | "limit" | "unavailable" | "stock";

export function blankDraft(forTheTable: boolean): DishDraft {
  return { quantity: 1, optionsByGroup: {}, notes: "", allergyFlag: false, guestAllergens: [], allergyText: "", forTheTable };
}

export function groupRule(group: GuestMenuModifierGroup): ModifierGroupRule {
  const optionCount = group.options.length;
  const min = Math.max(0, Number(group.minSelections ?? (group.required ? 1 : 0)) || 0);
  const max = Math.max(min, Number(group.maxSelections ?? optionCount) || 0);
  const required = min > 0;
  return { min, max, required, control: required && max <= 1 ? "choice" : "check" };
}

export function availableOptionIds(group: GuestMenuModifierGroup): Set<string> {
  return new Set(group.options.filter((option) => option.available !== false).map((option) => option.id));
}

export function selectionFromCart(item: GuestMenuItem, line: GuestCartLine): DishDraft {
  const selected = new Set(line.modifierOptionIds);
  const optionsByGroup: Record<string, string[]> = {};
  for (const group of item.modifierGroups ?? []) {
    const available = availableOptionIds(group);
    optionsByGroup[group.id] = group.options
      .filter((option) => selected.has(option.id) && available.has(option.id))
      .map((option) => option.id);
  }
  return {
    quantity: Math.max(1, line.quantity || 1),
    optionsByGroup,
    notes: (line.notes ?? "").slice(0, DISH_NOTE_LIMIT),
    ...allergenDraft(line.allergyFlag === true, line.guestAllergens ?? []),
    allergyText: line.allergyText ?? "",
    forTheTable: false,
  };
}

export function orderedGuestAllergens(ids: readonly string[]): Array<keyof Messages["guest"]["allergenLabels"]> {
  const selected = new Set(ids.map((id) => id.trim().toLowerCase()).filter(Boolean));
  return GUEST_ALLERGEN_IDS.filter((id) => selected.has(id));
}

function allergenDraft(allergyFlag: boolean, ids: readonly string[]): Pick<DishDraft, "allergyFlag" | "guestAllergens"> {
  const guestAllergens = orderedGuestAllergens(ids);
  return { allergyFlag: allergyFlag || guestAllergens.length > 0, guestAllergens };
}

export function toggleGuestAllergen(current: readonly string[], id: string): Array<keyof Messages["guest"]["allergenLabels"]> {
  const known = orderedGuestAllergens(current);
  const key = id.trim().toLowerCase();
  if (!GUEST_ALLERGEN_IDS.some((entry) => entry === key)) return known;
  return known.some((entry) => entry === key)
    ? known.filter((entry) => entry !== key)
    : orderedGuestAllergens([...known, key]);
}

export function toggleGroupOption(
  group: GuestMenuModifierGroup,
  current: string[],
  optionId: string,
): { next: string[]; rejected: boolean } {
  const available = availableOptionIds(group);
  if (!available.has(optionId)) return { next: current, rejected: true };
  const rule = groupRule(group);
  const selected = current.filter((id) => available.has(id));
  if (selected.includes(optionId)) {
    if (rule.min > 0 && selected.length <= rule.min && rule.control === "choice") {
      return { next: selected, rejected: false };
    }
    return { next: selected.filter((id) => id !== optionId), rejected: false };
  }
  if (rule.max <= 1) return { next: [optionId], rejected: false };
  if (selected.length >= rule.max) return { next: selected, rejected: true };
  return { next: [...selected, optionId], rejected: false };
}

export function draftOptionIds(item: GuestMenuItem, draft: DishDraft): string[] {
  const ids: string[] = [];
  for (const group of item.modifierGroups ?? []) {
    const available = availableOptionIds(group);
    for (const id of draft.optionsByGroup[group.id] ?? []) {
      if (available.has(id)) ids.push(id);
    }
  }
  return ids;
}

export function selectedOptionNames(item: GuestMenuItem | undefined, optionIds: string[], locale = "he"): string[] {
  if (!item) return [];
  const selected = new Set(optionIds);
  const names: string[] = [];
  for (const group of item.modifierGroups ?? []) {
    for (const option of group.options) {
      if (selected.has(option.id)) names.push(option.localizedNames?.[locale] || option.name);
    }
  }
  return names;
}

export function draftIssue(item: GuestMenuItem, draft: DishDraft): DishDraftIssue | null {
  const stock = dishStockState(item);
  if (stock === "out" || stock === "hidden") return "stock";
  for (const group of item.modifierGroups ?? []) {
    const rule = groupRule(group);
    const available = availableOptionIds(group);
    const raw = draft.optionsByGroup[group.id] ?? [];
    if (raw.some((id) => !available.has(id))) return "unavailable";
    const selected = raw.filter((id) => available.has(id));
    if (selected.length > rule.max) return "limit";
    if (selected.length < rule.min) return "required";
  }
  return null;
}

export function draftUnitPrice(item: GuestMenuItem, draft: DishDraft): number | null {
  if (item.price === null || !Number.isFinite(item.price)) return null;
  const selected = new Set(draftOptionIds(item, draft));
  let extras = 0;
  for (const group of item.modifierGroups ?? []) {
    for (const option of group.options) {
      if (selected.has(option.id) && Number.isFinite(option.priceDelta)) extras += option.priceDelta;
    }
  }
  return item.price + extras;
}

export function draftLineTotal(item: GuestMenuItem, draft: DishDraft): number | null {
  const unit = draftUnitPrice(item, draft);
  if (unit === null) return null;
  const quantity = Math.max(1, draft.quantity || 1);
  return unit * quantity;
}

export function clampDishNote(notes: string): string {
  return notes.slice(0, DISH_NOTE_LIMIT).trim();
}
