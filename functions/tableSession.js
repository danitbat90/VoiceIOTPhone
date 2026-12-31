import { activeDevice, deviceMatches } from "./stationDevices.js";
import { publicRasterImage } from "./publicRasterImage.js";
import { randomBytes } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { touchGuestTableView } from "./guestTablePublish.js";
import { publicRestaurantThemeId } from "./restaurantTheme.js";
import { staffProfileFor } from "./staffMemberships.js";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const ENTRY_ACTIONS = new Set(["issue", "disable", "enable", "revoke"]);
export const JOIN_ATTEMPTS = 25;

export class TableSessionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "TableSessionError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new TableSessionError(code, message);
}

/** QR and NFC both use this path. The host is the deployed guest origin. */
export function guestTableEntryPath(publicToken) {
  return `/g/${encodeURIComponent(publicToken)}`;
}

export function generateTableEntryToken(random = randomBytes) {
  return random(32).toString("base64url");
}

export function normalizePublicToken(value) {
  if (typeof value !== "string") fail("invalid-argument", "publicToken is required.");
  const token = value.trim();
  if (!TOKEN_PATTERN.test(token)) fail("invalid-argument", "publicToken is required.");
  return token;
}

export function assertAnonymousGuest(auth) {
  if (!auth?.uid || typeof auth.uid !== "string" || auth.uid.length === 0 || auth.uid.length > 128 || auth.uid.includes("/")) {
    fail("unauthenticated", "Guest authentication is required.");
  }
  const provider = auth.token?.firebase?.sign_in_provider;
  if (provider !== "anonymous") fail("permission-denied", "Guest entry requires anonymous authentication.");
  return auth.uid;
}

function normalizeDocId(value, label) {
  if (typeof value !== "string") fail("invalid-argument", `${label} is required.`);
  const id = value.trim();
  if (id.length === 0 || id.length > 200 || id.includes("/") || id === "." || id === "..") {
    fail("invalid-argument", `${label} is required.`);
  }
  return id;
}

function normalizeAction(value) {
  const action = value === undefined || value === null || value === "" ? "issue" : String(value);
  if (!ENTRY_ACTIONS.has(action)) fail("invalid-argument", "action must be issue, disable, enable, or revoke.");
  return action;
}

function timestampIso(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate().toISOString();
  if (value instanceof Date) return value.toISOString();
  return null;
}

function displayNameOrNull(value) {
  return typeof value === "string" && value.length > 0 ? value : null;
}

const ENTRY_TOKEN_PATTERN = TOKEN_PATTERN;

export function tableEntryAuditAction(action, table) {
  const token = table?.publicToken;
  const hadToken = typeof token === "string" && ENTRY_TOKEN_PATTERN.test(token);
  if (action === "issue") return hadToken ? "TABLE_ENTRY_TOKEN_REPLACED" : "TABLE_ENTRY_TOKEN_ISSUED";
  if (action === "disable") return "TABLE_ENTRY_TOKEN_DISABLED";
  if (action === "enable") return "TABLE_ENTRY_TOKEN_ENABLED";
  return "TABLE_ENTRY_TOKEN_REVOKED";
}

function writeTableEntryAudit(tx, db, profile, table, tableId, staffUid, action, now) {
  tx.set(db.collection("auditLogs").doc(), {
    restaurantId: table.restaurantId,
    branchId: table.branchId,
    tableId,
    tableLabel: typeof table.label === "string" ? table.label : "",
    action: tableEntryAuditAction(action, table),
    actorId: staffUid,
    actorName: displayNameOrNull(profile.displayName),
    actorRole: String(profile.role ?? ""),
    before: table.publicTokenState ?? null,
    after: action === "disable" ? "DISABLED" : action === "revoke" ? "REVOKED" : "ACTIVE",
    at: now,
  });
}

function staffMayManageTable(account, table) {
  const profile = staffProfileFor(account, table.restaurantId);
  return profile?.active === true && profile.role === "RESTAURANT_OWNER"
    && Array.isArray(profile.restaurantIds) && profile.restaurantIds.includes(table.restaurantId);
}

/** Seating is separate from QR administration. Kitchen staff cannot seat. */
export function staffMaySeat(account, table) {
  const profile = staffProfileFor(account, table?.restaurantId);
  if (!profile || profile.active !== true) return false;
  if (profile.role === "PLATFORM_ADMIN") return true;
  if (profile.role === "RESTAURANT_OWNER") {
    return Array.isArray(profile.restaurantIds) && profile.restaurantIds.includes(table.restaurantId);
  }
  return profile.role === "SHIFT_MANAGER"
    && profile.restaurantId === table.restaurantId
    && profile.branchId === table.branchId;
}

export function parseGuestLimit(value) {
  const limit = typeof value === "string" && value.trim() !== "" ? Number(value) : Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > 40) {
    fail("invalid-argument", "guestLimit must be a whole number from 1 to 40.");
  }
  return limit;
}

function assertTokenState(table) {
  if (table.publicTokenState === "REVOKED") fail("failed-precondition", "Table entry token is revoked.");
  if (table.publicTokenState === "DISABLED") fail("failed-precondition", "Table entry token is disabled.");
  if (table.publicTokenState !== "ACTIVE") fail("not-found", "Table entry token is not valid.");
}

function pointerId(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 200 || value.includes("/") || value === "." || value === "..") {
    return null;
  }
  return value;
}

function isOpenVisitForTable(session, tableId, restaurantId, branchId) {
  return Boolean(session
    && session.status === "OPEN"
    && session.tableId === tableId
    && session.restaurantId === restaurantId
    && session.branchId === branchId);
}

function failMultipleOpenSessions(tableId) {
  fail(
    "internal",
    `Multiple OPEN sessions exist for table ${tableId}. No session was selected, created, or modified. Reconcile manually: keep one OPEN session for this table, close the others without deleting their history, and set tables/${tableId}.activeTableSessionId to the remaining session id.`,
  );
}

function openSessionsForTable(db, tableId) {
  return db.collection("tableSessions").where("tableId", "==", tableId).where("status", "==", "OPEN").limit(2);
}

function currencyOf(restaurant) {
  const currency = restaurant?.currency;
  return typeof currency === "string" && /^[A-Z]{3}$/.test(currency) ? currency : "ILS";
}

function emptyLedger(currency) {
  return {
    currency,
    grossItemsMinor: 0,
    serviceChargeMinor: 0,
    grossTotalMinor: 0,
    paidMinor: 0,
    reservedMinor: 0,
    sharedPayableMinor: 0,
    outstandingMinor: 0,
    tipTotalMinor: 0,
    paymentsWithTipsCount: 0,
    openOrderCount: 0,
    activeTaskCount: 0,
  };
}

function joinResult(sessionId, session, participant, sessionCreated, participantCreated, display = {}) {
  return {
    sessionCreated,
    participantCreated,
    session: {
      id: sessionId,
      restaurantId: session.restaurantId,
      branchId: session.branchId,
      tableId: session.tableId,
      tableLabel: session.tableLabel ?? "",
      restaurantName: displayNameOrNull(display.restaurantName) ?? "",
      branchName: displayNameOrNull(display.branchName),
      themeId: publicRestaurantThemeId(display.themeId),
      status: session.status,
      openedAt: timestampIso(session.openedAt),
    },
    participant: {
      language: participant.language ?? null,
      authUid: participant.authUid,
      displayName: displayNameOrNull(participant.displayName),
      joinedAt: timestampIso(participant.joinedAt),
    },
  };
}

function normalizeGuestName(value) {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 60 || /[\u0000-\u001f\u007f]/u.test(name)) {
    fail("invalid-argument", "Guest display name must contain 1 to 60 characters.");
  }
  return name;
}

async function locateGuestTable(db, publicToken) {
  const located = await db.collection("tables").where("publicToken", "==", publicToken).limit(2).get();
  if (located.size !== 1) fail("not-found", "Table entry token is not valid.");
  return located.docs[0].ref;
}

async function readGuestTable(tx, db, tableRef, publicToken, allowClosed = false) {
  const tableSnap = await tx.get(tableRef);
  if (!tableSnap.exists) fail("not-found", "Table entry token is not valid.");
  const table = tableSnap.data();
  if (table.publicToken !== publicToken) fail("not-found", "Table entry token is not valid.");
  assertTokenState(table);
  if (table.active === false) fail("failed-precondition", "This table is not accepting guests.");

  const restaurantId = typeof table.restaurantId === "string" ? table.restaurantId : "";
  const branchId = typeof table.branchId === "string" ? table.branchId : "";
  if (!restaurantId || !branchId || restaurantId.includes("/") || branchId.includes("/")) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }
  const tableId = tableSnap.id;
  const restaurantRef = db.collection("restaurants").doc(restaurantId);
  const branchRef = db.collection("branches").doc(branchId);
  const pointer = pointerId(table.activeTableSessionId);
  const existingSessionRef = pointer ? db.collection("tableSessions").doc(pointer) : null;
  const reads = [tx.get(restaurantRef), tx.get(branchRef)];
  if (existingSessionRef) reads.push(tx.get(existingSessionRef));
  const snaps = await Promise.all(reads);
  const restaurantSnap = snaps[0];
  const branchSnap = snaps[1];
  const existingSessionSnap = existingSessionRef ? snaps[2] : null;

  if (!restaurantSnap.exists || restaurantSnap.data().active === false) {
    fail("failed-precondition", "This restaurant is not active.");
  }
  if (!branchSnap.exists) fail("failed-precondition", "The table hierarchy is inconsistent.");
  const branch = branchSnap.data();
  if (branch.restaurantId !== restaurantId || table.restaurantId !== restaurantId || table.branchId !== branchId) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }
  if (branch.active === false) fail("failed-precondition", "This branch is not active.");
  if (branch.orderingEnabled === false) fail("failed-precondition", "This branch is not eligible for guest entry.");

  const existing = existingSessionSnap?.exists ? existingSessionSnap.data() : null;
  const openMatch = isOpenVisitForTable(existing, tableId, restaurantId, branchId);
  let sessionRef = existingSessionRef;
  let session = existing;
  if (!openMatch) {
    const found = await tx.get(openSessionsForTable(db, tableId));
    if (found.size > 1) failMultipleOpenSessions(tableId);
    if (found.size === 0 && allowClosed) return { table, sessionRef: null, restaurant: restaurantSnap.data(), branch };
    if (found.size !== 1) fail("failed-precondition", "Please ask staff to open the table.");
    const candidate = found.docs[0].data();
    if (!isOpenVisitForTable(candidate, tableId, restaurantId, branchId)) {
      fail("failed-precondition", "The table's open session does not match this table.");
    }
    sessionRef = found.docs[0].ref;
    session = candidate;
  }

  return { table, session, sessionRef, restaurant: restaurantSnap.data(), branch };
}

function movedFrom(session, tableId) {
  return session.movedFromTableId === tableId
    || (Array.isArray(session.previousTableIds) && session.previousTableIds.includes(tableId));
}

function seatedParticipant(participant, sessionId, session, authUid) {
  return Boolean(participant
    && participant.authUid === authUid
    && participant.tableSessionId === sessionId
    && participant.restaurantId === session.restaurantId
    && participant.branchId === session.branchId
    && participant.tableId === session.tableId);
}

/**
 * Find the OPEN visit that moved away from this table and already seats `authUid`.
 * Membership comes only from the stored participant, so a new phone finds nothing.
 */
async function findMovedVisit(tx, db, tableId, table, authUid) {
  const { restaurantId, branchId } = table;
  const open = await tx.get(db.collection("tableSessions").where("restaurantId", "==", restaurantId)
    .where("branchId", "==", branchId).where("status", "==", "OPEN"));
  const candidates = open.docs.filter((doc) => {
    const session = doc.data();
    const current = pointerId(session.tableId);
    return current && current !== tableId && isOpenVisitForTable(session, current, restaurantId, branchId)
      && movedFrom(session, tableId);
  }).sort((left, right) => (right.data().movedAt?.toMillis?.() ?? 0) - (left.data().movedAt?.toMillis?.() ?? 0));
  for (const doc of candidates) {
    const session = doc.data();
    const participant = (await tx.get(doc.ref.collection("participants").doc(authUid))).data();
    if (!seatedParticipant(participant, doc.id, session, authUid)) continue;
    const destination = (await tx.get(db.collection("tables").doc(session.tableId))).data();
    if (!destination || destination.active === false || destination.restaurantId !== restaurantId
      || destination.branchId !== branchId || destination.activeTableSessionId !== doc.id) continue;
    return { sessionRef: doc.ref, session, participant, table: destination };
  }
  return null;
}

/** Resume only an existing seat in an open visit. Never creates a session or participant. */
async function resumeVisit(db, authUid, publicToken, movedOnly) {
  const tableRef = await locateGuestTable(db, publicToken);
  return db.runTransaction(async (tx) => {
    const { table, session, sessionRef, restaurant, branch } = await readGuestTable(tx, db, tableRef, publicToken, true);
    let visit = null;
    if (sessionRef) {
      const participant = (await tx.get(sessionRef.collection("participants").doc(authUid))).data();
      if (participant) {
        // The visit moved back to this table after the preview.
        if ((!movedOnly || pointerId(session.movedFromTableId)) && seatedParticipant(participant, sessionRef.id, session, authUid)) {
          visit = { sessionRef, session, participant };
        }
      } else {
        visit = await findMovedVisit(tx, db, tableRef.id, table, authUid);
      }
    } else {
      visit = await findMovedVisit(tx, db, tableRef.id, table, authUid);
    }
    if (!visit) fail("failed-precondition", "This table session is not available to this guest.");
    return joinResult(visit.sessionRef.id, visit.session, visit.participant, false, false, {
      restaurantName: restaurant.name,
      branchName: branch.name,
      themeId: restaurant.themeId,
    });
  }, { readOnly: true });
}

/** Read the public-facing details of a table without creating a participant. */
export async function performGuestTablePreview(db, auth, data) {
  const authUid = assertAnonymousGuest(auth);
  const publicToken = normalizePublicToken(data?.publicToken);
  const tableRef = await locateGuestTable(db, publicToken);
  return db.runTransaction(async (tx) => {
    const located = await readGuestTable(tx, db, tableRef, publicToken, true);
    const { restaurant, branch } = located;
    let { table, sessionRef } = located;
    const members = sessionRef?.collection("participants");
    let [participant, joined] = members ? await Promise.all([tx.get(members.doc(authUid)), tx.get(members)]) : [null, null];
    const moved = participant?.exists ? null : await findMovedVisit(tx, db, tableRef.id, table, authUid);
    if (moved) {
      ({ table, sessionRef } = moved);
      joined = await tx.get(sessionRef.collection("participants"));
      participant = joined.docs.find((doc) => doc.id === authUid) ?? null;
    }
    return {
      ...(moved ? { movedVisit: true } : {}),
      tableLabel: (moved ? displayNameOrNull(moved.session.tableLabel) : null) ?? displayNameOrNull(table.label) ?? "",
      restaurantName: displayNameOrNull(restaurant.name) ?? "",
      logoUrl: publicRasterImage(restaurant.logoUrl) || null,
      branchName: displayNameOrNull(branch.name),
      themeId: publicRestaurantThemeId(restaurant.themeId),
      voiceEnabled: restaurant.voiceEnabled !== false,
      status: sessionRef ? "OPEN" : "CLOSED",
      joinedGuests: joined?.docs.flatMap((doc) => {
        const name = displayNameOrNull(doc.data().displayName);
        return name ? [name] : [];
      }) ?? [],
      ownDisplayName: displayNameOrNull(participant?.data()?.displayName),
    };
  }, { readOnly: true });
}

/**
 * Join the single OPEN visit for the table named by `publicToken`.
 * A guest never creates a session and never writes `tables.activeTableSessionId`.
 * Client restaurant, branch, table, session, and participant ids are not parameters.
 */
export async function joinOrCreateTableSessionForGuest(db, input) {
  const authUid = input?.authUid;
  if (typeof authUid !== "string" || authUid.length === 0 || authUid.length > 128 || authUid.includes("/")) {
    fail("unauthenticated", "Guest authentication is required.");
  }
  const publicToken = normalizePublicToken(input?.publicToken);
  const displayName = normalizeGuestName(input?.displayName);
  const language = input?.language;
  if (language != null && !["he", "en", "ar", "ru", "es", "fr"].includes(language)) {
    fail("invalid-argument", "Choose a supported guest language.");
  }
  const tableRef = await locateGuestTable(db, publicToken);
  return db.runTransaction(async (tx) => {
    const { table, session, sessionRef, restaurant, branch } = await readGuestTable(tx, db, tableRef, publicToken);
    const { restaurantId, branchId } = table;
    const participantRef = sessionRef.collection("participants").doc(authUid);
    const participantSnap = await tx.get(participantRef);
    let participant = participantSnap.exists ? participantSnap.data() : null;
    let participantCreated = false;
    if (!participantSnap.exists) {
      const limit = Number(session.guestLimit);
      if (Number.isInteger(limit) && limit >= 1) {
        const members = await tx.get(sessionRef.collection("participants"));
        if (members.size >= limit) {
          fail("resource-exhausted", "This table has reached its guest limit.");
        }
      }
      participantCreated = true;
      participant = {
        restaurantId,
        branchId,
        tableSessionId: sessionRef.id,
        tableId: tableRef.id,
        authUid,
        displayName,
        ...(language ? { language } : {}),
        joinedAfterStarters: session.startersFired === true,
        joinedAt: Timestamp.now(),
      };
      tx.set(participantRef, participant);
    } else {
      const updates = {};
      if (!participant.displayName) updates.displayName = displayName;
      if (language && !participant.language) updates.language = language;
      if (Object.keys(updates).length) {
        participant = { ...participant, ...updates };
        tx.update(participantRef, updates);
      }
    }

    return joinResult(sessionRef.id, session, participant, false, participantCreated, {
      restaurantName: restaurant.name,
      branchName: branch.name,
      themeId: restaurant.themeId,
    });
  }, { maxAttempts: JOIN_ATTEMPTS });
}

/** Callable entry. The uid comes from auth. */
export async function performGuestJoin(db, auth, data) {
  const authUid = assertAnonymousGuest(auth);
  const joined = data?.resumeVisit === true || data?.resumeMovedVisit === true
    ? await resumeVisit(db, authUid, normalizePublicToken(data?.publicToken), data.resumeMovedVisit === true)
    : await joinOrCreateTableSessionForGuest(db, {
      authUid,
      publicToken: data?.publicToken,
      displayName: data?.displayName,
      language: data?.language,
    });
  await touchGuestTableView(db, joined.session.id);
  return joined;
}

function openSessionBody(table, tableId, restaurantId, branchId, restaurant, now, guestLimit) {
  return {
    restaurantId,
    branchId,
    tableId,
    tableLabel: typeof table.label === "string" ? table.label : "",
    status: "OPEN",
    openedAt: now,
    closedAt: null,
    closureType: null,
    exceptionalReason: null,
    closedByUid: null,
    outstandingAtCloseMinor: null,
    guestLimit,
    seatedGuestCount: guestLimit,
    ...emptyLedger(currencyOf(restaurant)),
  };
}

/**
 * Authorized staff opens one visit for a table. The table document is the lock.
 * Payload restaurant, branch, owner, and role values are ignored.
 * Callers that already hold a transaction pass it in so the session write can
 * commit together with their own writes. All reads in this function happen
 * before its writes.
 */
export async function openTableSessionWithinTransaction(tx, db, staffUid, data) {
  if (typeof staffUid !== "string" || staffUid.length === 0 || staffUid.includes("/")) {
    fail("unauthenticated", "Staff authentication is required.");
  }
  const tableId = normalizeDocId(data?.tableId, "tableId");
  const tableRef = db.collection("tables").doc(tableId);
  const userRef = db.collection("users").doc(staffUid);
  const [userSnap, tableSnap, deviceSnap] = await Promise.all([
    tx.get(userRef), tx.get(tableRef), tx.get(db.collection("stationDevices").doc(staffUid)),
  ]);
    if (!tableSnap.exists) fail("not-found", "Table does not exist.");
    const table = tableSnap.data();
    const device = userSnap.exists ? null : activeDevice(deviceSnap, "HOSTESS");
    const profile = staffProfileFor(userSnap.data(), table.restaurantId) ?? (device ? { ...device, role: "STATION_DEVICE" } : null);
    if (!deviceMatches(device, "HOSTESS", table.restaurantId, table.branchId) && !staffMaySeat(profile, table)) fail("permission-denied", "Caller cannot open this table.");
    if (table.active === false) fail("failed-precondition", "This table is not accepting guests.");
    const restaurantId = typeof table.restaurantId === "string" ? table.restaurantId : "";
    const branchId = typeof table.branchId === "string" ? table.branchId : "";
    if (!restaurantId || !branchId || restaurantId.includes("/") || branchId.includes("/")) {
      fail("failed-precondition", "The table hierarchy is inconsistent.");
    }
    const [restaurantSnap, branchSnap] = await Promise.all([
      tx.get(db.collection("restaurants").doc(restaurantId)),
      tx.get(db.collection("branches").doc(branchId)),
    ]);
    if (!restaurantSnap.exists || restaurantSnap.data().active === false) fail("failed-precondition", "This restaurant is not active.");
    if (!branchSnap.exists) fail("failed-precondition", "The table hierarchy is inconsistent.");
    const branch = branchSnap.data();
    if (branch.restaurantId !== restaurantId) fail("failed-precondition", "The table hierarchy is inconsistent.");
    if (branch.active === false) fail("failed-precondition", "This branch is not active.");

    const found = await tx.get(openSessionsForTable(db, tableId));
    if (found.size > 1) failMultipleOpenSessions(tableId);
    const now = Timestamp.now();
    if (found.size === 1) {
      const sessionRef = found.docs[0].ref;
      const session = found.docs[0].data();
      if (!isOpenVisitForTable(session, tableId, restaurantId, branchId)) {
        fail("failed-precondition", "The table's open session does not match this table.");
      }
      if (table.activeTableSessionId !== sessionRef.id) {
        const repair = { activeTableSessionId: sessionRef.id, updatedAt: now };
        // An open visit together with NEEDS_CLEARING is inconsistent. Repair the
        // pointer only. The clearing marker and amount stay until clearTable.
        if (table.seatingStatus !== "NEEDS_CLEARING") repair.seatingStatus = "SEATED";
        tx.update(tableRef, repair);
      }
      return {
        sessionId: sessionRef.id,
        sessionCreated: false,
        guestLimit: Number.isInteger(Number(session.guestLimit)) ? Number(session.guestLimit) : null,
        session: {
          id: sessionRef.id,
          restaurantId: session.restaurantId,
          branchId: session.branchId,
          tableId: session.tableId,
          tableLabel: session.tableLabel ?? "",
          status: session.status,
        },
      };
    }

    if (table.seatingStatus === "NEEDS_CLEARING" || table.clearingSessionId || Number(table.clearingOutstandingMinor ?? 0) !== 0) {
      fail("failed-precondition", "Clear this table before seating the next party.");
    }
    const guestLimit = parseGuestLimit(data?.guestLimit);
    const sessionRef = db.collection("tableSessions").doc();
    const session = openSessionBody(table, tableId, restaurantId, branchId, restaurantSnap.data(), now, guestLimit);
    tx.set(sessionRef, session);
    tx.update(tableRef, {
      previousClearing: table.lastClearing?.undone ? null : table.lastClearing ?? null,
      lastClearing: null,
      activeTableSessionId: sessionRef.id,
      seatingStatus: "SEATED",
      updatedAt: now,
    });
    tx.set(db.collection("auditLogs").doc(), {
      restaurantId,
      branchId,
      tableId,
      tableLabel: session.tableLabel,
      action: "TABLE_SESSION_OPENED",
      actorId: staffUid,
      actorName: displayNameOrNull(profile.displayName) ?? device?.mode ?? null,
      actorRole: String(profile.role ?? ""),
      sessionId: sessionRef.id,
      guestLimit,
      at: now,
    });
    return {
      sessionId: sessionRef.id,
      sessionCreated: true,
      guestLimit,
      session: {
        id: sessionRef.id,
        restaurantId,
        branchId,
        tableId,
        tableLabel: session.tableLabel,
        status: "OPEN",
      },
    };
}

export async function performOpenTableSession(db, staffUid, data) {
  return db.runTransaction(
    (tx) => openTableSessionWithinTransaction(tx, db, staffUid, data),
    { maxAttempts: JOIN_ATTEMPTS },
  );
}

/**
 * Owner-only token administration. The table's stored restaurant decides authority.
 * Payload restaurant, branch, and session ids are ignored.
 */
export async function performIssueTableEntryToken(db, staffUid, data) {
  if (typeof staffUid !== "string" || staffUid.length === 0 || staffUid.includes("/")) {
    fail("unauthenticated", "Staff authentication is required.");
  }
  const tableId = normalizeDocId(data?.tableId, "tableId");
  const action = normalizeAction(data?.action);
  const tableRef = db.collection("tables").doc(tableId);
  const userRef = db.collection("users").doc(staffUid);

  return db.runTransaction(async (tx) => {
    const [userSnap, tableSnap] = await Promise.all([tx.get(userRef), tx.get(tableRef)]);
    if (!userSnap.exists || userSnap.data().active !== true) fail("permission-denied", "An active staff profile is required.");
    if (!tableSnap.exists) fail("not-found", "Table does not exist.");
    const table = tableSnap.data();
    if (!staffMayManageTable(userSnap.data(), table)) fail("permission-denied", "Caller cannot manage this table.");
    const branch = await tx.get(db.collection("branches").doc(normalizeDocId(table.branchId, "branchId")));
    if (branch.data()?.restaurantId !== table.restaurantId) fail("failed-precondition", "The table hierarchy is inconsistent.");

    const now = Timestamp.now();
    const profile = staffProfileFor(userSnap.data(), table.restaurantId);
    if (action === "issue") {
      const publicToken = generateTableEntryToken();
      tx.update(tableRef, { publicToken, publicTokenState: "ACTIVE", updatedAt: now });
      writeTableEntryAudit(tx, db, profile, table, tableId, staffUid, action, now);
      return {
        tableId,
        publicToken,
        entryPath: guestTableEntryPath(publicToken),
        publicTokenState: "ACTIVE",
      };
    }

    if (typeof table.publicToken !== "string" || !TOKEN_PATTERN.test(table.publicToken)) {
      fail("failed-precondition", "This table has no entry token.");
    }
    if (table.publicTokenState === "REVOKED") fail("failed-precondition", "A revoked link must be replaced.");
    if (action === "enable") {
      tx.update(tableRef, { publicTokenState: "ACTIVE", updatedAt: now });
      writeTableEntryAudit(tx, db, profile, table, tableId, staffUid, action, now);
      return { tableId, publicTokenState: "ACTIVE" };
    }
    const publicTokenState = action === "disable" ? "DISABLED" : "REVOKED";
    tx.update(tableRef, { publicTokenState, updatedAt: now });
    writeTableEntryAudit(tx, db, profile, table, tableId, staffUid, action, now);
    return { tableId, publicTokenState };
  });
}
