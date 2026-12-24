// Preserve historical recorded receipts. Only cash can be collected today.
export function realReceipt(row) {
  return row.status === "RECORDED" && !row.reversedAt && !row.reversedAtMs
    && (["CASH", "EXTERNAL_CARD_TERMINAL"].includes(row.method)
      || (row.method === "PAYPLUS_CARD" && row.providerId === "payplus" && row.recordingSource === "PAYPLUS_LIVE" && Boolean(row.providerReference)))
    && Number.isSafeInteger(row.billAmountMinor) && row.billAmountMinor > 0
    && !synthetic(row);
}

export function synthetic(row) {
  return row.synthetic === true || row.isSynthetic === true || row.simulated === true
    || row.isDemo === true || row.demo === true || row.method === "DEMO_CARD"
    || /^(demo|synthetic|simulated|test)(_|$)/i.test(row.providerId)
    || /^(demo|synthetic|simulated|test)(_|$)/i.test(row.recordingSource);
}

// A remainder payment can be less than its selected items after an earlier
// amount-only payment. Cap the attribution and conserve every minor unit.
function allocate(rows, paid) {
  const total = rows.reduce((sum, row) => sum + row.price, 0);
  if (total <= paid) return total;
  let remaining = paid;
  for (const row of rows) {
    const numerator = BigInt(row.price) * BigInt(paid);
    row.remainder = Number(numerator % BigInt(total));
    row.price = Number(numerator / BigInt(total));
    row.quantity *= paid / total;
    remaining -= row.price;
  }
  rows.sort((a, b) => b.remainder - a.remainder);
  for (let index = 0; index < remaining; index++) rows[index].price++;
  return paid;
}

export function settledMetrics(payments, orders, sessions, startMs, endMs) {
  const visits = new Map(sessions.map((session) => [session.id, session]));
  const tickets = new Map(orders.map((order) => [order.id, order]));
  const tables = new Set();
  const guests = new Set();
  const dishes = new Map();
  const consumed = new Map();
  let cashMinor = 0;
  let gaiaMinor = 0;
  let payplusMinor = 0;
  let historicalCardMinor = 0;
  let incompleteAllocation = false;
  for (const payment of payments) {
    if (!realReceipt(payment) || !Number.isFinite(payment.createdAtMs)
      || payment.createdAtMs < startMs || payment.createdAtMs >= endMs) continue;
    const sessionId = payment.tableSessionId;
    const visit = visits.get(sessionId);
    if (visit && synthetic(visit)) continue;
    if (payment.method === "CASH") cashMinor += payment.billAmountMinor;
    else if (payment.method === "EXTERNAL_CARD_TERMINAL") {
      historicalCardMinor += payment.billAmountMinor;
      gaiaMinor += payment.billAmountMinor;
    } else {
      payplusMinor += payment.billAmountMinor;
      gaiaMinor += payment.billAmountMinor;
    }
    if (visit?.tableId) tables.add(visit.tableId);
    const rows = [];
    for (const selected of payment.coverage ?? []) {
      const order = tickets.get(selected.orderId);
      if (!order || order.tableSessionId !== sessionId || order.status === "CANCELLED" || synthetic(order)) continue;
      const line = order.lines?.find((entry) => entry.lineId === selected.lineId);
      if (!line || synthetic(line)) continue;
      const share = selected.shareParticipantId;
      const component = selected.optionId
        ? line.modifiers?.find((entry) => entry.optionId === selected.optionId) : line;
      if (!component || !Number.isSafeInteger(selected.quantity) || selected.quantity < 1) continue;
      const units = component.quantity - (component.quantityCancelled ?? 0);
      if (!(units > 0)) continue;
      const split = share && line.shares?.find((entry) => entry.participantId === share);
      if (share && (!split || split.status !== "PAID")) continue;
      const key = JSON.stringify([order.id, line.lineId, selected.optionId ?? "", share ?? ""]);
      const used = consumed.get(key) ?? 0;
      const quantity = Math.min(selected.quantity, (share ? 1 : units) - used);
      const price = quantity * (selected.unitPriceMinor ?? split?.amountMinor ?? component.unitPriceMinor);
      if (quantity <= 0 || !Number.isSafeInteger(price) || price < 0) continue;
      consumed.set(key, used + quantity);
      rows.push({
        price,
        quantity: selected.optionId ? 0 : share ? units / line.shares.length : quantity,
        name: String(line.nameSnapshot || selected.nameSnapshot || "").trim(),
        guest: share || order.participantAuthUid,
      });
    }
    // Never infer item ownership from the payer or the entire visit roster.
    if (allocate(rows, payment.billAmountMinor) < payment.billAmountMinor) incompleteAllocation = true;
    for (const row of rows) {
      if (row.guest) guests.add(JSON.stringify([sessionId, row.guest]));
      else incompleteAllocation = true;
      if (!row.name) {
        incompleteAllocation = true;
        continue;
      }
      const dish = dishes.get(row.name) ?? { name: row.name, quantity: 0, amountMinor: 0 };
      dish.quantity += row.quantity;
      dish.amountMinor += row.price;
      dishes.set(row.name, dish);
    }
  }
  return {
    salesMinor: cashMinor + gaiaMinor, cashMinor, gaiaMinor, payplusMinor, historicalCardMinor, unclassifiedMinor: 0,
    tableCount: tables.size, guestCount: guests.size, incompleteAllocation,
    dishes: [...dishes.values()].map((dish) => ({ ...dish, quantity: Number(dish.quantity.toFixed(6)) }))
      .sort((a, b) => b.amountMinor - a.amountMinor || b.quantity - a.quantity || a.name.localeCompare(b.name)),
  };
}
