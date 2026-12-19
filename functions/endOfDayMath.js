const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CLOCK = /^(\d{2}):(\d{2})$/;
import { settledMetrics } from "./endOfDaySettlements.js";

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
  const cutoffMinutes = cutoff == null || cutoff === "" ? 0 : clockMinutes(cutoff);
  if (cutoffMinutes === null) throw new Error("cutoff");
  const local = probe.getTime() + cutoffMinutes * 60_000;
  const startMs = zonedTimeToUtc(local, timeZone);
  const endMs = zonedTimeToUtc(local + 86_400_000, timeZone);
  if (!(endMs > startMs)) throw new Error("date");
  return { startMs, endMs, timeZone, date, cutoffMinutes };
}

export function shiftBounds(day, shift, hours) {
  if (shift === "ALL") return { startMs: day.startMs, endMs: day.endMs };
  if (shift !== "MORNING" && shift !== "DINNER") throw new Error("shift");
  if (!hours) return null;
  const start = clockMinutes(shift === "MORNING" ? hours.morningStart : hours.dinnerStart);
  const end = clockMinutes(shift === "MORNING" ? hours.morningEnd : hours.dinnerEnd);
  if (start === null || end === null || start === end) return null;
  const midnight = Date.parse(`${day.date}T00:00:00Z`);
  const base = midnight + (start < day.cutoffMinutes ? 86_400_000 : 0);
  const startMs = zonedTimeToUtc(base + start * 60_000, day.timeZone);
  const endMs = zonedTimeToUtc(base + (end + (end < start ? 1440 : 0)) * 60_000, day.timeZone);
  return endMs > startMs ? { startMs, endMs } : null;
}

export function summarizeEndOfDay({ payments = [], orders = [], sessions = [], cashCount = null, startMs, endMs }) {
  const metrics = settledMetrics(payments, orders, sessions, startMs, endMs);
  const expectedCashMinor = metrics.cashMinor;
  const countedMinor = cashCount?.countedMinor ?? null;
  return {
    ...metrics,
    vatMinor: includedVatMinor(metrics.salesMinor),
    averagePerGuestMinor: metrics.guestCount && !metrics.incompleteAllocation
      ? Math.round(metrics.salesMinor / metrics.guestCount) : null,
    expectedCashMinor,
    countedMinor,
    varianceMinor: countedMinor === null ? null : countedMinor - expectedCashMinor,
    adjustments: [],
    outOfStockRecorded: false,
  };
}

function clockMinutes(value) {
  const match = CLOCK.exec(String(value ?? ""));
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

// Resolve both sides of a DST change. Use the first occurrence of a repeated
// clock time; a skipped boundary falls at the first valid minute after the gap.
function zonedTimeToUtc(local, timeZone) {
  const before = offsetAt(local - 86_400_000, timeZone);
  const after = offsetAt(local + 86_400_000, timeZone);
  if (before === after) return local - before;
  if (offsetAt(local - before, timeZone) === before) return local - before;
  if (offsetAt(local - after, timeZone) === after) return local - after;
  let start = local - after;
  let end = local - before;
  while (end - start > 60_000) {
    const mid = start + Math.floor((end - start) / 120_000) * 60_000;
    if (offsetAt(mid, timeZone) === before) start = mid;
    else end = mid;
  }
  return end;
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
