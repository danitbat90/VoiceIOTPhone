const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{2}):(\d{2})$/;
const GAIA_METHODS = new Set(["EXTERNAL_CARD_TERMINAL"]);

export function includedVatMinor(grossMinor) {
  const gross = Number(grossMinor);
  if (!Number.isInteger(gross) || gross < 0) return 0;
  return Math.round((gross * 18) / 118);
}

export function zonedDayWindow(date, timeZone, cutoff) {
  const match = DATE.exec(String(date ?? ""));
  if (!match) throw new Error("date");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) throw new Error("date");
  const startMs = zonedTimeToUtc(year, month, day, 0, 0, timeZone);
  const next = new Date(Date.UTC(year, month - 1, day) + 86_400_000);
  const endMs = zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, timeZone);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) throw new Error("date");
  const dateText = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const clock = CLOCK.exec(String(cutoff ?? ""));
  if (clock) {
    const hour = Number(clock[1]);
    const minute = Number(clock[2]);
    if (hour !== 0 || minute !== 0) {
      const next = new Date(Date.UTC(year, month - 1, day) + 86_400_000);
      const cutStart = zonedTimeToUtc(year, month, day, hour, minute, timeZone);
      const cutEnd = zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), hour, minute, timeZone);
      if (Number.isFinite(cutStart) && Number.isFinite(cutEnd) && cutEnd > cutStart) {
        return { startMs: cutStart, endMs: cutEnd, timeZone, date: dateText };
      }
    }
  }
  return { startMs, endMs, timeZone, date: dateText };
}

export function shiftBounds(day, shift, hours) {
  if (shift === "ALL") return { startMs: day.startMs, endMs: day.endMs };
  if (shift !== "MORNING" && shift !== "DINNER") throw new Error("shift");
  if (!hours) return null;
  const start = clockMinutes(shift === "MORNING" ? hours.morningStart : hours.dinnerStart);
  const end = clockMinutes(shift === "MORNING" ? hours.morningEnd : hours.dinnerEnd);
  if (start === null || end === null || start === end) return null;
  if (day.timeZone && day.date) {
    const match = DATE.exec(day.date);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const date = Number(match[3]);
    const startMs = zonedTimeToUtc(year, month, date, Math.floor(start / 60), start % 60, day.timeZone);
    const next = new Date(Date.UTC(year, month - 1, date) + 86_400_000);
    const endMs = end > start
      ? zonedTimeToUtc(year, month, date, Math.floor(end / 60), end % 60, day.timeZone)
      : zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), Math.floor(end / 60), end % 60, day.timeZone);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
    return { startMs, endMs };
  }
  if (end > start) return { startMs: day.startMs + start * 60_000, endMs: day.startMs + end * 60_000 };
  return { startMs: day.startMs + start * 60_000, endMs: day.endMs + end * 60_000 };
}

export function summarizeEndOfDay({ payments = [], orders = [], sessions = [], cashCount = null, startMs, endMs }) {
  const inWindow = (ms) => Number.isFinite(ms) && ms >= startMs && ms < endMs;
  const recorded = payments.filter((payment) => payment.status === "RECORDED" && payment.method !== "DEMO_CARD" && inWindow(payment.createdAtMs));
  let cashMinor = 0;
  let gaiaMinor = 0;
  let unclassifiedMinor = 0;
  const paidSessionIds = new Set();
  for (const payment of recorded) {
    const amount = nonNegative(payment.billAmountMinor);
    if (payment.method === "CASH") cashMinor += amount;
    else if (GAIA_METHODS.has(payment.method)) gaiaMinor += amount;
    else unclassifiedMinor += amount;
    if (payment.tableSessionId) paidSessionIds.add(payment.tableSessionId);
  }
  const salesMinor = cashMinor + gaiaMinor + unclassifiedMinor;
  const included = sessions.filter((session) => inWindow(session.createdAtMs) || paidSessionIds.has(session.id));
  const tables = new Set(included.map((session) => session.tableId).filter(Boolean));
  const guests = included.reduce((sum, session) => sum + nonNegative(session.participantCount), 0);
  const dishes = new Map();
  for (const order of orders) {
    if (!inWindow(order.createdAtMs)) continue;
    for (const line of order.lines ?? []) {
      const quantity = Math.max(0, nonNegative(line.quantity) - nonNegative(line.quantityCancelled));
      if (quantity === 0) continue;
      let amountMinor = quantity * nonNegative(line.unitPriceMinor);
      for (const modifier of line.modifiers ?? []) {
        const modifierQuantity = Math.max(0, nonNegative(modifier.quantity) - nonNegative(modifier.quantityCancelled));
        amountMinor += modifierQuantity * nonNegative(modifier.unitPriceMinor);
      }
      const name = String(line.nameSnapshot ?? "").trim() || "Dish";
      const current = dishes.get(name) ?? { name, quantity: 0, amountMinor: 0 };
      current.quantity += quantity;
      current.amountMinor += amountMinor;
      dishes.set(name, current);
    }
  }
  const expectedCashMinor = cashMinor;
  const countedMinor = cashCount && Number.isInteger(cashCount.countedMinor) ? cashCount.countedMinor : null;
  return {
    salesMinor,
    vatMinor: includedVatMinor(salesMinor),
    cashMinor,
    gaiaMinor,
    unclassifiedMinor,
    refundMinor: 0,
    tableCount: tables.size,
    guestCount: guests,
    averagePerGuestMinor: guests > 0 ? Math.round(salesMinor / guests) : null,
    dishes: [...dishes.values()].sort((left, right) => right.amountMinor - left.amountMinor || right.quantity - left.quantity || left.name.localeCompare(right.name)),
    expectedCashMinor,
    countedMinor,
    varianceMinor: countedMinor === null ? null : countedMinor - expectedCashMinor,
    adjustments: [],
    outOfStockRecorded: false,
  };
}

function nonNegative(value) {
  const amount = Number(value ?? 0);
  return Number.isInteger(amount) && amount > 0 ? amount : 0;
}

function clockMinutes(value) {
  const match = CLOCK.exec(String(value ?? ""));
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function zonedTimeToUtc(year, month, day, hour, minute, timeZone) {
  let utc = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const offset = offsetAt(utc, timeZone);
    const next = Date.UTC(year, month - 1, day, hour, minute, 0) - offset;
    if (next === utc) return utc;
    utc = next;
  }
  return utc;
}

function offsetAt(utcMs, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const hour = value.hour === "24" ? 0 : Number(value.hour);
  return Date.UTC(Number(value.year), Number(value.month) - 1, Number(value.day), hour, Number(value.minute), Number(value.second)) - utcMs;
}
