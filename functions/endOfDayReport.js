import { FieldValue } from "firebase-admin/firestore";
import { shiftBounds, summarizeEndOfDay, zonedDayWindow } from "./endOfDayMath.js";
import { realReceipt, synthetic } from "./endOfDaySettlements.js";
import { reportExceptions } from "./endOfDayExceptions.js";
import { TableSessionError } from "./tableSession.js";
import { staffProfileFor } from "./staffMemberships.js";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const NOTE_MAX = 200;

function fail(code, message) {
  throw new TableSessionError(code, message);
}

async function profileOf(db, uid) {
  if (!uid) fail("unauthenticated", "Staff authentication is required.");
  const snap = await db.collection("users").doc(uid).get();
  if (!snap.exists || snap.data().active !== true) fail("permission-denied", "Caller cannot view this report.");
  return snap.data();
}

function canReadReport(profile, restaurantId, branchId) {
  if (profile.role === "PLATFORM_ADMIN") return true;
  if (profile.role === "RESTAURANT_OWNER" && Array.isArray(profile.restaurantIds) && profile.restaurantIds.includes(restaurantId)) return true;
  return profile.role === "SHIFT_MANAGER" && profile.restaurantId === restaurantId && profile.branchId === branchId;
}

function millisOf(value) {
  if (!value) return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  return null;
}

function currentDay(timeZone, cutoff) {
  const now = new Date();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone }).format(now);
  if (now.getTime() >= zonedDayWindow(today, timeZone, cutoff).startMs) return today;
  return new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
}

async function loadScope(db, uid, data, allowCurrent = false) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const branchId = String(data?.branchId ?? "").trim();
  let date = String(data?.date ?? "").trim();
  const shift = String(data?.shift ?? "ALL").trim();
  if (!restaurantId || !branchId || restaurantId.includes("/") || branchId.includes("/")
    || (!DATE.test(date) && !(allowCurrent && data?.date == null))) fail("invalid-argument", "A restaurant, branch, and date are required.");
  if (!["ALL", "MORNING", "DINNER"].includes(shift)) fail("invalid-argument", "Shift is not valid.");
  const profile = staffProfileFor(await profileOf(db, uid), restaurantId);
  if (!canReadReport(profile, restaurantId, branchId)) fail("permission-denied", "Caller cannot view this report.");
  const [restaurantSnap, branchSnap] = await Promise.all([
    db.collection("restaurants").doc(restaurantId).get(),
    db.collection("branches").doc(branchId).get(),
  ]);
  if (!restaurantSnap.exists || !branchSnap.exists || branchSnap.data().restaurantId !== restaurantId) {
    fail("failed-precondition", "The branch does not belong to this restaurant.");
  }
  const timeZone = typeof restaurantSnap.data().timezone === "string" && restaurantSnap.data().timezone ? restaurantSnap.data().timezone : "UTC";
  const dayCutoff = typeof restaurantSnap.data().dayCutoff === "string" ? restaurantSnap.data().dayCutoff : "";
  let day;
  try {
    if (!date) date = currentDay(timeZone, dayCutoff);
    day = zonedDayWindow(date, timeZone, dayCutoff);
  } catch {
    fail("invalid-argument", "Date, timezone or cutoff is not valid.");
  }
  const hours = restaurantSnap.data().shiftHours;
  const windows = Object.fromEntries(["ALL", "MORNING", "DINNER"].map((key) => [key, shiftBounds(day, key, hours)]));
  const { MORNING: morning, DINNER: dinner } = windows;
  if (morning && dinner && morning.startMs < dinner.endMs && dinner.startMs < morning.endMs) {
    windows.MORNING = windows.DINNER = null;
  }
  const availableShifts = Object.keys(windows).filter((key) => windows[key]);
  const bounds = windows[shift];
  if (!bounds) fail("failed-precondition", "Shift hours are not configured.");
  return { profile, restaurantId, branchId, date, shift, timeZone, dayCutoff: day.cutoffMinutes ? dayCutoff : null,
    timeZoneConfigured: Boolean(restaurantSnap.data().timezone), availableShifts, bounds };
}

function inScope(scope, row) {
  return row?.restaurantId === scope.restaurantId && row.branchId === scope.branchId;
}

async function pages(query, tx) {
  const rows = [];
  let page = query.limit(250);
  while (true) {
    const snap = await (tx ? tx.get(page) : page.get());
    rows.push(...snap.docs.map((doc) => ({ ...doc.data(), id: doc.id })));
    if (snap.size < 250) return rows;
    page = query.startAfter(snap.docs.at(-1)).limit(250);
  }
}

function windowQuery(db, scope, collection) {
  return db.collection(collection).where("restaurantId", "==", scope.restaurantId)
    .where("branchId", "==", scope.branchId)
    .where("createdAt", ">=", new Date(scope.bounds.startMs))
    .where("createdAt", "<", new Date(scope.bounds.endMs)).orderBy("createdAt");
}

async function linked(db, collection, ids, tx) {
  const unique = [...new Set(ids)].filter((id) => typeof id === "string" && id && !id.includes("/"));
  const rows = [];
  for (let i = 0; i < unique.length; i += 100) {
    const refs = unique.slice(i, i + 100).map((id) => db.collection(collection).doc(id));
    const docs = await (tx ?? db).getAll(...refs);
    for (const doc of docs) if (doc.exists) rows.push({ ...doc.data(), id: doc.id });
  }
  return rows;
}

async function receipts(db, scope, tx) {
  const payments = (await pages(windowQuery(db, scope, "payments"), tx)).filter(realReceipt);
  const sessions = (await linked(db, "tableSessions", payments.map((row) => row.tableSessionId), tx))
    .filter((session) => inScope(scope, session));
  const excluded = new Set(sessions.filter(synthetic).map((session) => session.id));
  return { sessions, payments: payments.filter((payment) => !excluded.has(payment.tableSessionId)) };
}

function countRef(db, scope) {
  return db.collection("cashCounts").doc(`${scope.branchId}__${scope.date}__${scope.shift}`);
}

function countView(count) {
  return {
    countedMinor: count.countedMinor, expectedCashMinor: count.expectedCashMinor ?? null,
    varianceMinor: count.varianceMinor ?? null, note: String(count.note ?? ""),
    managerName: String(count.managerName || count.managerUid || ""), updatedAtMs: millisOf(count.updatedAt),
    revision: count.revision ?? 1,
  };
}

export async function getEndOfDayReport(db, uid, data) {
  const scope = await loadScope(db, uid, data, true);
  const ref = countRef(db, scope);
  const [{ payments, sessions }, logs, countSnap, revisions] = await Promise.all([
    receipts(db, scope),
    pages(windowQuery(db, scope, "auditLogs")),
    ref.get(),
    pages(ref.collection("revisions").orderBy("revision", "desc")),
  ]);
  const count = inScope(scope, countSnap.data()) ? countView(countSnap.data()) : null;
  const history = revisions.filter((row) => inScope(scope, row)).map(countView);
  if (count && !history.length) history.push(count);
  const lookup = async (collection, ids) => (await linked(db, collection, ids))
    .filter((row) => inScope(scope, row));
  const accounts = await lookup("itemPaymentAccounts", payments.filter((p) => !p.coverage?.length).map((p) => p.itemPaymentAccountId));
  for (const payment of payments) {
    if (payment.coverage?.length) continue;
    const account = accounts.find((row) => row.id === payment.itemPaymentAccountId && row.tableSessionId === payment.tableSessionId);
    if (account && !synthetic(account)) payment.coverage = account.lines;
  }
  const [orders, exceptions] = await Promise.all([
    lookup("orders", payments.flatMap((payment) => (payment.coverage ?? []).map((row) => row.orderId))),
    reportExceptions(logs, scope, (collection, ids) => linked(db, collection, ids), millisOf),
  ]);
  const summary = summarizeEndOfDay({
    payments: payments.map((row) => ({ ...row, createdAtMs: millisOf(row.createdAt) })),
    orders, sessions, cashCount: count, ...scope.bounds,
  });
  return {
    restaurantId: scope.restaurantId,
    branchId: scope.branchId,
    date: scope.date,
    shift: scope.shift,
    timeZone: scope.timeZone,
    timeZoneConfigured: scope.timeZoneConfigured,
    dayCutoff: scope.dayCutoff,
    shiftHoursConfigured: scope.availableShifts.length > 1,
    availableShifts: scope.availableShifts,
    ...scope.bounds,
    ...summary,
    ...exceptions,
    cashCount: count,
    cashHistory: history,
  };
}

export async function recordEndOfDayCashCount(db, uid, data) {
  const scope = await loadScope(db, uid, data);
  const countedMinor = data?.countedMinor;
  const note = String(data?.note ?? "").trim();
  if (!Number.isSafeInteger(countedMinor) || countedMinor < 0) fail("invalid-argument", "Counted cash must be a non-negative integer.");
  if (note.length > NOTE_MAX || (data.note != null && typeof data.note !== "string")) fail("invalid-argument", "Invalid cash note.");
  const ref = countRef(db, scope);
  await db.runTransaction(async (tx) => {
    const previous = (await tx.get(ref)).data();
    if (previous && !inScope(scope, previous)) fail("permission-denied", "Invalid cash count scope.");
    const { payments } = await receipts(db, scope, tx);
    const expectedCashMinor = payments.reduce((sum, p) => sum + (p.method === "CASH" ? p.billAmountMinor : 0), 0);
    const revision = previous ? (previous.revision ?? 1) + 1 : 1;
    const { restaurantId, branchId, date, shift, timeZone, bounds } = scope;
    const row = {
      restaurantId, branchId, date, shift, timeZone, ...bounds, revision, expectedCashMinor,
      countedMinor, varianceMinor: countedMinor - expectedCashMinor, note, managerUid: uid,
      managerName: String(scope.profile.displayName ?? "").trim() || uid, updatedAt: FieldValue.serverTimestamp(),
    };
    const revisions = ref.collection("revisions");
    if (previous && !previous.revision) tx.create(revisions.doc("1"), { ...previous, revision: 1 });
    tx.create(revisions.doc(String(revision)), row);
    tx.set(ref, row);
    tx.create(db.collection("auditLogs").doc(), {
      restaurantId, branchId, actorId: uid, actorName: row.managerName, role: scope.profile.role,
      action: "CASH_COUNT_RECORDED", createdAt: row.updatedAt,
      detail: { date, shift, revision, expectedCashMinor, countedMinor, varianceMinor: row.varianceMinor, note },
    });
  });
  return getEndOfDayReport(db, uid, data);
}
