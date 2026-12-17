import { activeDevice, deviceMatches } from "./stationDevices.js";
import { Timestamp } from "firebase-admin/firestore";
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

async function staffProfile(db, uid) {
  if (typeof uid !== "string" || uid.length === 0 || uid.includes("/")) {
    fail("unauthenticated", "Staff authentication is required.");
  }
  const snap = await db.collection("users").doc(uid).get();
  if (snap.data()?.active === true) return snap.data();
  const device = activeDevice(await db.collection("stationDevices").doc(uid).get());
  if (device && ["HOSTESS", "RUNNERS"].includes(device.mode)) return { ...device, role: "STATION_DEVICE" };
  fail("permission-denied", "An active staff profile is required.");
}

function sameBranch(profile, restaurantId, branchId) {
  return profile.restaurantId === restaurantId && profile.branchId === branchId;
}

function mayManageWaitlist(profile, restaurantId, branchId) {
  if (!profile || profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  return (profile.role === "HOSTESS" && sameBranch(profile, restaurantId, branchId))
    || deviceMatches(profile, "HOSTESS", restaurantId, branchId);
}

function areaOf(table) {
  return table.area === "INSIDE" || table.area === "PATIO" ? table.area : null;
}

function percent(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) return null;
  return number;
}

function visualStatus(table, session, needsAttention) {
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

function audit(tx, db, entry) {
  tx.set(db.collection("auditLogs").doc(), { ...entry, at: Timestamp.now() });
}

export async function performUpdateGuestLimit(db, staffUid, data) {
  const tableId = normalizeDocId(data?.tableId, "tableId");
  const guestLimit = parseGuestLimit(data?.guestLimit);
  const tableRef = db.collection("tables").doc(tableId);
  const userRef = db.collection("users").doc(staffUid);
  if (typeof staffUid !== "string" || staffUid.length === 0 || staffUid.includes("/")) {
    fail("unauthenticated", "Staff authentication is required.");
  }

  return db.runTransaction(async (tx) => {
    const [userSnap, tableSnap, deviceSnap] = await Promise.all([
      tx.get(userRef), tx.get(tableRef), tx.get(db.collection("stationDevices").doc(staffUid)),
    ]);
    if (!tableSnap.exists) fail("not-found", "Table does not exist.");
    const table = tableSnap.data();
    const device = activeDevice(deviceSnap, "HOSTESS");
    const profile = userSnap.data() ?? (device ? { ...device, role: "STATION_DEVICE" } : null);
    if (!deviceMatches(device, "HOSTESS", table.restaurantId, table.branchId)
      && !deviceMatches(device, "RUNNERS", table.restaurantId, table.branchId) && !staffMaySeat(profile, table)) fail("permission-denied", "Caller cannot update this table.");
    const sessionId = typeof table.activeTableSessionId === "string" ? table.activeTableSessionId : "";
    if (!sessionId) fail("failed-precondition", "This table does not have an open session.");
    const sessionRef = db.collection("tableSessions").doc(sessionId);
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN" || sessionSnap.data().tableId !== tableId) {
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
      guestLimit,
      participantCount: members.size,
    });
    return { tableId, sessionId, guestLimit, participantCount: members.size };
  });
}

export async function performClearTable(db, staffUid, data) {
  const tableId = normalizeDocId(data?.tableId, "tableId");
  const acknowledgeUnpaid = data?.acknowledgeUnpaid === true;
  const tableRef = db.collection("tables").doc(tableId);
  const userRef = db.collection("users").doc(staffUid);
  if (typeof staffUid !== "string" || staffUid.length === 0 || staffUid.includes("/")) {
    fail("unauthenticated", "Staff authentication is required.");
  }

  return db.runTransaction(async (tx) => {
    const [userSnap, tableSnap, deviceSnap] = await Promise.all([
      tx.get(userRef), tx.get(tableRef), tx.get(db.collection("stationDevices").doc(staffUid)),
    ]);
    if (!tableSnap.exists) fail("not-found", "Table does not exist.");
    const table = tableSnap.data();
    const device = activeDevice(deviceSnap, null);
    const profile = userSnap.data() ?? (device ? { ...device, role: "STATION_DEVICE" } : null);
    if (!deviceMatches(device, "HOSTESS", table.restaurantId, table.branchId)
      && !deviceMatches(device, "RUNNERS", table.restaurantId, table.branchId) && !staffMaySeat(profile, table)) fail("permission-denied", "Caller cannot clear this table.");
    if (table.seatingStatus !== "NEEDS_CLEARING") {
      fail("failed-precondition", "Only a table that needs clearing can be marked free.");
    }
    const open = await tx.get(db.collection("tableSessions").where("tableId", "==", tableId).where("status", "==", "OPEN").limit(1));
    if (!open.empty) fail("failed-precondition", "Close the table session before clearing the table.");
    const outstanding = Number(table.clearingOutstandingMinor ?? 0);
    if (outstanding > 0 && (!acknowledgeUnpaid || profile?.role === "STATION_DEVICE")) {
      fail("failed-precondition", "This table still has an unpaid balance. It was not cleared or settled.");
    }
    tx.update(tableRef, {
      seatingStatus: "FREE",
      clearingOutstandingMinor: 0,
      updatedAt: Timestamp.now(),
    });
    audit(tx, db, {
      restaurantId: table.restaurantId,
      branchId: table.branchId,
      tableId,
      tableLabel: typeof table.label === "string" ? table.label : "",
      action: "TABLE_CLEARED",
      actorId: staffUid,
      actorRole: String(profile.role ?? ""),
      acknowledgedUnpaidMinor: outstanding > 0 ? outstanding : 0,
    });
    return { tableId, seatingStatus: "FREE", acknowledgedUnpaidMinor: outstanding > 0 ? outstanding : 0 };
  });
}

async function assertBranch(db, restaurantId, branchId) {
  const branchSnap = await db.collection("branches").doc(branchId).get();
  if (!branchSnap.exists || branchSnap.data().restaurantId !== restaurantId) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }
}

export async function performAddWaitlistEntry(db, staffUid, data) {
  const profile = await staffProfile(db, staffUid);
  const restaurantId = normalizeDocId(data?.restaurantId, "restaurantId");
  const branchId = normalizeDocId(data?.branchId, "branchId");
  if (!mayManageWaitlist(profile, restaurantId, branchId)) fail("permission-denied", "Only a hostess can change the waitlist.");
  await assertBranch(db, restaurantId, branchId);
  const guestName = text(data?.guestName, "guestName", 80);
  if (!guestName) fail("invalid-argument", "Guest name is required.");
  const partySize = parseGuestLimit(data?.partySize);
  const phone = text(data?.phone, "phone", 30);
  const notes = text(data?.notes, "notes", 200);
  const ref = db.collection("waitlistEntries").doc();
  const now = Timestamp.now();
  await db.runTransaction(async (tx) => {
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
      entryId: ref.id,
      partySize,
    });
  });
  return { entryId: ref.id, status: "WAITING" };
}

export async function performRemoveWaitlistEntry(db, staffUid, data) {
  const entryId = normalizeDocId(data?.entryId, "entryId");
  const profile = await staffProfile(db, staffUid);
  const ref = db.collection("waitlistEntries").doc(entryId);
  await db.runTransaction(async (tx) => {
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
  const entryId = normalizeDocId(data?.entryId, "entryId");
  const tableId = normalizeDocId(data?.tableId, "tableId");
  const entryRef = db.collection("waitlistEntries").doc(entryId);

  return db.runTransaction(async (tx) => {
    const [entrySnap, userSnap, tableSnap, deviceSnap] = await Promise.all([
      tx.get(entryRef),
      tx.get(db.collection("users").doc(staffUid)),
      tx.get(db.collection("tables").doc(tableId)),
      tx.get(db.collection("stationDevices").doc(staffUid)),
    ]);
    if (!entrySnap.exists) fail("failed-precondition", "This party is already being seated.");
    if (!tableSnap.exists) fail("not-found", "Table does not exist.");
    const entry = entrySnap.data();
    const device = activeDevice(deviceSnap, "HOSTESS");
    const profile = userSnap.data() ?? (device ? { ...device, role: "STATION_DEVICE" } : null);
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

function publicEntry(table) {
  const token = typeof table.publicToken === "string" ? table.publicToken : null;
  const state = table.publicTokenState === "ACTIVE" || table.publicTokenState === "DISABLED" || table.publicTokenState === "REVOKED"
    ? table.publicTokenState
    : null;
  if (!token || !state) return { publicToken: null, publicTokenState: null };
  return { publicToken: token, publicTokenState: state };
}

export async function performGetSeatingBoard(db, staffUid, data) {
  const profile = await staffProfile(db, staffUid);
  const restaurantId = normalizeDocId(data?.restaurantId, "restaurantId");
  const branchId = normalizeDocId(data?.branchId, "branchId");
  const scopeTable = { restaurantId, branchId };
  if (deviceMatches(profile, "RUNNERS", restaurantId, branchId)) {
    const clearing = await db.collection("tables").where("restaurantId", "==", restaurantId)
      .where("branchId", "==", branchId).get();
    return { restaurantId, branchId, canManageWaitlist: false, waitlist: [], tables: clearing.docs
      .filter((doc) => doc.data().seatingStatus === "NEEDS_CLEARING")
      .map((doc) => ({ id: doc.id, label: doc.data().label, seatingStatus: "NEEDS_CLEARING",
        clearingOutstandingMinor: Number(doc.data().clearingOutstandingMinor ?? 0) })) };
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
    if (session && session.status === "OPEN") {
      const people = await db.collection("tableSessions").doc(session.id).collection("participants").get();
      participants = people.docs.map((person) => ({
        authUid: person.id,
        displayName: typeof person.data().displayName === "string" && person.data().displayName ? person.data().displayName : null,
      }));
    }
    const limit = session && Number.isInteger(Number(session.guestLimit)) ? Number(session.guestLimit) : null;
    const manageEntry = profile.role === "PLATFORM_ADMIN"
      || profile.role === "RESTAURANT_OWNER"
      || profile.role === "SHIFT_MANAGER";
    tables.push({
      id: doc.id,
      label: typeof table.label === "string" ? table.label : "",
      active: table.active !== false,
      area: areaOf(table),
      posX: percent(table.posX),
      posY: percent(table.posY),
      seatingStatus: visualStatus(table, session, attentionTables.has(doc.id)),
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
  if (value === "INSIDE" || value === "PATIO") return value;
  fail("invalid-argument", "area must be INSIDE, PATIO, or empty.");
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
    const profile = userSnap.data();
    const restaurantId = branchSnap.data().restaurantId;
    if (typeof restaurantId !== "string" || restaurantId.length === 0) {
      fail("failed-precondition", "The table hierarchy is inconsistent.");
    }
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
      tableIds: rows.map((row) => row.placement.tableId),
    });
    return { updated: rows.length };
  });
}
