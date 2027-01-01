import { describe, expect, it } from "vitest";
import { mergeAuditPage, mapAuditHistoryEntry } from "./auditHistory";

describe("audit history mapping", () => {
  it("IMP-06 breaks timestamp ties by descending document ID and advances only consumed rows", () => {
    const entry = (id: string) => mapAuditHistoryEntry(id, { at: { toMillis: () => 100 } });
    const page = mergeAuditPage([entry("b")], [entry("c"), entry("a")], 2);
    expect(page.rows.map(row => row.id)).toEqual(["c", "b"]);
    expect([page.createdCount, page.legacyCount]).toEqual([1, 1]);
  });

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
