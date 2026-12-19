import { describe, expect, it } from "vitest";
import { mapAuditHistoryEntry } from "./auditHistory";

describe("audit history mapping", () => {
  it("keeps stored actor, reason, records, and before/after after deactivation", () => {
    const entry = mapAuditHistoryEntry("log-1", {
      restaurantId: "restaurant-a",
      branchId: "branch-a",
      actorId: "former-manager",
      actorName: "Dana",
      actorRole: "SHIFT_MANAGER",
      action: "ORDER_LINE_REJECTED",
      createdAt: { toMillis: () => 12345 },
      detail: { orderId: "order-a", taskId: "task-a", reason: "ID required", before: "PENDING", after: "REJECTED" },
    });
    expect(entry).toEqual(expect.objectContaining({
      actorId: "former-manager",
      actorName: "Dana",
      role: "SHIFT_MANAGER",
      action: "ORDER_LINE_REJECTED",
      reason: "ID required",
      at: 12345,
      before: "PENDING",
      after: "REJECTED",
    }));
    expect(entry.affected).toEqual(expect.arrayContaining(["orderId:order-a", "taskId:task-a"]));
  });
});
