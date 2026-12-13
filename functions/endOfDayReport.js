import { FieldValue } from "firebase-admin/firestore";
import { shiftBounds, summarizeEndOfDay, zonedDayWindow } from "./endOfDayMath.js";
import { TableSessionError } from "./tableSession.js";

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

function readHours(restaurant) {
  const hours = restaurant?.shiftHours;
  if (!hours || typeof hours !== "object") return null;
  const parsed = {
    morningStart: String(hours.morningStart ?? ""),
    morningEnd: String(hours.morningEnd ?? ""),
    dinnerStart: String(hours.dinnerStart ?? ""),
    dinnerEnd: String(hours.dinnerEnd ?? ""),
  };
  return shiftBounds(
    { startMs: 0, endMs: 86_400_000 },
    "MORNING",
    parsed,
  ) || shiftBounds({ startMs: 0, endMs: 86_400_000 }, "DINNER", parsed)
    ? parsed
    : null;
}

async function loadScope(db, uid, data) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const branchId = String(data?.branchId ?? "").trim();
  const date = String(data?.date ?? "").trim();
  const shift = String(data?.shift ?? "ALL").trim();
  if (!restaurantId || !branchId || !DATE.test(date)) fail("invalid-argument", "A restaurant, branch, and date are required.");
  if (!["ALL", "MORNING", "DINNER"].includes(shift)) fail("invalid-argument", "Shift is not valid.");
  const profile = await profileOf(db, uid);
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
    day = zonedDayWindow(date, timeZone, dayCutoff);
  } catch {
    fail("invalid-argument", "Date or timezone is not valid.");
  }
  const hours = readHours(restaurantSnap.data());
  const bounds = shiftBounds(day, shift, hours);
  if (!bounds) fail("failed-precondition", "Shift hours are not configured.");
  return { profile, restaurantId, branchId, date, shift, timeZone, dayCutoff: day.startMs === zonedDayWindow(date, timeZone).startMs ? null : dayCutoff, timeZoneConfigured: typeof restaurantSnap.data().timezone === "string" && Boolean(restaurantSnap.data().timezone), hoursConfigured: Boolean(hours), bounds };
}

export async function getEndOfDayReport(db, uid, data) {
  const scope = await loadScope(db, uid, data);
  const [paymentsSnap, ordersSnap, sessionsSnap, countSnap] = await Promise.all([
    db.collection("payments").where("restaurantId", "==", scope.restaurantId).get(),
    db.collection("orders").where("restaurantId", "==", scope.restaurantId).get(),
    db.collection("tableSessions").where("restaurantId", "==", scope.restaurantId).get(),
    db.collection("cashCounts").doc(`${scope.branchId}__${scope.date}__${scope.shift}`).get(),
  ]);
  const inBranch = (doc) => doc.data().branchId === scope.branchId;
  const sessions = [];
  for (const doc of sessionsSnap.docs.filter(inBranch)) {
    const session = doc.data();
    const members = await doc.ref.collection("participants").get();
    sessions.push({
      id: doc.id,
      tableId: String(session.tableId ?? ""),
      createdAtMs: millisOf(session.openedAt),
      participantCount: members.size,
    });
  }
  const summary = summarizeEndOfDay({
    payments: paymentsSnap.docs.filter(inBranch).map((doc) => ({ ...doc.data(), createdAtMs: millisOf(doc.data().createdAt) })),
    orders: ordersSnap.docs.filter(inBranch).map((doc) => ({ ...doc.data(), createdAtMs: millisOf(doc.data().submittedAt) })),
    sessions,
    cashCount: countSnap.exists ? countSnap.data() : null,
    startMs: scope.bounds.startMs,
    endMs: scope.bounds.endMs,
  });
  const count = countSnap.exists ? countSnap.data() : null;
  return {
    date: scope.date,
    shift: scope.shift,
    timeZone: scope.timeZone,
    timeZoneConfigured: scope.timeZoneConfigured,
    dayCutoff: scope.dayCutoff,
    shiftHoursConfigured: scope.hoursConfigured,
    ...summary,
    cashCount: count ? {
      countedMinor: Number(count.countedMinor ?? 0),
      note: String(count.note ?? ""),
      managerName: String(count.managerName ?? ""),
      updatedAtMs: millisOf(count.updatedAt),
    } : null,
  };
}

export async function recordEndOfDayCashCount(db, uid, data) {
  const scope = await loadScope(db, uid, data);
  const countedMinor = Number(data?.countedMinor);
  const note = String(data?.note ?? "").trim();
  if (!Number.isInteger(countedMinor) || countedMinor < 0) fail("invalid-argument", "Counted cash must be a non-negative integer.");
  if (note.length > NOTE_MAX) fail("invalid-argument", "The cash note is too long.");
  const ref = db.collection("cashCounts").doc(`${scope.branchId}__${scope.date}__${scope.shift}`);
  await ref.set({
    restaurantId: scope.restaurantId,
    branchId: scope.branchId,
    date: scope.date,
    shift: scope.shift,
    countedMinor,
    note,
    managerUid: uid,
    managerName: String(scope.profile.displayName ?? "").trim(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return getEndOfDayReport(db, uid, data);
}
