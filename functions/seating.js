import { activeDevice, deviceMatches } from "./stationDevices.js";
import { Timestamp } from "firebase-admin/firestore";
import { orderGrossMinor } from "./phoneOrdering.js";
import { touchGuestTableView } from "./guestTablePublish.js";
import { staffProfileFor } from "./staffMemberships.js";
import { JOIN_ATTEMPTS, openTableSessionWithinTransaction, parseGuestLimit, staffMaySeat, TableSessionError } from "./tableSession.js";

function fail(code, message) {
  throw new TableSessionError(code, message);
}

function normalizeDocId(value, label) {
  if (typeof value !== "string") fail("invalid-argument", `${label} is required.`);
  const id = value.trim();
  if (id.length === 0 || id.length > 200 || id.includes("/") || id === "." || id === "..") {
    fail("invalid-argument", `${label} is required.`);
  }
  return id;
}

function text(value, label, max) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") fail("invalid-argument", `${label} is required.`);
  const cleaned = value.trim();
  if (cleaned.length > max) fail("invalid-argument", `${label} is too long.`);
  return cleaned;
}

function timestampIso(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return null;
}

async function staffProfile(db, uid, tx) {
  if (typeof uid !== "string" || uid.length === 0 || uid.includes("/")) {
    fail("unauthenticated", "Staff authentication is required.");
  }
  const read = (ref) => tx ? tx.get(ref) : ref.get();
  const snap = await read(db.collection("users").doc(uid));
  const profile = snap.data();
  if (profile?.active === true && ["PLATFORM_ADMIN", "RESTAURANT_OWNER", "SHIFT_MANAGER"].includes(profile.role)) {
    return { ...profile, mode: null };
  }
  const device = snap.exists ? null : activeDevice(await read(db.collection("stationDevices").doc(uid)));
  if (device && ["HOSTESS", "RUNNERS"].includes(device.mode)) return { ...device, role: "STATION_DEVICE" };
  fail("permission-denied", "An active staff profile is required.");
}

function sameBranch(profile, restaurantId, branchId) {
  return profile.restaurantId === restaurantId && profile.branchId === branchId;
}

function mayManageWaitlist(profile, restaurantId, branchId) {
  if (!profile || profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  return profile.role === "STATION_DEVICE" && deviceMatches(profile, "HOSTESS", restaurantId, branchId);
}

function canSeat(profile, table) {
  return staffMaySeat(profile, table) || deviceMatches(profile, "HOSTESS", table.restaurantId, table.branchId);
}

function validArea(value) {
  return value === "INSIDE" || value === "PATIO" || (typeof value === "string" && /^CUSTOM:[^\r\n]{1,40}$/.test(value) && value.slice(7).trim() === value.slice(7));
}
function areaOf(table) {
  return validArea(table.area) ? table.area : null;
}

function percent(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) return null;
  return number;
}

export function visualStatus(table, session, needsAttention) {
  if (session && session.status === "OPEN") {
    if (needsAttention) return "NEEDS_ATTENTION";
    const outstanding = Number(session.outstandingMinor ?? 0);
    const paid = Number(session.paidMinor ?? 0);
    const reserved = Number(session.reservedMinor ?? 0);
    if (outstanding > 0 && (paid > 0 || reserved > 0)) return "PAYING";
    return "SEATED";
  }
  if (table.seatingStatus === "NEEDS_CLEARING") return "NEEDS_CLEARING";
  return "FREE";
}

function visitNeedsAttention(tasks, requests) {
  return tasks.some((task) => task.approvalPending === true && task.status !== "CANCELLED")
    || requests.some((request) => request.complaint === true && request.status === "PENDING");
}

function audit(tx, db, entry) {
  tx.set(db.collection("auditLogs").doc(), { ...entry, at: Timestamp.now() });
}

export async function performUpdateGuestLimit(db, staffUid, data) {
  const tableId = normalizeDocId(data?.tableId, "tableId");
  const guestLimit = parseGuestLimit(data?.guestLimit);
  const tableRef = db.collection("tables").doc(tableId);
  return db.runTransaction(async (tx) => {
    const [account, tableSnap] = await Promise.all([staffProfile(db, staffUid, tx), tx.get(tableRef)]);
    if (!tableSnap.exists) fail("not-found", "Table does not exist.");
    const table = tableSnap.data();
    const profile = staffProfileFor(account, table.restaurantId);
    if (!canSeat(profile, table)) fail("permission-denied", "Caller cannot update this table.");
    const sessionId = typeof table.activeTableSessionId === "string" ? table.activeTableSessionId : "";
    if (!sessionId) fail("failed-precondition", "This table does not have an open session.");
    const sessionRef = db.collection("tableSessions").doc(sessionId);
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN" || sessionSnap.data().tableId !== tableId
      || !sameBranch(sessionSnap.data(), table.restaurantId, table.branchId)) {
      fail("failed-precondition", "Guest limit can only change while the table session is open.");
    }
    const members = await tx.get(sessionRef.collection("participants"));
    if (guestLimit < members.size) {
      fail("failed-precondition", "Guest limit cannot be lower than the number of guests already joined.");
    }
    tx.update(sessionRef, { guestLimit, updatedAt: Timestamp.now() });
    audit(tx, db, {
      restaurantId: table.restaurantId,
      branchId: table.branchId,
      tableId,
      tableLabel: typeof table.label === "string" ? table.label : "",
      action: "GUEST_LIMIT_UPDATED",
      actorId: staffUid,
      actorRole: String(profile.role ?? ""),
      actorName: profile.displayName ?? profile.mode ?? null,
      guestLimit,
      participantCount: members.size,
    });
    return { tableId, sessionId, guestLimit, participantCount: members.size };
  });
}

async function visitRecords(tx, db, sessionId, session, collections) {
  const entries = await Promise.all(collections.map(async (name) => {
    const rows = await tx.get(db.collection(name).where("tableSessionId", "==", sessionId));
    if (rows.docs.some((row) => !sameBranch(row.data(), session.restaurantId, session.branchId))) {
      fail("failed-precondition", "Visit records do not match this branch.");
    }
    return [name, rows.docs];
  }));
  return Object.fromEntries(entries);
}

const billingCollections = ["orders", "preparationTasks", "itemPaymentAccounts", "paymentIntents"];
const unfinished = (doc) => !["SERVED", "CANCELLED"].includes(doc.data().status);

export async function performClearTable(db, staffUid, data) {
  const tableId = normalizeDocId(data?.tableId, "tableId");
  const sessionId = normalizeDocId(data?.clearingSessionId, "clearingSessionId");
  const tableRef = db.collection("tables").doc(tableId);
  return db.runTransaction(async (tx) => {
    const [account, tableSnap] = await Promise.all([staffProfile(db, staffUid, tx), tx.get(tableRef)]);
    if (!tableSnap.exists) fail("not-found", "Table does not exist.");
    const table = tableSnap.data();
    const profile = staffProfileFor(account, table.restaurantId);
    if (!canSeat(profile, table) && !deviceMatches(profile, "RUNNERS", table.restaurantId, table.branchId)) {
      fail("permission-denied", "Caller cannot clear this table.");
    }
    if (data.correction !== undefined) {
      if (profile.role !== "SHIFT_MANAGER" || !sameBranch(profile, table.restaurantId, table.branchId))
        fail("permission-denied", "Only this branch's shift manager can correct a previous clearing.");
      const currentId = normalizeDocId(data.correction?.currentSessionId, "currentSessionId");
      const eventId = normalizeDocId(data.correction?.eventId, "eventId");
      const reason = typeof data.correction?.reason === "string" ? data.correction.reason.trim() : "";
      if (!reason || reason.length > 300) fail("invalid-argument", "A reason is required.");
      const prior = table.previousClearing;
      if (!prior || prior.id !== eventId || prior.sessionId !== sessionId || prior.undone
        || currentId === sessionId || table.activeTableSessionId !== currentId)
        fail("failed-precondition", "The visit has changed.");
      const [old, current] = await Promise.all([sessionId, currentId].map(id => tx.get(db.collection("tableSessions").doc(id))));
      if (old.data()?.status !== "CLOSED" || current.data()?.status !== "OPEN"
        || [old, current].some(doc => doc.data().tableId !== tableId || !sameBranch(doc.data(), table.restaurantId, table.branchId)))
        fail("failed-precondition", "Visits do not match this table.");
      const result = { tableId, seatingStatus: table.seatingStatus, clearingSessionId: sessionId };
      if (prior.corrected) return result;
      // A correction after turnover is historical only. Never reopen or transfer a bill.
      tx.update(old.ref, { clearingCorrection: { eventId, actorId: staffUid, at: Timestamp.now() } });
      tx.update(tableRef, { "previousClearing.corrected": true });
      audit(tx, db, { restaurantId: table.restaurantId, branchId: table.branchId, tableId, sessionId,
        action: "TABLE_CLEARING_CORRECTED", actorId: staffUid, actorName: profile.displayName ?? null, actorRole: profile.role, eventId, currentId, reason });
      return result;
    }
    if (data.undoId !== undefined) {
      const undoId = normalizeDocId(data.undoId, "undoId");
      const last = table.lastClearing;
      if (!last || last.id !== undoId || last.sessionId !== sessionId || table.activeTableSessionId
        || !deviceMatches(profile, "RUNNERS", table.restaurantId, table.branchId) && !staffMaySeat(profile, table)) {
        fail("failed-precondition", "Clearing is no longer reversible.");
      }
      if (last.undone && table.seatingStatus === "NEEDS_CLEARING" && table.clearingSessionId === sessionId) {
        return { tableId, seatingStatus: "NEEDS_CLEARING", clearingSessionId: sessionId };
      }
      const closed = await tx.get(db.collection("tableSessions").doc(sessionId));
      const visit = closed.data();
      if (table.seatingStatus !== "FREE" || last.undone || table.clearingSessionId
        || visit?.status !== "CLOSED" || visit.tableId !== tableId || visit.outstandingMinor !== 0
        || !sameBranch(visit, table.restaurantId, table.branchId)) {
        fail("failed-precondition", "The table or visit has changed.");
      }
      tx.update(tableRef, { seatingStatus: "NEEDS_CLEARING", clearingSessionId: sessionId,
        clearingOutstandingMinor: 0, lastClearing: { ...last, undone: true }, updatedAt: Timestamp.now() });
      audit(tx, db, { restaurantId: table.restaurantId, branchId: table.branchId, tableId, sessionId,
        action: "TABLE_CLEARING_UNDONE", actorId: staffUid, actorName: profile.displayName ?? profile.mode ?? null, actorRole: profile.role ?? "STATION_DEVICE", undoId });
      return { tableId, seatingStatus: "NEEDS_CLEARING", clearingSessionId: sessionId };
    }
    if (table.seatingStatus !== "NEEDS_CLEARING" || table.clearingSessionId !== sessionId || table.activeTableSessionId) {
      fail("failed-precondition", "This visit is no longer awaiting clearing.");
    }
    const [closed, open] = await Promise.all([
      tx.get(db.collection("tableSessions").doc(sessionId)),
      tx.get(db.collection("tableSessions").where("tableId", "==", tableId).where("status", "==", "OPEN").limit(1)),
    ]);
    const session = closed.data();
    if (!open.empty || session?.status !== "CLOSED" || session.tableId !== tableId
      || !sameBranch(session, table.restaurantId, table.branchId)) {
      fail("failed-precondition", "The closed visit does not match this table.");
    }
    const records = await visitRecords(tx, db, sessionId, session, billingCollections);
    const gross = records.orders.reduce((sum, doc) => {
      const order = doc.data();
      if (order.status === "CANCELLED") return sum;
      // Historical tickets may only have a subtotal. Live line totals account for partial cancellations.
      return sum + (order.lines?.length ? orderGrossMinor(order) : Number(order.subtotalMinor ?? 0));
    }, 0);
    // A recovered exceptional closure keeps its original balance at closure for history.
    const recovery = session.closureType === "EXCEPTIONAL" && session.exceptionalRecovery ? session.exceptionalRecovery : null;
    if (table.clearingOutstandingMinor !== 0 || session.outstandingMinor !== 0
      || (!recovery && (session.outstandingAtCloseMinor ?? 0) !== 0) || (session.reservedMinor ?? 0) !== 0
      || (session.grossTotalMinor ?? 0) !== (session.paidMinor ?? 0)
      || gross + (session.serviceChargeMinor ?? 0) + (recovery?.adjustmentMinor ?? 0) !== (session.paidMinor ?? 0)
      || (session.activeTaskCount ?? 0) !== 0
      || records.orders.some((doc) => unfinished(doc) || (doc.data().outstandingMinor ?? 0) !== 0)
      || records.preparationTasks.some(unfinished)
      || records.itemPaymentAccounts.some((doc) => doc.data().status === "RESERVED")
      || records.paymentIntents.some((doc) => doc.data().status === "OPEN")) {
      fail("failed-precondition", "Resolve all orders, payment locks and balances before clearing.");
    }
    const undoId = db.collection("auditLogs").doc().id;
    tx.update(tableRef, {
      lastClearing: { id: undoId, sessionId, at: Timestamp.now() },
      previousClearing: null,
      seatingStatus: "FREE",
      clearingSessionId: null,
      clearingOutstandingMinor: 0,
      updatedAt: Timestamp.now(),
    });
    audit(tx, db, {
      restaurantId: table.restaurantId,
      branchId: table.branchId,
      tableId,
      tableLabel: typeof table.label === "string" ? table.label : "",
      action: "TABLE_CLEARED", undoId,
      actorId: staffUid,
      actorRole: String(profile.role ?? ""),
      actorName: profile.displayName ?? profile.mode ?? null,
      sessionId,
    });
    return { tableId, seatingStatus: "FREE", clearingSessionId: sessionId, undoId };
  });
}

async function assertBranch(db, restaurantId, branchId) {
  const branchSnap = await db.collection("branches").doc(branchId).get();
  if (!branchSnap.exists || branchSnap.data().restaurantId !== restaurantId) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }
}

export async function performAddWaitlistEntry(db, staffUid, data) {
  const restaurantId = normalizeDocId(data?.restaurantId, "restaurantId");
  const branchId = normalizeDocId(data?.branchId, "branchId");
  const guestName = text(data?.guestName, "guestName", 80);
  if (!guestName) fail("invalid-argument", "Guest name is required.");
  const partySize = parseGuestLimit(data?.partySize);
  const phone = text(data?.phone, "phone", 30);
  const notes = text(data?.notes, "notes", 200);
  const ref = db.collection("waitlistEntries").doc();
  const now = Timestamp.now();
  await db.runTransaction(async (tx) => {
    const profile = await staffProfile(db, staffUid, tx);
    if (!mayManageWaitlist(profile, restaurantId, branchId)) fail("permission-denied", "Only a hostess can change the waitlist.");
    const branch = await tx.get(db.collection("branches").doc(branchId));
    if (branch.data()?.restaurantId !== restaurantId || branch.data().active === false) fail("failed-precondition", "Invalid branch.");
    tx.set(ref, {
      restaurantId,
      branchId,
      guestName,
      partySize,
      phone: phone || null,
      notes: notes || null,
      status: "WAITING",
      claimedBy: null,
      createdAt: now,
      updatedAt: now,
    });
    audit(tx, db, {
      restaurantId,
      branchId,
      action: "WAITLIST_ADDED",
      actorId: staffUid,
      actorRole: String(profile.role ?? ""),
      actorName: profile.displayName ?? profile.mode ?? null,
      entryId: ref.id,
      partySize,
    });
  });
  return { entryId: ref.id, status: "WAITING" };
}

export async function performRemoveWaitlistEntry(db, staffUid, data) {
  const entryId = normalizeDocId(data?.entryId, "entryId");
  const ref = db.collection("waitlistEntries").doc(entryId);
  await db.runTransaction(async (tx) => {
    const profile = await staffProfile(db, staffUid, tx);
    const snap = await tx.get(ref);
    if (!snap.exists) fail("not-found", "Waitlist entry was not found.");
    const entry = snap.data();
    if (!mayManageWaitlist(profile, entry.restaurantId, entry.branchId)) {
      fail("permission-denied", "Only a hostess can change the waitlist.");
    }
    if (entry.status !== "WAITING" && entry.status !== "SEATING") {
      fail("failed-precondition", "This waitlist entry can no longer be removed.");
    }
    tx.delete(ref);
    audit(tx, db, {
      restaurantId: entry.restaurantId,
      branchId: entry.branchId,
      action: "WAITLIST_REMOVED",
      actorId: staffUid,
      actorRole: String(profile.role ?? ""),
      actorName: profile.displayName ?? profile.mode ?? null,
      entryId,
    });
  });
  return { entryId, removed: true };
}

/** Test-only crash point after the session write is queued and before the waitlist delete. */
let afterWaitlistSessionWrite = null;

export function setSeatWaitlistAfterSessionWriteForTests(hook) {
  afterWaitlistSessionWrite = hook;
}

export async function performSeatWaitlistParty(db, staffUid, data) {
  if (typeof staffUid !== "string" || staffUid.length === 0 || staffUid.includes("/")) {
    fail("unauthenticated", "Staff authentication is required.");
  }
  if (data?.action === "MOVE_TABLE") return performMoveTable(db, staffUid, data);
  if (data?.action !== undefined) fail("invalid-argument", "Unknown seating action.");
  const entryId = normalizeDocId(data?.entryId, "entryId");
  const tableId = normalizeDocId(data?.tableId, "tableId");
  const entryRef = db.collection("waitlistEntries").doc(entryId);

  return db.runTransaction(async (tx) => {
    const [entrySnap, profile, tableSnap] = await Promise.all([
      tx.get(entryRef),
      staffProfile(db, staffUid, tx),
      tx.get(db.collection("tables").doc(tableId)),
    ]);
    if (!entrySnap.exists) fail("failed-precondition", "This party is already being seated.");
    if (!tableSnap.exists) fail("not-found", "Table does not exist.");
    const entry = entrySnap.data();
    const table = tableSnap.data();
    if (!mayManageWaitlist(profile, entry.restaurantId, entry.branchId)) {
      fail("permission-denied", "Only a hostess can change the waitlist.");
    }
    if (entry.status !== "WAITING" && entry.status !== "SEATING") {
      fail("failed-precondition", "This party is no longer waiting.");
    }
    if (table.restaurantId !== entry.restaurantId || table.branchId !== entry.branchId) {
      fail("failed-precondition", "Choose a free table in the same branch.");
    }
    const guestLimit = parseGuestLimit(entry.partySize);
    const opened = await openTableSessionWithinTransaction(tx, db, staffUid, { tableId, guestLimit });
    if (opened.sessionCreated && afterWaitlistSessionWrite) await afterWaitlistSessionWrite();
    if (!opened.sessionCreated) {
      if (entry.status !== "WAITING") {
        tx.update(entryRef, { status: "WAITING", claimedBy: null, updatedAt: Timestamp.now() });
      }
      return {
        entryId,
        sessionId: opened.sessionId,
        guestLimit: opened.guestLimit ?? null,
        sessionCreated: false,
        entryRemoved: false,
        entryRetained: true,
        outcome: "TABLE_ALREADY_OPEN",
      };
    }
    tx.delete(entryRef);
    audit(tx, db, {
      restaurantId: entry.restaurantId,
      branchId: entry.branchId,
      tableId,
      action: "WAITLIST_SEATED",
      actorId: staffUid,
      actorRole: String(profile.role ?? ""),
      actorName: profile.displayName ?? profile.mode ?? null,
      entryId,
      sessionId: opened.sessionId,
      guestLimit,
    });
    return {
      entryId,
      sessionId: opened.sessionId,
      guestLimit,
      sessionCreated: true,
      entryRemoved: true,
      entryRetained: false,
      outcome: "SEATED",
    };
  }, { maxAttempts: JOIN_ATTEMPTS });
}

/** Keep the visit as the billing and membership key. Physical entry links never move. */
export async function performMoveTable(db, staffUid, data) {
  const fromTableId = normalizeDocId(data?.fromTableId, "fromTableId");
  const toTableId = normalizeDocId(data?.toTableId, "toTableId");
  const sessionId = normalizeDocId(data?.sessionId, "sessionId");
  if (fromTableId === toTableId) fail("invalid-argument", "Choose a different table.");
  const tables = db.collection("tables");
  const visits = db.collection("tableSessions");
  const openAt = (id) => visits.where("tableId", "==", id).where("status", "==", "OPEN").limit(2);
  const result = await db.runTransaction(async (tx) => {
    const [account, source, destination] = await Promise.all([
      staffProfile(db, staffUid, tx), tx.get(tables.doc(fromTableId)), tx.get(tables.doc(toTableId)),
    ]);
    const from = source.data();
    const to = destination.data();
    if (!from || !to) fail("not-found", "Table does not exist.");
    const { restaurantId, branchId } = from;
    const profile = staffProfileFor(account, restaurantId);
    if (!canSeat(profile, from) || !sameBranch(to, restaurantId, branchId)) {
      fail("permission-denied", "Choose tables in the same authorized branch.");
    }
    if (from.active === false || from.activeTableSessionId !== sessionId || from.seatingStatus === "NEEDS_CLEARING"
      || from.clearingSessionId || Number(from.clearingOutstandingMinor ?? 0) !== 0
      || to.active === false || to.activeTableSessionId || (to.seatingStatus ?? "FREE") !== "FREE"
      || to.clearingSessionId || Number(to.clearingOutstandingMinor ?? 0) !== 0) {
      fail("failed-precondition", "The visit or destination is no longer available.");
    }
    const [restaurant, branch, current, occupied] = await Promise.all([
      tx.get(db.collection("restaurants").doc(restaurantId)), tx.get(db.collection("branches").doc(branchId)),
      tx.get(openAt(fromTableId)), tx.get(openAt(toTableId)),
    ]);
    const visit = current.docs[0];
    if (!restaurant.exists || restaurant.data().active === false || branch.data()?.restaurantId !== restaurantId
      || branch.data().active === false || !occupied.empty || current.size !== 1 || visit.id !== sessionId
      || !sameBranch(visit.data(), restaurantId, branchId)) {
      fail("failed-precondition", "The visit or destination is no longer available.");
    }
    const session = visit.data();
    const [members, records] = await Promise.all([
      tx.get(visit.ref.collection("participants")),
      visitRecords(tx, db, sessionId, session, [...billingCollections, "draftCarts", "orderDrafts"]),
    ]);
    const capacity = to.seats ?? to.seatCount ?? to.capacity;
    if (capacity != null && (!Number.isInteger(capacity)
      || capacity < Math.max(members.size, session.seatedGuestCount ?? 0, session.guestLimit ?? 0))) {
      fail("failed-precondition", "This table does not have enough seats.");
    }
    for (const member of members.docs) {
      const person = member.data();
      if (!sameBranch(person, restaurantId, branchId) || person.tableSessionId !== sessionId
        || person.tableId !== fromTableId || person.authUid !== member.id) {
        fail("failed-precondition", "The participant does not match this visit.");
      }
    }
    const now = Timestamp.now();
    const moved = {
      tableId: toTableId, tableLabel: String(to.label ?? ""),
      movedFromTableId: fromTableId, movedFromTableLabel: String(from.label ?? ""), movedAt: now,
    };
    // Completed tickets, settled payments and service-request identities remain historical.
    const live = [
      ...records.orders, ...records.draftCarts, ...records.orderDrafts.filter((doc) => doc.data().status === "DRAFT"),
      ...records.preparationTasks.filter(unfinished),
      ...records.itemPaymentAccounts.filter((doc) => doc.data().status === "RESERVED"),
      ...records.paymentIntents.filter((doc) => doc.data().status === "OPEN"),
    ];
    if (live.some((doc) => doc.data().tableId != null && doc.data().tableId !== fromTableId)) {
      fail("failed-precondition", "A live record does not match the source table.");
    }
    tx.update(source.ref, { activeTableSessionId: null, seatingStatus: "FREE", updatedAt: now });
    tx.update(destination.ref, { previousClearing: to.lastClearing?.undone ? null : to.lastClearing ?? null, lastClearing: null, activeTableSessionId: sessionId, seatingStatus: "SEATED", updatedAt: now });
    // Every earlier table stays recorded so a seated guest can resume from the link they used.
    const previousTableIds = [...new Set([
      ...(Array.isArray(session.previousTableIds) ? session.previousTableIds : []), session.movedFromTableId, fromTableId,
    ])].filter((id) => typeof id === "string" && id && id !== toTableId);
    tx.update(visit.ref, { ...moved, previousTableIds, updatedAt: now });
    for (const member of members.docs) tx.update(member.ref, { tableId: toTableId });
    for (const doc of live) tx.update(doc.ref, moved);
    audit(tx, db, {
      action: "TABLE_MOVED", restaurantId, branchId, sessionId, ...moved, fromTableId, toTableId,
      actorId: staffUid, actorRole: profile.role, actorName: profile.displayName ?? profile.mode ?? null,
    });
    return { sessionId, fromTableId, toTableId };
  }, { maxAttempts: JOIN_ATTEMPTS });
  await touchGuestTableView(db, sessionId);
  return result;
}

function publicEntry(table) {
  const token = typeof table.publicToken === "string" ? table.publicToken : null;
  const state = table.publicTokenState === "ACTIVE" || table.publicTokenState === "DISABLED" || table.publicTokenState === "REVOKED"
    ? table.publicTokenState
    : null;
  if (!token || !state) return { publicToken: null, publicTokenState: null };
  return { publicToken: token, publicTokenState: state };
}

async function clearingSince(db, tableId, table, restaurantId, branchId) {
  const id = table.clearingSessionId;
  if (typeof id !== "string" || !id || id.includes("/") || table.activeTableSessionId) return null;
  const snap = await db.collection("tableSessions").doc(id).get();
  const visit = snap.data();
  if (!snap.exists || visit.status !== "CLOSED" || visit.tableId !== tableId
    || !sameBranch(visit, restaurantId, branchId)) return null;
  const time = visit.closedAt?.toMillis?.();
  return Number.isFinite(time) && time > 0 ? time : null;
}

export async function performGetSeatingBoard(db, staffUid, data) {
  const account = await staffProfile(db, staffUid);
  const restaurantId = normalizeDocId(data?.restaurantId, "restaurantId");
  const branchId = normalizeDocId(data?.branchId, "branchId");
  const profile = staffProfileFor(account, restaurantId);
  const scopeTable = { restaurantId, branchId };
  if (deviceMatches(profile, "RUNNERS", restaurantId, branchId)) {
    await assertBranch(db, restaurantId, branchId);
    const clearing = await db.collection("tables").where("restaurantId", "==", restaurantId)
      .where("branchId", "==", branchId).get();
    const tables = await Promise.all(clearing.docs.filter((doc) => doc.data().seatingStatus === "NEEDS_CLEARING")
      .map(async (doc) => ({ id: doc.id, label: doc.data().label, seatingStatus: "NEEDS_CLEARING",
        clearingSessionId: doc.data().clearingSessionId ?? null,
        clearingSinceMs: await clearingSince(db, doc.id, doc.data(), restaurantId, branchId),
        clearingOutstandingMinor: Number(doc.data().clearingOutstandingMinor ?? 0) })));
    const cleared = clearing.docs.flatMap((doc) => {
      const table = doc.data();
      const last = table.lastClearing;
      if (table.seatingStatus !== "FREE" || table.activeTableSessionId || !last?.id || last.undone) return [];
      return [{ tableId: doc.id, label: table.label, clearingSessionId: last.sessionId, undoId: last.id }];
    });
    return { restaurantId, branchId, canManageWaitlist: false, waitlist: [], tables, cleared };
  }
  if (!deviceMatches(profile, "HOSTESS", restaurantId, branchId) && !staffMaySeat(profile, scopeTable)) fail("permission-denied", "Caller cannot view this seating board.");
  await assertBranch(db, restaurantId, branchId);

  const [tablesSnap, sessionsSnap] = await Promise.all([
    db.collection("tables").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).get(),
    db.collection("tableSessions").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).where("status", "==", "OPEN").get(),
  ]);
  let conversationDocs = [];
  try {
    conversationDocs = (await db.collection("conversationSessions").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).limit(80).get()).docs;
  } catch (error) {
    const message = String(error?.message ?? "");
    if (!message.toLowerCase().includes("index")) throw error;
  }
  const attentionTables = new Set();
  for (const doc of conversationDocs) {
    const row = doc.data();
    if (row.status !== "ACTIVE") continue;
    const needsPerson = row.agentStatus === "NEEDS_HUMAN" || row.agentStatus === "ERROR" || row.controlMode === "HUMAN_ACTIVE";
    if (needsPerson && typeof row.tableId === "string" && row.tableId) attentionTables.add(row.tableId);
  }
  const sessions = new Map(sessionsSnap.docs.map((doc) => [doc.data().tableId, { id: doc.id, ...doc.data() }]));
  const tables = [];
  for (const doc of tablesSnap.docs) {
    const table = doc.data();
    const session = sessions.get(doc.id) ?? null;
    let participants = [];
    let floorAttention = false;
    if (session && session.status === "OPEN") {
      const [people, tasks, requests] = await Promise.all([
        db.collection("tableSessions").doc(session.id).collection("participants").get(),
        db.collection("preparationTasks").where("tableSessionId", "==", session.id).get(),
        db.collection("tableSessions").doc(session.id).collection("serviceRequests").get(),
      ]);
      participants = people.docs.map((person) => ({
        authUid: person.id,
        displayName: typeof person.data().displayName === "string" && person.data().displayName ? person.data().displayName : null,
      }));
      floorAttention = visitNeedsAttention(
        tasks.docs.map((task) => task.data()).filter((task) => sameBranch(task, restaurantId, branchId)),
        requests.docs.map((request) => request.data()),
      );
    }
    const limit = session && Number.isInteger(Number(session.guestLimit)) ? Number(session.guestLimit) : null;
    const manageEntry = profile.role === "RESTAURANT_OWNER" && profile.restaurantIds.includes(restaurantId);
    tables.push({
      id: doc.id,
      label: typeof table.label === "string" ? table.label : "",
      active: table.active !== false,
      seats: table.seats ?? table.seatCount ?? table.capacity ?? null,
      tableShape: table.tableShape ?? "ROUND",
      tableSize: table.tableSize ?? "MEDIUM",
      area: areaOf(table),
      posX: percent(table.posX),
      posY: percent(table.posY),
      ...(profile.role === "SHIFT_MANAGER" && session && table.activeTableSessionId === session.id
        && table.previousClearing?.id && !table.previousClearing.corrected ? {
        previousClearing: { eventId: table.previousClearing.id, sessionId: table.previousClearing.sessionId,
          at: timestampIso(table.previousClearing.at) },
      } : {}),
      seatingStatus: visualStatus(table, session, attentionTables.has(doc.id) || floorAttention),
      clearingSessionId: !session && table.seatingStatus === "NEEDS_CLEARING" ? table.clearingSessionId ?? null : null,
      clearingSinceMs: !session && table.seatingStatus === "NEEDS_CLEARING"
        ? await clearingSince(db, doc.id, table, restaurantId, branchId) : null,
      clearingOutstandingMinor: Number(table.clearingOutstandingMinor ?? 0),
      session: session && session.status === "OPEN" ? {
        sessionId: session.id,
        status: "OPEN",
        openedAt: timestampIso(session.openedAt),
        guestLimit: limit,
        seatedGuestCount: Number.isInteger(Number(session.seatedGuestCount)) ? Number(session.seatedGuestCount) : limit,
        participantCount: participants.length,
        participants,
        currency: typeof session.currency === "string" ? session.currency : "ILS",
        grossTotalMinor: Number(session.grossTotalMinor ?? 0),
        paidMinor: Number(session.paidMinor ?? 0),
        outstandingMinor: Number(session.outstandingMinor ?? 0),
        openOrderCount: Number(session.openOrderCount ?? 0),
        activeTaskCount: Number(session.activeTaskCount ?? 0),
      } : null,
      ...(manageEntry ? publicEntry(table) : { publicToken: null, publicTokenState: null }),
    });
  }
  tables.sort((left, right) => left.label.localeCompare(right.label, undefined, { numeric: true }));

  let waitlist = [];
  if (mayManageWaitlist(profile, restaurantId, branchId)) {
    const waiting = await db.collection("waitlistEntries").where("restaurantId", "==", restaurantId).where("branchId", "==", branchId).get();
    waitlist = waiting.docs
      .map((doc) => ({ id: doc.id, ...doc.data() }))
      .filter((entry) => entry.status === "WAITING" || entry.status === "SEATING")
      .map((entry) => ({
        entryId: entry.id,
        guestName: String(entry.guestName ?? ""),
        partySize: Number(entry.partySize ?? 0),
        phone: entry.phone ? String(entry.phone) : null,
        notes: entry.notes ? String(entry.notes) : null,
        status: entry.status === "SEATING" ? "SEATING" : "WAITING",
        createdAt: timestampIso(entry.createdAt),
      }))
      .sort((left, right) => String(left.createdAt ?? "").localeCompare(String(right.createdAt ?? "")));
  }

  return {
    restaurantId,
    branchId,
    canManageWaitlist: mayManageWaitlist(profile, restaurantId, branchId),
    tables,
    waitlist,
  };
}

const FLOOR_TABLE_KEYS = new Set(["tableId", "area", "posX", "posY"]);

function parseArea(entry) {
  if (!Object.prototype.hasOwnProperty.call(entry, "area")) fail("invalid-argument", "area is required.");
  const value = entry.area;
  if (value === null || value === "") return null;
  if (validArea(value)) return value;
  fail("invalid-argument", "area must be INSIDE, PATIO, a named custom area, or empty.");
}

function parseCoordinate(entry, label) {
  if (!Object.prototype.hasOwnProperty.call(entry, label)) fail("invalid-argument", `${label} is required.`);
  const value = entry[label];
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
    fail("invalid-argument", `${label} must be a number from 0 to 100.`);
  }
  return Math.round(value * 10) / 10;
}

function parsePlacements(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    fail("invalid-argument", "tables must list the layout changes.");
  }
  const seen = new Set();
  return value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      fail("invalid-argument", "Each floor plan row must describe one table.");
    }
    for (const key of Object.keys(entry)) {
      if (!FLOOR_TABLE_KEYS.has(key)) {
        fail("invalid-argument", "Floor plan updates cannot change other table fields.");
      }
    }
    const tableId = normalizeDocId(entry.tableId, "tableId");
    if (seen.has(tableId)) fail("invalid-argument", "Each table can appear once.");
    seen.add(tableId);
    const area = parseArea(entry);
    const posX = parseCoordinate(entry, "posX");
    const posY = parseCoordinate(entry, "posY");
    if ((posX === null) !== (posY === null)) {
      fail("invalid-argument", "posX and posY must both be set or both be empty.");
    }
    if (area === null && posX !== null) {
      fail("invalid-argument", "An unassigned table cannot keep a floor position.");
    }
    return { tableId, area, posX, posY };
  });
}

/** Validates a floor-plan payload. Role and restaurant id on the payload are ignored. */
export function parseFloorPlanRequest(data) {
  return {
    branchId: normalizeDocId(data?.branchId, "branchId"),
    tables: parsePlacements(data?.tables),
  };
}

function mayEditFloor(profile, restaurantId) {
  if (!profile || profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  return profile.role === "RESTAURANT_OWNER"
    && Array.isArray(profile.restaurantIds)
    && profile.restaurantIds.includes(restaurantId);
}

export async function performSaveFloorPlan(db, staffUid, data) {
  if (typeof staffUid !== "string" || staffUid.length === 0 || staffUid.includes("/")) {
    fail("unauthenticated", "Staff authentication is required.");
  }
  const request = parseFloorPlanRequest(data ?? {});
  const userRef = db.collection("users").doc(staffUid);
  const branchRef = db.collection("branches").doc(request.branchId);
  const tableRefs = request.tables.map((row) => db.collection("tables").doc(row.tableId));

  return db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    const branchSnap = await tx.get(branchRef);
    const tableSnaps = await Promise.all(tableRefs.map((ref) => tx.get(ref)));
    if (!userSnap.exists || userSnap.data().active !== true) {
      fail("permission-denied", "An active staff profile is required.");
    }
    if (!branchSnap.exists) fail("not-found", "Branch does not exist.");
    const restaurantId = branchSnap.data().restaurantId;
    if (typeof restaurantId !== "string" || restaurantId.length === 0) {
      fail("failed-precondition", "The table hierarchy is inconsistent.");
    }
    const profile = staffProfileFor(userSnap.data(), restaurantId);
    if (!mayEditFloor(profile, restaurantId)) {
      fail("permission-denied", "Caller cannot edit this floor plan.");
    }
    const rows = tableSnaps.map((snap, index) => {
      if (!snap.exists) fail("not-found", "Table does not exist.");
      const table = snap.data();
      if (table.restaurantId !== restaurantId || table.branchId !== request.branchId) {
        fail("permission-denied", "Caller cannot edit this floor plan.");
      }
      return { ref: tableRefs[index], placement: request.tables[index] };
    });
    const now = Timestamp.now();
    for (const row of rows) {
      tx.update(row.ref, {
        area: row.placement.area,
        posX: row.placement.posX,
        posY: row.placement.posY,
        updatedAt: now,
      });
    }
    audit(tx, db, {
      restaurantId,
      branchId: request.branchId,
      action: "FLOOR_PLAN_SAVED",
      actorId: staffUid,
      actorRole: String(profile.role ?? ""),
      actorName: profile.displayName ?? profile.mode ?? null,
      tableIds: rows.map((row) => row.placement.tableId),
    });
    return { updated: rows.length };
  });
}
