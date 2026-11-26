import { calculateLineTotal, calculateOrderSubtotal, canTransitionOrder, validateModifierSelections, type OrderLineItem } from "@voice-iot-waiter/firebase-data";
import { describe, expect, test } from "vitest";

const line: OrderLineItem = { lineId: "1", menuItemId: "dish", name: "Dish", quantity: 2, unitPrice: 40, modifiers: [{ groupId: "side", groupName: "Side", optionId: "potato", optionName: "Potato", priceDelta: 5 }], specialInstructions: "", lineTotal: 90 };

describe("order domain", () => {
  test("calculates snapshot totals", () => { expect(calculateLineTotal(line)).toBe(90); expect(calculateOrderSubtotal([line])).toBe(90); });
  test("requires the explicit confirmation and fulfillment sequence", () => {
    expect(canTransitionOrder("DRAFT", "CONFIRMED")).toBe(false);
    expect(canTransitionOrder("DRAFT", "PENDING_CONFIRMATION")).toBe(true);
    expect(canTransitionOrder("PENDING_CONFIRMATION", "CONFIRMED")).toBe(true);
    expect(canTransitionOrder("CONFIRMED", "SUBMITTED")).toBe(true);
    expect(canTransitionOrder("SUBMITTED", "PREPARING")).toBe(false);
    expect(canTransitionOrder("SUBMITTED", "ACCEPTED")).toBe(true);
    expect(canTransitionOrder("ACCEPTED", "PREPARING")).toBe(true);
    expect(canTransitionOrder("PREPARING", "READY")).toBe(true);
    expect(canTransitionOrder("READY", "SERVED")).toBe(true);
  });
  test("reports missing required modifiers", () => { expect(validateModifierSelections([{ id: "side", restaurantId: "r", menuItemId: "dish", name: "Side", required: true, minSelections: 1, maxSelections: 1, options: [] }], [])).toHaveLength(1); });
});
