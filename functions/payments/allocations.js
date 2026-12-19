import { TableSessionError } from "../tableSession.js";

function blocked(message) {
  throw new TableSessionError("failed-precondition", message);
}

export function isHeld(task) {
  return task.status === "HELD" || task.approvalPending === true;
}

export function lineHeld(tasks, orderId, lineId) {
  return tasks.some((task) => task.orderId === orderId && isHeld(task)
    && (task.orderComponentId === lineId || String(task.orderComponentId).startsWith(`${lineId}:`)));
}

export function assertPayable(visit, orderId, lineId) {
  const held = orderId && lineId ? lineHeld(visit.tasks, orderId, lineId) : visit.tasks.some(isHeld);
  if (held) blocked("Held items cannot be paid or reserved. Wait for release or select other items.");
}

// Freeze the exact roster on first claim, not when a guest merely views the bill.
function asArray(value) {
  return Array.isArray(value) ? value : [];
}

export function sharesFor(order, line, participantIds) {
  if (!order.shared) return [];
  if (line.shares?.length) return line.shares;
  const roster = [...new Set(asArray(participantIds).map((id) => String(id ?? "").trim()).filter(Boolean))];
  let ids;
  if (order.allocationMode === "SUBSET") {
    ids = [...new Set(asArray(order.allocationParticipantIds).map((id) => String(id ?? "").trim()).filter(Boolean))];
    if (!ids.length || ids.some((id) => !roster.includes(id))) {
      blocked("Shared allocation includes a guest who is not at this table.");
    }
    ids.sort();
  } else {
    ids = [...roster].sort();
  }
  const amount = [line, ...(line.modifiers ?? [])].reduce((sum, item) => sum
    + Number(item.unitPriceMinor ?? 0) * (item.quantity - (item.quantityCancelled ?? 0)), 0);
  const status = line.quantityPaid ? "PAID" : line.quantityReserved ? "RESERVED" : "OPEN";
  return ids.map((participantId, index) => ({
    participantId, status,
    amountMinor: Math.floor(amount / ids.length) + Number(index < amount % ids.length),
  }));
}

function syncShareCounters(line) {
  const paid = line.shares.every((share) => share.status === "PAID");
  const locked = line.shares.every((share) => share.status !== "OPEN");
  for (const item of [line, ...(line.modifiers ?? [])]) {
    const units = item.quantity - (item.quantityCancelled ?? 0);
    item.quantityPaid = paid ? units : 0;
    item.quantityReserved = locked && !paid ? units : 0;
  }
  if (line.shares.every((share) => share.status === "OPEN")) delete line.shares;
}

export function claimShares(order, line, participantIds, selection, status) {
  if (selection.optionId || !line || line.quantityCancelled || line.quantityReserved || line.quantityPaid) {
    blocked("That shared dish is unavailable.");
  }
  line.shares = sharesFor(order, line, participantIds);
  const selected = line.shares.filter((share) => share.status === "OPEN"
    && (!selection.shareParticipantId || share.participantId === selection.shareParticipantId));
  if (!selected.length || (selection.shareParticipantId ? selection.quantity !== 1 : selection.quantity !== line.quantity)) {
    blocked("The split changed. Refresh the bill.");
  }
  const chosen = selected.map((share) => {
    share.status = status;
    return {
      orderId: order.id, lineId: line.lineId, shareParticipantId: share.participantId,
      quantity: 1, unitPriceMinor: share.amountMinor, nameSnapshot: line.nameSnapshot,
    };
  });
  syncShareCounters(line);
  return chosen;
}

// Used for reservation -> paid, reservation -> open, and compensating cash undo.
export function moveAllocation(visit, selected, from, to) {
  const order = visit.orders.find((row) => row.id === selected.orderId);
  const line = order?.lines?.find((row) => row.lineId === selected.lineId);
  if (!line) blocked("The original dish is missing.");
  if (to !== "OPEN") assertPayable(visit, order.id, line.lineId);
  if (selected.shareParticipantId) {
    const share = line.shares?.find((row) => row.participantId === selected.shareParticipantId);
    if (!share || share.status !== from || share.amountMinor !== selected.unitPriceMinor) blocked("The original split is unavailable.");
    share.status = to;
    syncShareCounters(line);
    return;
  }
  const component = selected.optionId ? line.modifiers?.find((row) => row.optionId === selected.optionId) : line;
  const fields = { RESERVED: "quantityReserved", PAID: "quantityPaid" };
  const quantity = Number(selected.quantity);
  if (!component || !Number.isInteger(quantity) || quantity <= 0 || !(component[fields[from]] >= quantity)) {
    blocked("The original payment quantity is unavailable.");
  }
  component[fields[from]] -= quantity;
  if (to !== "OPEN") component[fields[to]] = Number(component[fields[to]] ?? 0) + quantity;
}
