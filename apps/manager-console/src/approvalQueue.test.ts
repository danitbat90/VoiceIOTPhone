import { describe, expect, it } from "vitest";
import { pendingApprovals, pendingComplaints, pendingRemakePricing, staffCanCloseUnpaidSeat, staffCanCorrectSentItems, staffCanDecideApproval } from "./approvalQueue";

const now = 1_700_000_000;

describe("pending approvals", () => {
  it("lists only primary lines that are still waiting, with the reason that held them", () => {
    const queue = pendingApprovals([
      { id: "mod", primaryComponent: false, approvalPending: true, status: "HELD", allergyFlag: true, tableSessionId: "s1", nameSnapshot: "Cheese" },
      { id: "done", primaryComponent: true, approvalPending: false, status: "PENDING", allergyFlag: true, tableSessionId: "s1", nameSnapshot: "Released" },
      { id: "allergy", primaryComponent: true, approvalPending: true, status: "HELD", allergyFlag: true, guestAllergens: ["gluten", "egg"], alcoholApproval: false, quantityApproval: false, tableSessionId: "s1", tableLabel: "6", nameSnapshot: "Shakshuka", quantity: 1, guestDisplayName: "Dana", createdAtSeconds: now - 30 },
      { id: "drink", primaryComponent: true, approvalPending: true, status: "HELD", alcoholApproval: true, tableSessionId: "s2", tableLabel: "2", nameSnapshot: "Wine", quantity: 1, createdAtSeconds: now - 200 },
      { id: "many", primaryComponent: true, approvalPending: true, status: "HELD", quantityApproval: true, tableSessionId: "s3", tableLabel: "4", nameSnapshot: "Flatbread", quantity: 4, createdAtSeconds: now - 10 },
      { id: "menu", primaryComponent: true, approvalPending: true, status: "HELD", tableSessionId: "s4", tableLabel: "1", nameSnapshot: "Special", quantity: 1, createdAtSeconds: now - 5 },
    ], now);
    expect(queue.map((item) => item.taskId)).toEqual(["drink", "allergy", "many", "menu"]);
    expect(queue[0]?.kinds).toEqual(["alcohol"]);
    expect(queue[1]?.kinds).toEqual(["allergy"]);
    expect(queue[1]?.guestAllergens).toEqual(["gluten", "egg"]);
    expect(queue[1]?.guestName).toBe("Dana");
    expect(queue[2]?.kinds).toEqual(["quantity"]);
    expect(queue[3]?.kinds).toEqual(["other"]);
  });

  it("keeps both labels when one line is an allergy and the table's first alcohol", () => {
    const queue = pendingApprovals([
      {
        id: "both",
        primaryComponent: true,
        approvalPending: true,
        status: "HELD",
        allergyFlag: true,
        alcoholApproval: true,
        tableSessionId: "s1",
        nameSnapshot: "Beer",
      },
    ], now);
    expect(queue[0]?.kinds).toEqual(["allergy", "alcohol"]);
  });

  it("keeps first alcohol, allergy and quantity decisions with management", () => {
    expect(staffCanDecideApproval("WAITER", { alcoholApproval: true })).toBe(false);
    expect(staffCanDecideApproval("STATION_DEVICE", { alcoholApproval: true })).toBe(false);
    expect(staffCanDecideApproval("SHIFT_MANAGER", { alcoholApproval: true })).toBe(true);
    expect(staffCanDecideApproval("WAITER", { alcoholApproval: true, allergyFlag: true })).toBe(false);
    expect(staffCanDecideApproval("WAITER", { quantityApproval: true })).toBe(false);
    expect(staffCanDecideApproval("WAITER", {})).toBe(false);
    expect(staffCanDecideApproval("HOSTESS", { alcoholApproval: true })).toBe(false);
    expect(staffCanDecideApproval("SHIFT_MANAGER", { allergyFlag: true })).toBe(true);
  });

  it("keeps unpriced remakes and complaints visible for the manager", () => {
    expect(pendingRemakePricing([
      { remakeId: "r1", sessionId: "s1", tableLabel: "6", name: "Steak", guestName: "Dana", reason: "cold", charge: null },
      { remakeId: "r2", sessionId: "s1", tableLabel: "6", name: "Soup", guestName: "Dana", reason: "wrong", charge: "ONCE" },
    ]).map((row) => row.remakeId)).toEqual(["r1"]);
    expect(pendingComplaints([
      { requestId: "c1", sessionId: "s1", tableLabel: "6", kind: "RETURN_DISH", note: "cold", remakeRequested: true },
    ])).toHaveLength(1);
    expect(staffCanCorrectSentItems("WAITER")).toBe(false);
    expect(staffCanCorrectSentItems("RESTAURANT_OWNER")).toBe(true);
    expect(staffCanCloseUnpaidSeat("RESTAURANT_OWNER")).toBe(false);
    expect(staffCanCloseUnpaidSeat("SHIFT_MANAGER")).toBe(true);
  });
});
