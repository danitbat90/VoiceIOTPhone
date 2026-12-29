import { synthetic } from "./endOfDaySettlements.js";
import { hasStaffMemberships, staffMembership } from "./staffMemberships.js";

const kinds = new Map([
  ["ORDER_ADJUSTED", "VOID"], ["ORDER_LINE_VOIDED", "VOID"],
  ["ORDER_LINE_REJECTED", "REJECTED"], ["ORDER_LINE_COMPED", "COMP"],
  ["REMAKE_PRICED", "REMAKE"], ["REMAKE_REQUESTED", "REMAKE"],
  ["UNPAID_SEAT_CLOSED", "SEAT"], ["TABLE_SESSION_CLOSED_EXCEPTIONAL", "TABLE"],
  ["CASH_COLLECTION_REVERSED", "REVERSAL"],
]);

function impact(kind, detail) {
  if (Number.isSafeInteger(detail.impactMinor)) return detail.impactMinor;
  if (kind === "REMAKE") return Number.isSafeInteger(detail.chargeMinor) ? detail.chargeMinor : null;
  const amount = detail.cancelledAmountMinor ?? detail.outstandingMinor ?? detail.unpaidMinor
    ?? detail.amountMinor ?? detail.amount;
  return Number.isSafeInteger(amount) ? -Math.abs(amount) : null;
}

// Earlier rejection audits saved the task and reason but not the delta.
// Only reconstruct it from the same rejected line and its cancelled extras.
function rejectedAmount(task, order) {
  if (!task?.approvalRejected || !order || task.tableSessionId !== order.tableSessionId) return null;
  const line = order.lines?.find((item) => item.lineId === task.orderComponentId?.split(":")[0]);
  if (!line?.rejectedReason) return null;
  const components = [line, ...(line.modifiers ?? [])];
  if (!components.every((item) => Number.isSafeInteger(item.unitPriceMinor)
    && Number.isSafeInteger(item.quantity) && item.quantity === item.quantityCancelled)) return null;
  return -components.reduce((sum, item) => sum + item.quantity * item.unitPriceMinor, 0);
}

export async function reportExceptions(logs, scope, lookup, millisOf) {
  const events = logs.filter((row) => !synthetic(row) && !synthetic(row.detail ?? {}));
  const exceptions = events.filter((row) => kinds.has(row.action)
    && !(row.action === "ORDER_ADJUSTED" && row.detail?.impactMinor === 0
      && row.detail.quantityBefore === row.detail.quantityAfter));
  const scopedRows = async (collection, ids) => new Map((await lookup(collection, ids))
    .filter((row) => row.restaurantId === scope.restaurantId && row.branchId === scope.branchId && !synthetic(row))
    .map((row) => [row.id, row]));
  const [profiles, tasks, orders] = await Promise.all([
    lookup("users", exceptions.filter((row) => !row.actorName).map((row) => row.actorId)),
    scopedRows("preparationTasks", exceptions.map((row) => row.detail?.taskId)),
    scopedRows("orders", exceptions.filter((row) => row.action === "ORDER_LINE_REJECTED").map((row) => row.detail?.orderId)),
  ]);
  const names = new Map(profiles.filter((profile) => {
    if (hasStaffMemberships(profile)) {
      const membership = staffMembership(profile, scope.restaurantId);
      return membership?.role === "RESTAURANT_OWNER" || membership?.branchId === scope.branchId;
    }
    return (profile.restaurantId === scope.restaurantId && profile.branchId === scope.branchId)
      || (profile.role === "RESTAURANT_OWNER" && profile.restaurantIds?.includes(scope.restaurantId));
  })
    .map((profile) => [profile.id, profile.displayName]));
  const priced = new Set(exceptions.filter((row) => row.action === "REMAKE_PRICED")
    .map((row) => row.detail?.remakeId).filter(Boolean));
  const adjustments = [];
  for (const row of exceptions) {
    const detail = row.detail ?? {};
    if (row.action === "REMAKE_REQUESTED" && priced.has(detail.remakeId)) continue;
    // The original exceptional closure already reported this balance.
    if (row.action === "UNPAID_SEAT_CLOSED" && detail.recovery === true) continue;
    const kind = kinds.get(row.action);
    const linked = tasks.get(detail.taskId);
    const task = linked?.orderId === detail.orderId ? linked : null;
    adjustments.push({
      kind, atMs: millisOf(row.createdAt),
      managerName: row.action === "REMAKE_REQUESTED" ? null : row.actorName || names.get(row.actorId) || row.actorId || null,
      ...(kind === "REMAKE" ? { charge: row.action === "REMAKE_REQUESTED" ? "UNDECIDED" : detail.charge ?? null } : {}),
      reason: detail.reason || task?.rejectedReason || null,
      amountMinor: impact(kind, detail) ?? (kind === "REJECTED" ? rejectedAmount(task, orders.get(detail.orderId)) : null),
      subject: detail.nameSnapshot || detail.dishName || detail.guestName || task?.nameSnapshot || detail.orderId
        || detail.sessionId || detail.paymentId || null,
    });
  }
  const stock = events.filter((row) => row.action === "STOCK_CHANGED");
  const outOfStock = stock.filter((row) => row.detail?.status === "OUT_OF_STOCK")
    .map((row) => ({ name: row.detail.nameSnapshot || row.detail.menuItemId || null, atMs: millisOf(row.createdAt) }));
  return { adjustments, outOfStock, outOfStockRecorded: true };
}
