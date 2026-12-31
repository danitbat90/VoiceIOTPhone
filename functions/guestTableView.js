import { FieldValue } from "firebase-admin/firestore";
import { publicRasterImage } from "./publicRasterImage.js";
import { loadMenuCategories, menuItemIsAlcohol } from "./alcohol.js";
import { TableSessionError } from "./tableSession.js";
import { sharesFor } from "./payments/allocations.js";

function fail(code, message) {
  throw new TableSessionError(code, message);
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function assertAnonymous(auth) {
  if (!auth?.uid || auth.uid.includes("/")) fail("unauthenticated", "Guest authentication is required.");
  const provider = auth.token?.firebase?.sign_in_provider;
  if (provider && provider !== "anonymous") fail("permission-denied", "Guest ordering requires anonymous authentication.");
}

function courseOf(value) {
  const course = String(value ?? "").toLowerCase().trim();
  if (course === "starters") return "starter";
  if (course === "mains") return "main";
  return course;
}

function lineTotalMinor(line) {
  const quantity = Math.max(0, Number(line.quantity ?? 0) - Number(line.quantityCancelled ?? 0));
  const extras = asArray(line.modifiers).reduce((sum, modifier) => sum + Number(modifier.unitPriceMinor ?? 0), 0);
  return (Number(line.unitPriceMinor ?? 0) + extras) * quantity;
}

function httpsUrl(value) {
  return publicRasterImage(value) || null;
}

function sameVisit(row, session) {
  return row.restaurantId === session.restaurantId && row.branchId === session.branchId;
}

function belongsToParticipant(participant, order) {
  if (order.shared === true) return false;
  const beneficiary = String(order.beneficiaryParticipantId ?? "");
  if (beneficiary) return beneficiary === participant.id;
  return order.participantAuthUid === participant.id;
}

function personalOrderHistory(participant, orders) {
  return orders.filter((order) => belongsToParticipant(participant, order));
}

function rejectedCancellation(order) {
  return order.status === "CANCELLED" && asArray(order.lines).some((line) => String(line.rejectedReason ?? "").trim());
}

/** Shared orders count for the submitting diner, not every diner splitting the bill. */
function submittedOrders(participant, orders) {
  return orders.filter(order => {
    if (order.status === "DRAFT") return false;
    if (order.shared === true) return order.status !== "CANCELLED" && order.participantAuthUid === participant.id;
    return belongsToParticipant(participant, order) && (order.status !== "CANCELLED" || rejectedCancellation(order));
  });
}

function primaryTasks(order, tasks) {
  return tasks.filter((task) => task.orderId === order.id && task.primaryComponent === true && task.status !== "CANCELLED");
}

/** Guest-facing rollup. Dish rows keep the preparation-task status unchanged. */
export function participantStatus(participant, orders, tasks) {
  const own = submittedOrders(participant, orders);
  if (!own.length) return "CHOOSING";
  const dishes = own.flatMap((order) => primaryTasks(order, tasks));
  if (!dishes.length) return "CONFIRMED";
  if (dishes.some((task) => task.status === "PENDING" || task.status === "IN_PROGRESS")) return "SENT";
  if (dishes.some((task) => task.status === "READY")) return "READY";
  if (dishes.every((task) => task.status === "SERVED")) return "SERVED";
  return "CONFIRMED";
}

export function courseProgress(tasks, session) {
  const startersFired = session.startersFired === true;
  const starterTasks = tasks.filter((task) => courseOf(task.course) === "starter" && task.primaryComponent === true && task.status !== "CANCELLED");
  const mainTasks = tasks.filter((task) => courseOf(task.course) === "main" && task.primaryComponent === true && task.status !== "CANCELLED");
  const dessertTasks = tasks.filter((task) => courseOf(task.course) === "dessert" && task.primaryComponent === true && task.status !== "CANCELLED");
  const finished = (list) => list.length > 0 && list.every((task) => task.status === "SERVED" || task.status === "CANCELLED");
  let course = "starter";
  if (finished(starterTasks) && mainTasks.length && !finished(mainTasks)) course = "main";
  else if ((finished(mainTasks) || (!starterTasks.length && !mainTasks.length)) && dessertTasks.length && !finished(dessertTasks)) course = "dessert";
  else if (!starterTasks.length && mainTasks.length) course = "main";
  let phase = "waiting";
  if (course === "dessert") phase = "dessert";
  else if (course === "main" && mainTasks.some((task) => ["PENDING", "IN_PROGRESS", "READY", "SERVED"].includes(task.status))) phase = "mains";
  else if (starterTasks.some((task) => ["PENDING", "IN_PROGRESS", "READY", "SERVED"].includes(task.status))) phase = "starters";
  else phase = "waiting";
  return {
    course,
    phase,
    startersFired,
    mainsReady: false,
  };
}

/** Informational counts include every diner, regardless of when their visit began. */
export function orderingConfirmation(participants, orders) {
  const ordering = asArray(participants);
  const confirmed = ordering.filter((participant) => submittedOrders(participant, orders).length > 0);
  return { orderingGuests: ordering.length, confirmedGuests: confirmed.length };
}

function shareIsReservedOrPaid(share) {
  const status = String(share?.status ?? "OPEN").toUpperCase();
  return status === "RESERVED" || status === "PAID";
}

function allocationLocked(order, accounts) {
  const reservedOrPaidOnOrder = asArray(order.lines).some((line) => Number(line.quantityPaid ?? 0) > 0
    || Number(line.quantityReserved ?? 0) > 0
    || asArray(line.shares).some(shareIsReservedOrPaid)
    || asArray(line.modifiers).some((modifier) => Number(modifier.quantityPaid ?? 0) > 0
      || Number(modifier.quantityReserved ?? 0) > 0));
  if (reservedOrPaidOnOrder) return true;
  return accounts.some((account) => ["PAID", "CLOSED", "RESERVED"].includes(String(account.status ?? "").toUpperCase())
    && asArray(account.lines).some((line) => line.orderId === order.id));
}

function textName(value) {
  if (typeof value === "string") return value.trim();
  if (value && typeof value === "object") {
    const localized = ["he", "en", "ar", "ru"].map((key) => (typeof value[key] === "string" ? value[key].trim() : "")).find(Boolean);
    return localized || "";
  }
  return "";
}

function guestRejectedReason(task, line) {
  // Manager rejection text may mention a private disclosure, even on a legacy record.
  // Only known non-allergy approval context is safe to project to every diner.
  if (task?.allergyFlag === true || line?.allergyFlag === true || task?.hasAllergyDisclosure === true
    || !(task?.alcoholApproval === true || task?.quantityApproval === true)) return null;
  const reason = String(task?.rejectedReason ?? line?.rejectedReason ?? "").trim();
  return reason ? reason.slice(0, 200) : null;
}

function unsentRows(participant, draft, orderDrafts, names) {
  const rows = [];
  const seen = new Set();
  const push = (lineId, menuItemId, name, quantity, allergyFlag = false) => {
    const id = String(lineId || menuItemId || "");
    const item = names.get(menuItemId);
    const label = textName(name) || textName(item?.name);
    if (!label || seen.has(id)) return;
    seen.add(id);
    rows.push({
      lineId: id,
      menuItemId: String(menuItemId ?? ""),
      name: label,
      quantity: Number(quantity ?? 0),
      status: "UNSENT",
      stationName: null,
      imageUrl: item?.imageUrl ?? null,
      description: textName(item?.description),
      unitPriceMinor: Number(item?.priceMinor ?? 0),
      alcohol: item?.alcohol === true,
      allergens: asArray(item?.allergens),
      guestAllergens: [], // Actual guest declarations are private to the diner and authorized staff.
      approvalPending: false,
      approvalRejected: false,
      rejectedReason: null,
      orderedByName: null,
      allergyFlag: allergyFlag === true,
    });
  };
  for (const line of asArray(draft?.lines)) {
    if (line.shared === true) continue;
    push(line.lineId, line.menuItemId, line.name, line.quantity, line.allergyFlag === true);
  }
  for (const order of asArray(orderDrafts)) {
    if (String(order.status ?? "DRAFT") !== "DRAFT") continue;
    for (const line of asArray(order.items)) {
      const owner = String(line.participantAuthUid ?? "");
      if (owner !== participant.id) continue;
      push(line.lineId, line.menuItemId, line.name, line.quantity);
    }
  }
  return rows.filter((line) => line.quantity > 0);
}

function waitingForTiming(task) {
  return task?.status === "HELD" && !task.approvalPending
    && ["WITH_STARTERS", "WITH_MAINS"].includes(task.releaseAt ?? task.serviceTiming);
}

function dishRows(order, tasks, participants, names) {
  const beneficiary = String(order.beneficiaryParticipantId ?? "");
  const orderedByName = beneficiary && beneficiary !== order.participantAuthUid
    ? (participants.find((participant) => participant.id === order.participantAuthUid)?.displayName
      || String(order.participantDisplayName ?? "").trim()
      || null)
    : null;
  return asArray(order.lines).map((line) => {
    const task = tasks.find((entry) => entry.orderId === order.id && entry.primaryComponent === true && entry.orderComponentId === line.lineId)
      ?? tasks.find((entry) => entry.orderId === order.id && entry.primaryComponent === true && entry.nameSnapshot === line.nameSnapshot);
    const item = names.get(String(line.menuItemId ?? ""));
    return {
      lineId: String(line.lineId ?? ""),
      menuItemId: String(line.menuItemId ?? ""),
      name: String(line.nameSnapshot ?? ""),
      quantity: Number(line.quantity ?? 0),
      status: String(task?.status ?? "SUBMITTED"),
      stationName: String(task?.preparationStationNameSnapshot ?? "").trim() || null,
      imageUrl: httpsUrl(line.imageUrl) ?? item?.imageUrl ?? null,
      description: textName(item?.description),
      unitPriceMinor: Number(line.unitPriceMinor ?? item?.priceMinor ?? 0) + asArray(line.modifiers).reduce((sum, modifier) => sum + Number(modifier.unitPriceMinor ?? 0), 0),
      alcohol: line.alcohol === true || task?.alcoholApproval === true || item?.alcohol === true,
      allergens: asArray(item?.allergens),
      guestAllergens: [],
      allergyFlag: line.allergyFlag === true,
      waitingForTiming: waitingForTiming(task) || (task?.status === "HELD" && !task.approvalPending
        && !task.releaseAt && !task.serviceTiming && ["WITH_STARTERS", "WITH_MAINS"].includes(line.drinkTiming)),
      approvalPending: task?.approvalPending === true,
      approvalRejected: task?.approvalRejected === true,
      rejectedReason: task?.approvalRejected === true ? guestRejectedReason(task, line) : null,
      orderedByName,
    };
  });
}

export function buildGuestTableView({ sessionId, session, participants, drafts, orders, tasks, accounts, menuItems, orderDrafts = [] }) {
  const names = new Map(asArray(menuItems).map((item) => [item.id, item]));
  const people = asArray(participants).map((participant) => ({
    id: participant.id,
    displayName: String(participant.displayName ?? "").trim(),
    joinedAfterStarters: participant.joinedAfterStarters === true,
    courseConfirmed: participant.courseConfirmed === true,
  }));
  const visitOrders = asArray(orders).filter((order) => sameVisit(order, session));
  const visitTasks = asArray(tasks).filter((task) => sameVisit(task, session));
  const visitAccounts = asArray(accounts).filter((account) => sameVisit(account, session));
  const progress = courseProgress(visitTasks, session);
  const confirmation = orderingConfirmation(people, visitOrders);
  const participantRows = people.map((participant) => {
    const own = personalOrderHistory(participant, visitOrders);
    const draft = asArray(drafts).find((cart) => cart.authUid === participant.id);
    const waiting = unsentRows(participant, draft, orderDrafts.filter((order) => sameVisit(order, session)), names);
    const dishes = own.flatMap((order) => dishRows(order, visitTasks, people, names));
    return {
      id: participant.id,
      displayName: participant.displayName,
      status: participantStatus(participant, visitOrders, visitTasks),
      dishes: [...waiting, ...dishes],
    };
  });
  const sharedItems = visitOrders.filter((order) => order.shared === true
    && (order.status !== "CANCELLED" || rejectedCancellation(order))).map((order) => {
    const lines = asArray(order.lines);
    const mode = order.allocationMode === "SUBSET" ? "SUBSET" : "ALL";
    const members = people.map((participant) => participant.id);
    const shares = order.status === "CANCELLED"
      ? []
      : lines.flatMap((line) => sharesFor(order, line, members).map((share) => ({ ...share, lineId: line.lineId ?? "" })));
    const participantIds = [...new Set(shares.map((share) => share.participantId))];
    const primary = visitTasks.filter(entry => entry.orderId === order.id && entry.primaryComponent === true);
    const task = primary[0];
    const imageUrl = lines.map((line) => httpsUrl(line.imageUrl)).find(Boolean) ?? null;
    return {
      orderId: order.id,
      menuItemId: lines.length === 1 ? String(lines[0].menuItemId ?? "") : "",
      name: lines.map((line) => String(line.nameSnapshot ?? "")).filter(Boolean).join(", "),
      imageUrl,
      totalMinor: lines.reduce((sum, line) => sum + lineTotalMinor(line), 0),
      quantity: lines.reduce((sum, line) => sum + Number(line.quantity ?? 0), 0),
      allocationMode: mode,
      allocationVersion: Number(order.allocationVersion ?? 0),
      participantIds,
      participantCount: participantIds.length,
      shares,
      locked: order.status === "CANCELLED" || allocationLocked(order, visitAccounts),
      paidQuantity: lines.reduce((sum, line) => sum + Number(line.quantityPaid ?? 0), 0),
      status: String(task?.status ?? order.status ?? ""),
      allergyFlag: lines.some((line) => line.allergyFlag === true),
      guestAllergens: [],
      notes: "", // Free text can contain a private allergy; never publish it to other diners.
      approvalPending: primary.some(entry => entry.approvalPending === true && entry.status === "HELD"),
      waitingForTiming: primary.some(waitingForTiming),
      approvalRejected: primary.some(entry => entry.approvalRejected === true) || order.status === "CANCELLED",
      rejectedReason: null, // Shared cards are visible to every diner; private reasons stay on Chat/Bill.
    };
  });
  return {
    sessionId,
    tableLabel: String(session.tableLabel ?? ""),
    currency: /^[A-Z]{3}$/.test(String(session.currency ?? "")) ? session.currency : "ILS",
    course: { ...progress, ...confirmation },
    participants: participantRows,
    sharedItems,
  };
}

async function loadGuestTableRecords(db, sessionId) {
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const [sessionSnap, participantsSnap, draftsSnap, ordersSnap, tasksSnap, accountsSnap, orderDraftsSnap] = await Promise.all([
    sessionRef.get(),
    sessionRef.collection("participants").get(),
    db.collection("draftCarts").where("tableSessionId", "==", sessionId).get(),
    db.collection("orders").where("tableSessionId", "==", sessionId).get(),
    db.collection("preparationTasks").where("tableSessionId", "==", sessionId).get(),
    db.collection("itemPaymentAccounts").where("tableSessionId", "==", sessionId).get(),
    db.collection("orderDrafts").where("tableSessionId", "==", sessionId).get(),
  ]);
  if (!sessionSnap.exists) return null;
  const session = sessionSnap.data();
  const participants = participantsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const drafts = draftsSnap.docs.map((doc) => doc.data()).filter((draft) => sameVisit(draft, session));
  const orders = ordersSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const tasks = tasksSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const accounts = accountsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const orderDrafts = orderDraftsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const menuIds = [...new Set([
    ...drafts.flatMap((draft) => asArray(draft.lines).map((line) => String(line.menuItemId ?? ""))),
    ...orders.flatMap((order) => asArray(order.lines).map((line) => String(line.menuItemId ?? ""))),
  ].filter(Boolean))];
  const menuSnaps = await Promise.all(menuIds.map((id) => db.collection("menuItems").doc(id).get()));
  const menuDocs = menuSnaps.filter((snap) => snap.exists && snap.data().restaurantId === session.restaurantId);
  const categories = await loadMenuCategories((id) => db.collection("menuCategories").doc(id).get(), menuDocs.map((snap) => snap.data()));
  const menuItems = menuDocs.map((snap) => ({
    id: snap.id,
    name: String(snap.data().name ?? ""),
    imageUrl: httpsUrl(snap.data().imageUrl),
    description: textName(snap.data().description),
    priceMinor: Math.round(Math.max(0, Number(snap.data().price ?? 0)) * 100) || 0,
    alcohol: menuItemIsAlcohol(snap.data(), categories),
    allergens: asArray(snap.data().allergens).map((value) => textName(value)).filter(Boolean),
  }));
  return buildGuestTableView({ sessionId, session, participants, drafts, orders, tasks, accounts, menuItems, orderDrafts });
}

export async function publishGuestTableView(db, sessionId) {
  const view = await loadGuestTableRecords(db, sessionId);
  if (!view) return null;
  await db.collection("tableSessions").doc(sessionId).collection("guestView").doc("current").set({
    ...view,
    privacyVersion: 2,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return view;
}

export async function getGuestTableView(db, auth, data) {
  assertAnonymous(auth);
  const sessionId = String(data?.sessionId ?? "").trim();
  if (!sessionId || sessionId.includes("/")) fail("invalid-argument", "sessionId is required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const [sessionSnap, participantSnap] = await Promise.all([
    sessionRef.get(),
    sessionRef.collection("participants").doc(auth.uid).get(),
  ]);
  if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN") fail("failed-precondition", "This table session is not open.");
  if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
  const view = await publishGuestTableView(db, sessionId);
  if (!view) fail("failed-precondition", "This table session is not open.");
  return view;
}

export async function setSharedDishAllocation(db, auth, data) {
  assertAnonymous(auth);
  const sessionId = String(data?.sessionId ?? "").trim();
  const orderId = String(data?.orderId ?? "").trim();
  const mode = String(data?.mode ?? "").trim();
  const expectedVersion = data?.expectedVersion;
  if (expectedVersion !== undefined && (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0)) {
    fail("invalid-argument", "Invalid allocation version.");
  }
  const requestedIds = [...new Set(asArray(data?.participantIds).map((id) => String(id ?? "").trim()).filter(Boolean))];
  if (!sessionId || sessionId.includes("/") || !orderId || orderId.includes("/")) fail("invalid-argument", "sessionId and orderId are required.");
  if (mode !== "ALL" && mode !== "SUBSET") fail("invalid-argument", "Allocation mode must be ALL or SUBSET.");
  if (mode === "SUBSET" && requestedIds.length < 1) fail("invalid-argument", "Choose at least one guest.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const orderRef = db.collection("orders").doc(orderId);
  await db.runTransaction(async (tx) => {
    const [sessionSnap, participantSnap, membersSnap, orderSnap, accountsSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(sessionRef.collection("participants").doc(auth.uid)),
      tx.get(sessionRef.collection("participants")),
      tx.get(orderRef),
      tx.get(db.collection("itemPaymentAccounts").where("tableSessionId", "==", sessionId)),
    ]);
    if (!sessionSnap.exists || sessionSnap.data().status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (!participantSnap.exists) fail("permission-denied", "This guest is not at this table.");
    if (!orderSnap.exists) fail("not-found", "The shared dish was not found.");
    const session = sessionSnap.data();
    const order = { id: orderSnap.id, ...orderSnap.data() };
    if (order.shared !== true || order.tableSessionId !== sessionId || !sameVisit(order, session)) {
      fail("permission-denied", "This dish is not a shared item on this table.");
    }
    const accounts = accountsSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter((account) => sameVisit(account, session));
    if (allocationLocked(order, accounts)) {
      fail("failed-precondition", "Shared allocation is locked because a share has been paid.");
    }
    if (expectedVersion !== undefined && expectedVersion !== Number(order.allocationVersion ?? 0)) {
      fail("failed-precondition", "The split changed. Refresh the table and review the new allocation.");
    }
    const memberIds = new Set(membersSnap.docs.map((doc) => doc.id));
    if (mode === "SUBSET" && requestedIds.some((id) => !memberIds.has(id))) {
      fail("invalid-argument", "Allocation includes a guest who is not at this table.");
    }
    const closedIds = membersSnap.docs.filter((doc) => doc.data().unpaidClosed === true).map((doc) => doc.id).sort();
    if (closedIds.includes(auth.uid) || (mode === "SUBSET" && requestedIds.some((id) => closedIds.includes(id)))) {
      fail("failed-precondition", "A shared dish cannot include a closed seat.");
    }
    tx.update(orderRef, {
      allocationMode: mode,
      allocationParticipantIds: mode === "ALL" ? [] : requestedIds,
      ...(closedIds.length ? { excludedParticipantIds: mode === "ALL" ? closedIds : [] } : {}),
      allocationVersion: Number(order.allocationVersion ?? 0) + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  await publishGuestTableView(db, sessionId).catch(() => undefined);
  return { orderId, mode, participantIds: mode === "ALL" ? [] : requestedIds };
}
