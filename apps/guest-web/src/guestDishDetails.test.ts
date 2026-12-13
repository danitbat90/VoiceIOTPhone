import { MESSAGES } from "@voice-iot-waiter/i18n";
import { describe, expect, it } from "vitest";
import type { GuestMenuItem, GuestMenuModifierGroup } from "./entryFlow";
import {
  GUEST_ALLERGEN_IDS,
  blankDraft,
  draftIssue,
  draftLineTotal,
  draftOptionIds,
  groupRule,
  orderedGuestAllergens,
  selectionFromCart,
  toggleGroupOption,
  toggleGuestAllergen,
} from "./guestDishDetails";

function group(partial: Partial<GuestMenuModifierGroup> & Pick<GuestMenuModifierGroup, "id" | "options">): GuestMenuModifierGroup {
  return {
    name: partial.id,
    required: false,
    minSelections: 0,
    maxSelections: 1,
    ...partial,
  };
}

const steak: GuestMenuItem = {
  id: "steak",
  categoryId: "mains",
  name: "Entrecote",
  description: "Grilled",
  price: 118,
  currency: "ILS",
  imageUrl: "",
  available: true,
  modifierGroups: [
    group({
      id: "doneness",
      name: "Doneness",
      required: true,
      minSelections: 1,
      maxSelections: 1,
      options: [
        { id: "mr", name: "Medium rare", priceDelta: 0, available: true },
        { id: "m", name: "Medium", priceDelta: 0, available: true },
        { id: "off", name: "Sold out cut", priceDelta: 0, available: false },
      ],
    }),
    group({
      id: "extras",
      name: "Paid extras",
      required: false,
      minSelections: 0,
      maxSelections: 2,
      options: [
        { id: "pepper", name: "Pepper sauce", priceDelta: 8, available: true },
        { id: "mushroom", name: "Mushrooms", priceDelta: 12, available: true },
        { id: "butter", name: "Butter", priceDelta: 6, available: true },
      ],
    }),
    group({
      id: "remove",
      name: "Remove",
      required: false,
      minSelections: 0,
      maxSelections: 2,
      options: [
        { id: "no-salt", name: "No salt", priceDelta: 0, available: true },
      ],
    }),
  ],
};

describe("guest dish details", () => {
  it("treats a required single choice as buttons and optional groups as checks", () => {
    const groups = steak.modifierGroups ?? [];
    expect(groupRule(groups[0]).control).toBe("choice");
    expect(groupRule(groups[0]).required).toBe(true);
    expect(groupRule(groups[1]).control).toBe("check");
    expect(groupRule(groups[1]).required).toBe(false);
  });

  it("requires the doneness choice and prices paid extras without charging removals", () => {
    const draft = blankDraft(false);
    expect(draftIssue(steak, draft)).toBe("required");
    const withDoneness = { ...draft, optionsByGroup: { doneness: ["mr"] } };
    expect(draftIssue(steak, withDoneness)).toBeNull();
    expect(draftLineTotal(steak, withDoneness)).toBe(118);
    const withExtra = {
      ...withDoneness,
      optionsByGroup: { doneness: ["mr"], extras: ["pepper"], remove: ["no-salt"] },
    };
    expect(draftOptionIds(steak, withExtra)).toEqual(["mr", "pepper", "no-salt"]);
    expect(draftLineTotal(steak, withExtra)).toBe(126);
    expect(draftLineTotal(steak, { ...withExtra, quantity: 2 })).toBe(252);
  });

  it("stops a checkbox group at its maximum and ignores an unavailable option", () => {
    const extras = steak.modifierGroups?.[1];
    if (!extras) throw new Error("missing extras");
    const first = toggleGroupOption(extras, [], "pepper");
    const second = toggleGroupOption(extras, first.next, "mushroom");
    const third = toggleGroupOption(extras, second.next, "butter");
    expect(second.next).toEqual(["pepper", "mushroom"]);
    expect(third.rejected).toBe(true);
    expect(third.next).toEqual(["pepper", "mushroom"]);
    const doneness = steak.modifierGroups?.[0];
    if (!doneness) throw new Error("missing doneness");
    expect(toggleGroupOption(doneness, [], "off").rejected).toBe(true);
    const replaced = toggleGroupOption(doneness, ["mr"], "m");
    expect(replaced.next).toEqual(["m"]);
  });

  it("rebuilds a cart line without carrying an unavailable option", () => {
    const draft = selectionFromCart(steak, {
      lineId: "line-1",
      menuItemId: "steak",
      quantity: 2,
      modifierOptionIds: ["m", "pepper", "off", "no-salt"],
      notes: "no salt on the side",
      allergyFlag: true,
    });
    expect(draft.quantity).toBe(2);
    expect(draft.allergyFlag).toBe(true);
    expect(draft.guestAllergens).toEqual([]);
    expect(draft.notes).toBe("no salt on the side");
    expect(draft.optionsByGroup.doneness).toEqual(["m"]);
    expect(draft.optionsByGroup.extras).toEqual(["pepper"]);
    expect(draft.optionsByGroup.remove).toEqual(["no-salt"]);
    expect(draftOptionIds(steak, draft)).not.toContain("off");
  });

  it("keeps the existing allergen labels and can select more than one", () => {
    expect(GUEST_ALLERGEN_IDS).toEqual(Object.keys(MESSAGES.en.guest.allergenLabels));
    expect(GUEST_ALLERGEN_IDS).toEqual(Object.keys(MESSAGES.he.guest.allergenLabels));
    expect(GUEST_ALLERGEN_IDS).toEqual(Object.keys(MESSAGES.ru.guest.allergenLabels));
    const selected = toggleGuestAllergen(toggleGuestAllergen([], "egg"), "gluten");
    expect(selected).toEqual(["gluten", "egg"]);
    expect(toggleGuestAllergen(selected, "not-an-allergen")).toEqual(["gluten", "egg"]);
    expect(orderedGuestAllergens(["egg", "gluten", "gluten"])).toEqual(["gluten", "egg"]);
    const restored = selectionFromCart(steak, {
      lineId: "line-1",
      menuItemId: "steak",
      quantity: 1,
      modifierOptionIds: ["mr"],
      notes: "",
      allergyFlag: false,
      guestAllergens: ["egg", "gluten"],
    });
    expect(restored.allergyFlag).toBe(true);
    expect(restored.guestAllergens).toEqual(["gluten", "egg"]);
  });

  it("blocks an out-of-stock dish", () => {
    expect(draftIssue({ ...steak, available: false }, blankDraft(false))).toBe("stock");
  });
});
