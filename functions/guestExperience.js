import { operatingAvailable } from "./orderingAvailability.js";
import { retainedGuestChatRows as storedThread } from "./guestChatRetention.js";
import { publicRasterImage } from "./publicRasterImage.js";
import { randomBytes } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { touchGuestTableView } from "./guestTablePublish.js";
import { callerCanOperate, canonicalOrderSubtotal, canonicalizeOrderLine } from "./agent/canonicalOrder.js";
import { mapAiConfig } from "./agent/context.js";
import { buildLiveVoiceRequiredModifierResult, isLiveVoiceCartSubmitAuthorized } from "./agent/liveVoiceOrder.js";
import { createAgentToolRuntime, loadCatalog } from "./agent/tools.js";
import { canonicalNamedTargetMatches } from "./agent/conversationReference.js";
import { assistantAskedForModifierChoice, assistantAskedToConfirmOrder } from "./agent/modifierFollowUp.js";
import { guestAddCommand } from "./agent/orderUtterance.js";
import { resolveRestaurantInfo } from "./agent/restaurantInfo.js";
import { resolveRestaurantTranscriptPrivacy, MS_PER_RETENTION_DAY } from "./agent/transcriptPrivacy.js";
import { guestEvent, guestMutationDb, RepeatedGuestEvent } from "./guestEvent.js";
import { liveVoiceContext, signGuestVoiceTurn, SPEECH_TURN_TTL_MS, verifiedContextMessages, verifyGuestVoiceTurn } from "./guestVoiceTurn.js";
import { synthesizeGeminiSpeech } from "./providers/geminiTts.js";
import { createGeminiRealtimeClientSecret } from "./providers/realtime/gemini.js";
import {
  guestMenuAssistantDownReply,
  guestMenuCannotAddReply,
  guestMenuOrderingDeferredReply,
  guestMenuSessionClosedReply,
  guestMenuUnverifiedReply,
} from "./agent/guestMenuMode.js";
import { aiIdentityAnswer, localizedFailClosedResult } from "./agent/safety.js";
import { guestLanguageCode, languageFromGuestText, sanitizeLocalizedNames } from "./agent/menuNames.js";
import { liveOrderStatusResult } from "./agent/orderStatusPolicy.js";
import { AgentProviderNotConfiguredError, runConfiguredAgentProvider } from "./providers/registry.js";
import {
  addGuestChatCartItem,
  addGuestLiveCartItem,
  readGuestCartLines,
  readGuestLiveCart,
  removeGuestChatCartItem,
  removeGuestLiveCartItem,
  setGuestCartPendingConfirmation,
  setGuestLiveDrinkTiming,
  submitGuestLiveCart,
  updateGuestChatCartQuantity,
  updateGuestLiveCartQuantity,
} from "./guestLiveCart.js";
import { assertStaffOrderRole, submitGuestOrder } from "./phoneOrdering.js";
import { activeFoodCourses, foodCourse, guestCourseTasks } from "./drinkTiming.js";
import { menuItemIsAlcohol } from "./alcohol.js";
import { publicRestaurantThemeId } from "./restaurantTheme.js";
import { assertBranchStock } from "./branchStock.js";
import { assertAnonymousGuest, TableSessionError } from "./tableSession.js";

const GUEST_LANGUAGES = new Set(["he", "en", "ru", "ar", "es", "fr"]);
const CART_MUTATING_ACTIONS = new Set(["ADD_ITEM", "REMOVE_ITEM", "UPDATE_QUANTITY", "CONFIRM_ORDER"]);
const UNKNOWN_OR_UNAVAILABLE_DISH = /missing or belongs to another restaurant|is unavailable|menuItemId is required/i;

function guestChatCannotAdd(error) {
  if (!(error instanceof TableSessionError)) return false;
  if (["permission-denied", "unauthenticated"].includes(error.code)) return false;
  return UNKNOWN_OR_UNAVAILABLE_DISH.test(String(error.message ?? ""));
}

function fail(code, message) {
  throw new TableSessionError(code, message);
}

function normalizeSessionId(value) {
  if (typeof value !== "string") fail("invalid-argument", "sessionId is required.");
  const id = value.trim();
  if (!id || id.length > 200 || id.includes("/") || id === "." || id === "..") {
    fail("invalid-argument", "sessionId is required.");
  }
  return id;
}

function normalizeQuestion(value) {
  if (typeof value !== "string") fail("invalid-argument", "A question is required.");
  const text = value.replace(/\s+/g, " ").trim();
  if (!text || text.length > 1000) fail("invalid-argument", "A question is required.");
  return text;
}

function languageCode(value) {
  return String(value ?? "").trim().toLowerCase().slice(0, 2);
}

function guestLanguage(requested, restaurant) {
  const preferred = languageCode(requested);
  if (GUEST_LANGUAGES.has(preferred)) return preferred;
  const fallback = languageCode(restaurant?.defaultLanguage);
  return GUEST_LANGUAGES.has(fallback) ? fallback : "he";
}

/** Typed language wins over the join-screen language. "Hi" then "what meat" stays English. */
function resolveGuestTurnLanguage(question, requested, restaurant) {
  const fromText = languageFromGuestText(question, requested);
  if (fromText && GUEST_LANGUAGES.has(fromText)) return fromText;
  return guestLanguage(requested, restaurant);
}

function displayText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function publicImageUrl(value) {
  return publicRasterImage(value);
}

function publicPrice(value) {
  const price = Number(value);
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function publicTags(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const tags = [];
  for (const entry of value) {
    const tag = displayText(entry).toLowerCase();
    if (!tag || tag.length > 40 || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= 24) break;
  }
  return tags;
}

function publicVerification(value) {
  const status = String(value ?? "");
  return status === "PARTIAL" || status === "VERIFIED" ? status : "UNKNOWN";
}

async function readRows(db, collectionName, restaurantId) {
  try {
    const snap = await db.collection(collectionName).where("restaurantId", "==", restaurantId).get();
    return snap.docs.map((row) => ({ id: row.id, ...row.data() }));
  } catch (error) {
    if (error instanceof TableSessionError) throw error;
    throw new TableSessionError("failed-precondition", "The menu could not be loaded.");
  }
}

/**
 * The authenticated participant and the OPEN session decide restaurant, branch, and table.
 * Payload restaurant, branch, table, and token fields are ignored.
 */
export const GUEST_SERVICE_KINDS = ["CUTLERY", "NAPKINS", "WATER", "STAFF", "TAKEAWAY", "HIGH_CHAIR", "BILL", "MISSING_ITEM", "RETURN_DISH", "COLD", "WRONG", "OTHER"];
const NOTE_SERVICE_KINDS = ["MISSING_ITEM", "RETURN_DISH", "COLD", "WRONG", "OTHER"];

function serviceNote(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 240);
}

export async function mirrorGuestServiceRequests(db, sessionId, authUid) {
  const session = db.collection("tableSessions").doc(sessionId);
  const participant = session.collection("participants").doc(authUid);
  await db.runTransaction(async (tx) => {
    const person = await tx.get(participant);
    if (!person.exists || person.data().authUid !== authUid) return;
    const snaps = await tx.get(session.collection("serviceRequests").where("authUid", "==", authUid));
    const serviceRequests = snaps.docs.flatMap((snap) => {
      const data = snap.data();
      if (!["PENDING", "COMPLETED"].includes(data.status)) return [];
      return [{
        requestId: snap.id, kind: data.kind, status: data.status,
        requestedAtMs: Number(data.requestedAtMs ?? 0), note: String(data.note ?? ""), complaint: data.complaint === true,
      }];
    }).sort((a, b) => b.requestedAtMs - a.requestedAtMs);
    tx.update(participant, { serviceRequests });
  });
}

import { resolveServiceRoute } from "./serviceRouting.js";

export async function sendGuestServiceRequest(db, auth, data) {
  const kind = data?.kind;
  const note = serviceNote(data?.note);
  if (!GUEST_SERVICE_KINDS.includes(kind)) fail("invalid-argument", "Unknown service request.");
  if (NOTE_SERVICE_KINDS.includes(kind) && !note) fail("invalid-argument", "A note is required.");
  const scope = await resolveGuestTableScope(db, auth, data);
  const toggled = ["WATER", "NAPKINS", "CUTLERY", "HIGH_CHAIR", "TAKEAWAY", "STAFF"];
  if (toggled.includes(kind) && scope.restaurant.serviceButtons?.[kind] === false) {
    fail("failed-precondition", "This request is turned off.");
  }
  const session = db.collection("tableSessions").doc(scope.sessionId);
  const event = guestEvent(db, scope, "service", data.idempotencyKey ?? data.clientMutationId, [kind, note]);
  const requests = session.collection("serviceRequests");
  const request = requests.doc();
  const requestId = await db.runTransaction(async (tx) => {
    const [current, prior] = await Promise.all([tx.get(session), event?.read(tx)]);
    if (current.data()?.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    if (prior) return prior.requestId;
    const route = await resolveServiceRoute(tx, db, scope, kind);
    if (!event) {
      // Old clients have no event key. Serialize concurrent taps for the same kind.
      const pointer = session.collection("guestServiceHeads").doc(`${scope.authUid}_${kind}`);
      const head = await tx.get(pointer);
      const last = await tx.get(requests.doc(head.data()?.requestId ?? `${scope.authUid}_${kind}`));
      if (last.data()?.status === "PENDING" && last.data().authUid === scope.authUid && last.data().note === note) return last.id;
      tx.set(pointer, { restaurantId: scope.restaurant.id, branchId: scope.branch.id, tableSessionId: scope.sessionId,
        authUid: scope.authUid, kind, requestId: request.id });
    }
    tx.set(request, {
      ...route,
      restaurantId: scope.restaurant.id,
      branchId: scope.branch.id,
      tableId: scope.table.id,
      tableSessionId: scope.sessionId,
      authUid: scope.authUid,
      kind,
      note,
      status: "PENDING",
      requestedAtMs: Date.now(),
      createdAt: FieldValue.serverTimestamp(),
    });
    event?.save(tx, { requestId: request.id });
    return request.id;
  });
  await mirrorGuestServiceRequests(db, scope.sessionId, scope.authUid);
  return { ok: true, requestId };
}

export async function cancelGuestServiceRequest(db, auth, data) {
  const kind = data?.kind;
  if (!GUEST_SERVICE_KINDS.includes(kind)) fail("invalid-argument", "Unknown service request.");
  const scope = await resolveGuestTableScope(db, auth, data);
  const session = db.collection("tableSessions").doc(scope.sessionId);
  const requests = session.collection("serviceRequests");
  const requestId = data.requestId == null ? null : normalizeSessionId(data.requestId);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(session)).data()?.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    const rows = requestId ? [await tx.get(requests.doc(requestId))]
      : (await tx.get(requests.where("authUid", "==", scope.authUid))).docs;
    const pending = rows.filter((row) => row.exists && row.data().authUid === scope.authUid
      && row.data().kind === kind && row.data().status === "PENDING");
    if (pending.length > 1) fail("failed-precondition", "Choose the specific request to cancel.");
    if (pending[0]?.data().complaint === true) fail("failed-precondition", "Please ask staff to resolve this complaint.");
    if (pending.length) tx.update(pending[0].ref, { status: "CANCELLED", cancelledAt: FieldValue.serverTimestamp() });
  });
  await mirrorGuestServiceRequests(db, scope.sessionId, scope.authUid);
  return { ok: true };
}

export async function resolveGuestTableScope(db, auth, data) {
  const authUid = assertAnonymousGuest(auth);
  const sessionId = normalizeSessionId(data?.sessionId);
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const [sessionSnap, participantSnap] = await Promise.all([
    sessionRef.get(),
    sessionRef.collection("participants").doc(authUid).get(),
  ]);
  if (!sessionSnap.exists || !participantSnap.exists) fail("permission-denied", "This table session is not available to this guest.");
  const session = sessionSnap.data();
  const participant = participantSnap.data();
  if (session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
  if (participant.authUid !== authUid) fail("permission-denied", "This table session is not available to this guest.");
  if (participant.tableSessionId && participant.tableSessionId !== sessionId) {
    fail("permission-denied", "This table session is not available to this guest.");
  }
  const restaurantId = typeof session.restaurantId === "string" ? session.restaurantId : "";
  const branchId = typeof session.branchId === "string" ? session.branchId : "";
  const tableId = typeof session.tableId === "string" ? session.tableId : "";
  if (!restaurantId || !branchId || !tableId) fail("failed-precondition", "The table hierarchy is inconsistent.");
  if ((participant.restaurantId && participant.restaurantId !== restaurantId)
    || (participant.branchId && participant.branchId !== branchId)
    || (participant.tableId && participant.tableId !== tableId)) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }

  const [restaurantSnap, branchSnap, tableSnap] = await Promise.all([
    db.collection("restaurants").doc(restaurantId).get(),
    db.collection("branches").doc(branchId).get(),
    db.collection("tables").doc(tableId).get(),
  ]);
  if (!restaurantSnap.exists || restaurantSnap.data().active === false) fail("failed-precondition", "This restaurant is not active.");
  if (!branchSnap.exists) fail("failed-precondition", "The table hierarchy is inconsistent.");
  const branch = branchSnap.data();
  const table = tableSnap.exists ? tableSnap.data() : null;
  if (branch.restaurantId !== restaurantId || !table || table.restaurantId !== restaurantId || table.branchId !== branchId) {
    fail("failed-precondition", "The table hierarchy is inconsistent.");
  }
  if (branch.active === false) fail("failed-precondition", "This branch is not active.");
  if (branch.orderingEnabled === false) fail("failed-precondition", "This branch is not eligible for guest entry.");
  if (table.active === false) fail("failed-precondition", "This table is not accepting guests.");

  const restaurant = restaurantSnap.data();
  return {
    authUid,
    sessionId,
    session,
    language: guestLanguage(data?.language ?? participant.language, restaurant),
    preferredLanguage: GUEST_LANGUAGES.has(languageCode(data?.language)) ? languageCode(data.language) : null,
    restaurant: { ...restaurant, id: restaurantSnap.id },
    branch: { ...branch, id: branchSnap.id },
    table: { ...table, id: tableSnap.id },
  };
}

export async function saveGuestLanguage(db, auth, data) {
  if (!GUEST_LANGUAGES.has(data?.language)) fail("invalid-argument", "Choose a supported guest language.");
  const { sessionId, authUid } = await resolveGuestTableScope(db, auth, data);
  const session = db.collection("tableSessions").doc(sessionId);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(session)).data()?.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
    tx.update(session.collection("participants").doc(authUid), { language: data.language });
  });
  return { language: data.language };
}

function menuAppliesToBranch(menu, branchId) {
  if (!menu || menu.active === false) return false;
  const branchIds = Array.isArray(menu.branchIds) ? menu.branchIds.map(String) : [];
  return branchIds.length === 0 || branchIds.includes(branchId);
}

const MENU_STOCK_STATUSES = new Set(["AVAILABLE", "LIMITED", "OUT_OF_STOCK", "HIDDEN"]);

function publicStockLeft(value) {
  const count = Number(value);
  if (!Number.isFinite(count) || count < 1) return null;
  return Math.min(9999, Math.floor(count));
}

function recordedStockStatus(row) {
  if (MENU_STOCK_STATUSES.has(String(row?.stockStatus ?? ""))) return String(row.stockStatus);
  if ((row?.stockStatus == null || row.stockStatus === "") && MENU_STOCK_STATUSES.has(String(row?.availability ?? ""))) {
    return String(row.availability);
  }
  return null;
}

function readGuestStock(row) {
  const status = recordedStockStatus(row);
  if (status === "HIDDEN") return { stockStatus: "HIDDEN", stockLeft: null, available: false, hidden: true };
  if (status === "OUT_OF_STOCK" || row?.available === false) {
    return { stockStatus: "OUT_OF_STOCK", stockLeft: null, available: false, hidden: false };
  }
  if (status === "LIMITED") {
    const stockLeft = publicStockLeft(row?.stockLeft);
    if (stockLeft == null) return { stockStatus: "OUT_OF_STOCK", stockLeft: null, available: false, hidden: false };
    return { stockStatus: "LIMITED", stockLeft, available: true, hidden: false };
  }
  return { stockStatus: "AVAILABLE", stockLeft: null, available: true, hidden: false };
}

function resolveGuestStock(item, setting) {
  const itemStock = readGuestStock(item);
  if (!setting) return itemStock;
  const branchStock = readGuestStock(setting);
  if (itemStock.hidden || branchStock.hidden) {
    return { stockStatus: "HIDDEN", stockLeft: null, available: false, hidden: true };
  }
  if (!itemStock.available || !branchStock.available) {
    return { stockStatus: "OUT_OF_STOCK", stockLeft: null, available: false, hidden: false };
  }
  if (itemStock.stockStatus === "LIMITED" && branchStock.stockStatus === "LIMITED") {
    return { ...branchStock, stockLeft: Math.min(itemStock.stockLeft, branchStock.stockLeft) };
  }
  if (itemStock.stockStatus === "LIMITED") return itemStock;
  if (recordedStockStatus(setting)) return branchStock;
  return itemStock;
}

/**
 * Branch menu projection. Availability matches the agent catalog:
 * active menu assigned to the branch (or every branch when branchIds is empty),
 * active category, item availability, and branch setting availability.
 * HIDDEN dishes are omitted. OUT_OF_STOCK stays visible and unavailable.
 * LIMITED exposes stockLeft from stored remaining quantity.
 */
function publicModifierGroups(groups) {
  return groups.filter((group) => group && group.active !== false).map((group) => {
    const options = Array.isArray(group.options) ? group.options : [];
    const required = group.required === true || Number(group.minSelections ?? 0) > 0;
    const minSelections = Math.max(0, Number(group.minSelections ?? (required ? 1 : 0)) || 0);
    const maxSelections = Math.max(minSelections, Number(group.maxSelections ?? options.length) || 0);
    return {
      id: String(group.id),
      name: displayText(group.name),
      localizedNames: sanitizeLocalizedNames(group.localizedNames),
      required,
      minSelections,
      maxSelections,
      options: options.filter((option) => option && option.available !== false).map((option) => ({
        id: String(option.id ?? ""),
        name: displayText(option.name),
        localizedNames: sanitizeLocalizedNames(option.localizedNames),
        priceDelta: Number.isFinite(Number(option.priceDelta)) ? Number(option.priceDelta) : 0,
        available: true,
      })).filter((option) => option.id && option.name),
    };
  }).filter((group) => group.required || group.options.length > 0);
}

export function projectGuestBranchMenu(scope, menus, categories, items, branchSettings, modifierGroups = []) {
  const branchId = scope.branch.id;
  const restaurantId = scope.restaurant.id;
  const menuById = new Map(menus.filter((menu) => menu.restaurantId === restaurantId && menuAppliesToBranch(menu, branchId)).map((menu) => [menu.id, menu]));
  const categoryById = new Map(categories.filter((category) => {
    const menu = menuById.get(category.menuId);
    return category.restaurantId === restaurantId && category.active !== false && menu && category.menuId === menu.id;
  }).map((category) => [category.id, category]));
  const settingByItem = new Map(branchSettings
    .filter((setting) => setting.restaurantId === restaurantId && setting.branchId === branchId)
    .map((setting) => [setting.menuItemId, setting]));

  const groupsByItem = new Map();
  for (const group of modifierGroups) {
    if (group.restaurantId !== restaurantId) continue;
    const itemId = String(group.menuItemId ?? "");
    if (!groupsByItem.has(itemId)) groupsByItem.set(itemId, []);
    groupsByItem.get(itemId).push(group);
  }

  const projected = [];
  for (const item of items) {
    if (item.restaurantId !== restaurantId || (item.branchId && item.branchId !== branchId)) continue;
    const menu = menuById.get(item.menuId);
    const category = categoryById.get(item.categoryId);
    if (!menu || !category || category.menuId !== item.menuId) continue;
    const setting = settingByItem.get(item.id);
    const stock = resolveGuestStock(item, setting);
    if (stock.hidden) continue;
    const drink = menuItemIsAlcohol(item, categoryById) || ["drink", "drinks", "beverage"].includes(String(item.courseType ?? "").toLowerCase().trim());
    const course = drink ? null : foodCourse(item.courseType);
    projected.push({
      id: String(item.id),
      categoryId: String(category.id),
      name: displayText(item.name),
      localizedNames: sanitizeLocalizedNames(item.localizedNames),
      description: displayText(item.description),
      localizedDescriptions: sanitizeLocalizedNames(item.localizedDescriptions, 2000),
      price: publicPrice(item.price),
      currency: /^[A-Z]{3}$/.test(String(item.currency ?? "")) ? String(item.currency) : (scope.restaurant.currency || "ILS"),
      imageUrl: publicImageUrl(item.imageUrl),
      available: stock.available,
      stockStatus: stock.stockStatus,
      ...(stock.stockStatus === "LIMITED" ? { stockLeft: stock.stockLeft } : {}),
      modifierGroups: publicModifierGroups(groupsByItem.get(String(item.id)) ?? []),
      dietaryTags: publicTags(item.dietaryTags),
      allergens: publicTags(item.allergens),
      mayContain: publicTags(item.mayContain),
      allergenDataStatus: publicVerification(item.allergenDataStatus),
      isDrink: drink,
      ...(course ? { course } : {}),
    });
  }
  projected.sort((a, b) => a.name.localeCompare(b.name));
  const parentIdOf = (category) => {
    const parentId = String(category?.parentCategoryId ?? "").trim();
    return parentId || null;
  };
  const usedCategories = new Set(projected.map((item) => item.categoryId));
  const included = new Set(usedCategories);
  for (const categoryId of usedCategories) {
    const seen = new Set();
    let parentId = parentIdOf(categoryById.get(categoryId));
    while (parentId && categoryById.has(parentId) && !seen.has(parentId)) {
      seen.add(parentId);
      included.add(parentId);
      parentId = parentIdOf(categoryById.get(parentId));
    }
  }
  const projectedCategories = [...categoryById.values()]
    .filter((category) => included.has(category.id))
    .map((category) => ({
      id: String(category.id),
      name: displayText(category.name),
      localizedNames: sanitizeLocalizedNames(category.localizedNames),
      sortOrder: Number.isFinite(Number(category.sortOrder)) ? Number(category.sortOrder) : 0,
      parentCategoryId: parentIdOf(category),
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));

  return {
    restaurantName: displayText(scope.restaurant.name),
    branchName: displayText(scope.branch.name) || null,
    tableLabel: displayText(scope.session.tableLabel) || displayText(scope.table.label),
    currency: /^[A-Z]{3}$/.test(String(scope.restaurant.currency ?? "")) ? String(scope.restaurant.currency) : "ILS",
    themeId: publicRestaurantThemeId(scope.restaurant.themeId),
    transcriptPrivacy: resolveRestaurantTranscriptPrivacy(scope.restaurant),
    empty: projected.length === 0,
    categories: projectedCategories,
    items: projected,
  };
}

export async function staffGuestMenuThreads(db, auth, data) {
  if (!auth?.uid || auth.uid.includes("/") || auth.token?.firebase?.sign_in_provider === "anonymous") {
    fail("permission-denied", "Staff authentication is required.");
  }
  const sessionId = String(data?.sessionId ?? "").trim();
  if (!sessionId || sessionId.includes("/")) fail("invalid-argument", "sessionId is required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  return db.runTransaction(async (tx) => {
    const [session, staff] = await Promise.all([tx.get(sessionRef), tx.get(db.collection("users").doc(auth.uid))]);
    const visit = session.data();
    if (!visit || visit.status !== "OPEN" || !callerCanOperate(staff.data(), visit.restaurantId, visit.branchId)) {
      fail("permission-denied", "Caller cannot read this visit.");
    }
    const restaurant = (await tx.get(db.collection("restaurants").doc(visit.restaurantId))).data();
    if (!restaurant || restaurant.active === false || restaurant.storeTranscripts === false) return { threads: [] };
    const threads = await tx.get(sessionRef.collection("guestMenuThreads"));
    return { threads: threads.docs.flatMap((thread) => {
      const scope = thread.data();
      if (scope.restaurantId !== visit.restaurantId || scope.branchId !== visit.branchId
        || scope.tableSessionId !== sessionId || scope.authUid !== thread.id) return [];
      const messages = storedThread(thread, restaurant).map(({ role, text }) => ({ role, text }));
      if (!messages.length) return [];
      return [{ id: thread.id, messages, updatedAt: scope.updatedAt?.toDate?.().toISOString() ?? null }];
    }) };
  }, { readOnly: true });
}

function threadMessages(snap, restaurant) {
  return storedThread(snap, restaurant).map((row) => ({
      role: row.role,
      text: String(row.text).slice(0, 1000),
      ...(row.quickReplies?.length ? { quickReplies: row.quickReplies } : {}),
      ...(row.addConfirmation ? { addConfirmation: true } : {}),
      menuInformationUnavailable: row.menuInformationUnavailable === true,
      orderingUnavailable: row.orderingUnavailable === true,
      assistantUnavailable: row.assistantUnavailable === true,
    }));
}

function publicAnswer(reply, flags = {}) {
  return {
    reply,
    groundingStatus: flags.groundingStatus ?? "GROUNDED",
    menuInformationUnavailable: flags.menuInformationUnavailable === true,
    orderingUnavailable: flags.orderingUnavailable === true,
    assistantUnavailable: flags.assistantUnavailable === true,
    sessionClosed: flags.sessionClosed === true,
    unsentCart: Array.isArray(flags.unsentCart) ? flags.unsentCart : undefined,
    orderSubmitted: flags.orderSubmitted === true,
    ...(flags.quickReplies?.length ? { quickReplies: flags.quickReplies } : {}),
    ...(flags.addConfirmation ? { addConfirmation: true } : {}),
    ...(flags.orderConfirmationRequested === true ? { orderConfirmationRequested: true } : {}),
  };
}

function guestReplyChoices(result, reply) {
  const groups = (result._grounding ?? []).filter(entry => entry.trust === "CANONICAL")
    .flatMap(entry => entry.requiredChoices ?? []);
  const question = /[?؟]\s*$/u.test(reply);
  const normalized = reply.toLocaleLowerCase();
  const listed = groups.filter(group => group.some(label => normalized.includes(label.toLocaleLowerCase())));
  const choice = /(?:which|choose|pick|select|option|בחר|איזו|איזה|أي|اختر|cuál|elige|quel|choisir|выберите|какой)/iu.test(reply);
  if (question && (assistantAskedForModifierChoice(reply) || (choice && listed.length))) {
    const candidates = listed.length ? listed : groups;
    if (candidates.length === 1) return { quickReplies: [...new Set(candidates[0])] };
    return {};
  }
  if (assistantAskedToConfirmOrder(reply) && (question || /(?:say yes|תגידו כן|כתבו תוסיף|скажите|قل نعم|di sí|dites oui)/iu.test(reply))) {
    return { addConfirmation: true };
  }
  return {};
}

/** Present grounded guest-chat replies. Cart mutations are applied separately before this. */
export function presentGuestMenuAnswer(result, language, extras = {}) {
  if (result?.assistantUnavailable === true) {
    return publicAnswer(guestMenuAssistantDownReply(language), {
      groundingStatus: "NEEDS_HUMAN",
      assistantUnavailable: true,
      unsentCart: extras.unsentCart,
    });
  }
  if (extras.orderingUnavailable === true) {
    return publicAnswer(guestMenuOrderingDeferredReply(language), {
      orderingUnavailable: true,
      unsentCart: extras.unsentCart,
    });
  }
  const actions = Array.isArray(result?.actions) ? result.actions : [];
  const groundingStatus = ["GROUNDED", "NEEDS_CLARIFICATION", "NEEDS_HUMAN"].includes(result?.groundingStatus)
    ? result.groundingStatus
    : "NEEDS_HUMAN";
  const menuInformationUnavailable = groundingStatus === "NEEDS_HUMAN"
    || result?._safetyIntervention === "FAIL_CLOSED_HUMAN"
    || actions.some((action) => action?.type === "REQUEST_HUMAN");
  const reply = String(result?.reply ?? "").trim() || guestMenuUnverifiedReply(language);
  return publicAnswer(reply, {
    groundingStatus,
    menuInformationUnavailable,
    ...(!menuInformationUnavailable && !extras.orderSubmitted ? guestReplyChoices(result, reply) : {}),
    unsentCart: extras.unsentCart,
    orderSubmitted: extras.orderSubmitted === true,
    orderConfirmationRequested: extras.orderConfirmationRequested === true,
  });
}

export async function loadStaffOrderEntry(db, auth, data) {
  if (!auth?.uid || auth.uid.includes("/")) fail("unauthenticated", "Staff authentication is required.");
  if (auth.token?.firebase?.sign_in_provider === "anonymous") fail("permission-denied", "Staff authentication is required.");
  const sessionId = String(data?.sessionId ?? "").trim();
  if (!sessionId || sessionId.includes("/")) fail("invalid-argument", "sessionId is required.");
  const sessionRef = db.collection("tableSessions").doc(sessionId);
  const [sessionSnap, profile] = await Promise.all([sessionRef.get(), db.collection("users").doc(auth.uid).get()]);
  const session = sessionSnap.data();
  if (!session || session.status !== "OPEN") fail("failed-precondition", "This table session is not open.");
  assertStaffOrderRole(profile.data(), session);
  const [table, restaurant, branch] = await Promise.all([
    db.collection("tables").doc(session.tableId).get(),
    db.collection("restaurants").doc(session.restaurantId).get(),
    db.collection("branches").doc(session.branchId).get(),
  ]);
  if (table.data()?.activeTableSessionId !== sessionId || table.data()?.restaurantId !== session.restaurantId
    || table.data()?.branchId !== session.branchId || !restaurant.exists || branch.data()?.restaurantId !== session.restaurantId) {
    fail("failed-precondition", "This table session is no longer active.");
  }
  const [menus, categories, items, branchSettings, modifierGroups, participants, ordersSnap, tasksSnap] = await Promise.all([
    ...["menus", "menuCategories", "menuItems", "menuItemBranchSettings", "modifierGroups"].map((kind) => readRows(db, kind, session.restaurantId)),
    sessionRef.collection("participants").where("source", "==", "STAFF_ENTRY").get(),
    db.collection("orders").where("tableSessionId", "==", sessionId).get(),
    db.collection("preparationTasks").where("tableSessionId", "==", sessionId).get(),
  ]);
  const rows = (snapshot) => snapshot.docs.map((doc) => ({ ...doc.data(), id: doc.id }))
    .filter((row) => row.restaurantId === session.restaurantId && row.branchId === session.branchId);
  const orders = rows(ordersSnap);
  const tasks = rows(tasksSnap);
  return {
    ...projectGuestBranchMenu({
      session, table: table.data(),
      restaurant: { ...restaurant.data(), id: restaurant.id },
      branch: { ...branch.data(), id: branch.id },
    }, menus, categories, items, branchSettings, modifierGroups),
    orderingAvailable: operatingAvailable(restaurant.data(), branch.data(), table.data()),
    participants: rows(participants).map((person) => {
      const courses = guestCourseTasks(orders, tasks, person.id);
      const starters = courses.filter((task) => ["starter", "starters"].includes(task.course));
      return {
        id: person.id, displayName: person.displayName, activeFoodCourses: activeFoodCourses(courses),
        canStartMains: starters.length > 0 && starters.every((task) => ["SERVED", "CANCELLED"].includes(task.status))
          && courses.some((task) => task.status === "HELD" && task.releaseAt === "WITH_MAINS"),
      };
    }),
  };
}

export async function loadGuestBranchMenu(db, auth, data) {
  const scope = await resolveGuestTableScope(db, auth, data);
  try {
    const [menus, categories, items, branchSettings, modifierGroups, threadSnap, order] = await Promise.all([
      readRows(db, "menus", scope.restaurant.id),
      readRows(db, "menuCategories", scope.restaurant.id),
      readRows(db, "menuItems", scope.restaurant.id),
      readRows(db, "menuItemBranchSettings", scope.restaurant.id),
      readRows(db, "modifierGroups", scope.restaurant.id),
      db.collection("tableSessions").doc(scope.sessionId).collection("guestMenuThreads").doc(scope.authUid).get(),
      readGuestOrder(db, scope),
    ]);
    return {
      ...projectGuestBranchMenu(scope, menus, categories, items, branchSettings, modifierGroups),
      messages: threadMessages(threadSnap, scope.restaurant),
      order,
    };
  } catch (error) {
    if (error instanceof TableSessionError) throw error;
    throw new TableSessionError("failed-precondition", "The menu could not be loaded.");
  }
}

function agentMessage(id, role, text, language, authUid) {
  return {
    id,
    role,
    source: "GUEST_WEB",
    visibility: "PUBLIC",
    channel: "TEXT",
    content: text,
    originalText: text,
    originalLanguage: language,
    detectedLanguage: language,
    responseLanguage: language,
    clientMessageId: id,
    actorId: role === "GUEST" ? authUid : null,
    createdAt: null,
  };
}

function guestCartOrderDraft(scope, cartState, described) {
  const currency = /^[A-Z]{3}$/.test(String(scope.restaurant.currency ?? "")) ? String(scope.restaurant.currency) : "ILS";
  const lines = Array.isArray(described?.lines) ? described.lines : [];
  if (!lines.length && !(cartState?.lines?.length > 0)) return null;
  const items = lines.length
    ? lines.map((line) => ({
      lineId: String(line.lineId ?? ""),
      menuItemId: String(line.menuItemId ?? ""),
      name: displayText(line.name),
      quantity: Number(line.quantity ?? 0),
      ...(line.drinkTiming ? { drinkTiming: line.drinkTiming } : {}),
      ...(line.serviceOrderId ? { serviceOrderId: line.serviceOrderId } : {}),
      stationName: line.stationName ?? "",
      unitPrice: Number(line.unitPrice ?? 0),
      lineTotal: Number(line.lineTotal ?? 0),
      modifiers: [],
      specialInstructions: "",
    }))
    : (cartState.lines || []).map((line) => ({
      lineId: String(line.lineId ?? ""),
      menuItemId: String(line.menuItemId ?? ""),
      name: String(line.menuItemId ?? ""),
      quantity: Number(line.quantity ?? 0),
      unitPrice: 0,
      lineTotal: 0,
      modifiers: [],
      specialInstructions: "",
    }));
  return {
    id: `guest-cart:${scope.sessionId}:${scope.authUid}`,
    restaurantId: scope.restaurant.id,
    branchId: scope.branch.id,
    tableId: scope.table.id,
    tableLabel: displayText(scope.table.label),
    conversationSessionId: null,
    status: cartState?.pendingConfirmation === true ? "PENDING_CONFIRMATION" : "DRAFT",
    currency,
    items,
    subtotal: Number(described?.subtotal ?? items.reduce((sum, line) => sum + Number(line.lineTotal ?? 0), 0)),
    guestNotes: "",
    guestConfirmed: false,
  };
}

function buildGuestMenuContext(scope, history, question, messageId, language, aiConfig, cartState = null, describedCart = null) {
  const recentMessages = [
    ...history.map((message, index) => agentMessage(`prior-${index}`, message.role, message.text, language, scope.authUid)),
    agentMessage(messageId, "GUEST", question, language, scope.authUid),
  ].slice(-20);
  const orderDraft = guestCartOrderDraft(scope, cartState, describedCart);
  return {
    guestMenuAssistant: true,
    guestVisit: { tableSessionId: scope.sessionId, participantId: scope.authUid },
    restaurant: {
      id: scope.restaurant.id,
      name: displayText(scope.restaurant.name),
      restaurantInfo: scope.restaurant.restaurantInfo,
      conceptDescription: displayText(scope.restaurant.conceptDescription),
      cuisineTypes: Array.isArray(scope.restaurant.cuisineTypes) ? scope.restaurant.cuisineTypes.map(String) : [],
      serviceStyle: displayText(scope.restaurant.serviceStyle),
      priceLevel: Number(scope.restaurant.priceLevel ?? 2) || 2,
      targetAudience: displayText(scope.restaurant.targetAudience),
      atmosphereTags: Array.isArray(scope.restaurant.atmosphereTags) ? scope.restaurant.atmosphereTags.map(String) : [],
      defaultLanguage: displayText(scope.restaurant.defaultLanguage) || language,
      supportedLanguages: Array.isArray(scope.restaurant.supportedLanguages) ? scope.restaurant.supportedLanguages.map(String) : [language],
      currency: /^[A-Z]{3}$/.test(String(scope.restaurant.currency ?? "")) ? String(scope.restaurant.currency) : "ILS",
      active: scope.restaurant.active !== false,
      orderingEnabled: scope.restaurant.orderingEnabled !== false,
      operatingMode: String(scope.restaurant.operatingMode ?? "PILOT"),
      voiceEnabled: scope.restaurant.voiceEnabled !== false,
    },
    branch: {
      id: scope.branch.id,
      name: displayText(scope.branch.name),
      active: scope.branch.active !== false,
      timezone: displayText(scope.branch.timezone) || "Asia/Jerusalem",
      kitchenStatus: String(scope.branch.kitchenStatus ?? "OPEN"),
      estimatedWaitMinutes: Math.max(0, Number(scope.branch.estimatedWaitMinutes ?? 0) || 0),
      orderingEnabled: scope.branch.orderingEnabled !== false,
      weeklyHours: scope.branch.weeklyHours && typeof scope.branch.weeklyHours === "object" ? scope.branch.weeklyHours : {},
    },
    table: { id: scope.table.id, label: displayText(scope.table.label), active: scope.table.active !== false },
    session: {
      id: `guest-menu:${scope.sessionId}:${scope.authUid}`,
      restaurantId: scope.restaurant.id,
      branchId: scope.branch.id,
      tableId: scope.table.id,
      deviceId: null,
      deviceAuthUid: null,
      channel: "TEXT",
      status: "ACTIVE",
      language,
      languageMode: "AUTO",
      currentGuestLanguage: language,
      lastDetectedLanguage: null,
      staffLanguage: language,
      summary: {
        guestCount: null,
        preferences: [],
        allergies: [],
        dietaryRequirements: [],
        budgetPerGuest: null,
        specialRequests: [],
        summaryText: "",
        requiresHumanReview: false,
      },
      conversationFocus: null,
      orderDraftId: orderDraft?.id ?? null,
      agentStatus: "IDLE",
      controlMode: "AI_ACTIVE",
      controlRevision: 0,
      messageCount: recentMessages.length,
    },
    recentMessages,
    internalNotes: [],
    orderDraft,
    aiConfig,
    turn: {
      triggerType: "GUEST_MESSAGE",
      triggerId: messageId,
      anchorMessageId: messageId,
      controlRevision: 0,
    },
  };
}

async function applyGuestChatOrderActions(db, auth, scope, result, data, event, cartSnap) {
  const actions = Array.isArray(result?.actions) ? result.actions : [];
  const changes = actions.filter((action) => CART_MUTATING_ACTIONS.has(action?.type));
  const sending = changes.some((action) => action.type === "CONFIRM_ORDER");
  if (sending && (changes.length !== 1 || !isLiveVoiceCartSubmitAuthorized(data.message))) {
    fail("failed-precondition", "Confirm the reviewed order separately.");
  }
  const writer = guestMutationDb(db, event, changes[0]?.type ?? "REQUEST_ORDER_CONFIRMATION", cartSnap);
  let orderSubmitted = false;
  let orderConfirmationRequested = false;
  let needsDrinkTiming = false;
  let drinkCourseUnavailable = false;
  const validateLine = (tx, rawLine) => canonicalGuestLine(tx, db, scope, rawLine);
  for (const action of actions) {
    if (!action || typeof action !== "object") continue;
    if (action.type === "ADD_ITEM") {
      await addGuestChatCartItem(writer, scope, {
        menuItemId: action.menuItemId,
        quantity: action.quantity,
        modifierOptionIds: action.modifierOptionIds,
      }, validateLine);
      continue;
    }
    if (action.type === "REMOVE_ITEM") {
      await removeGuestChatCartItem(writer, scope, action.lineId);
      continue;
    }
    if (action.type === "UPDATE_QUANTITY") {
      await updateGuestChatCartQuantity(writer, scope, action.lineId, action.quantity);
      continue;
    }
    if (action.type === "REQUEST_ORDER_CONFIRMATION" && !sending) {
      await setGuestCartPendingConfirmation(writer, scope, true);
      orderConfirmationRequested = true;
      continue;
    }
    if (action.type === "CONFIRM_ORDER") {
      const submitted = await submitGuestLiveCart(writer, scope, auth, {
        guestConfirmed: true,
        guestUtterance: data.message,
        drinkTiming: data.drinkTiming,
        quantityConfirmed: data.quantityConfirmed === true,
      }, submitGuestOrder);
      orderSubmitted = submitted?.sentToKitchen === true || submitted?.ok === true;
      needsDrinkTiming = !orderSubmitted && Array.isArray(submitted?.drinkTimingOptions);
      if (!orderSubmitted && !needsDrinkTiming) fail("failed-precondition", "Review the cart before sending.");
      if (needsDrinkTiming) orderConfirmationRequested = true;
      if (needsDrinkTiming && submitted.drinkCourseUnavailable) drinkCourseUnavailable = true;
    }
  }
  const unsentCart = await readGuestCartLines(db, scope);
  return {
    unsentCart,
    orderSubmitted,
    needsDrinkTiming,
    drinkCourseUnavailable,
    orderConfirmationRequested: orderConfirmationRequested && !orderSubmitted && unsentCart.length > 0,
  };
}

async function rememberTurn(db, scope, question, answer, event) {
  const sessionRef = db.collection("tableSessions").doc(scope.sessionId);
  const threadRef = sessionRef.collection("guestMenuThreads").doc(scope.authUid);
  return db.runTransaction(async (tx) => {
    const sessionSnap = await tx.get(sessionRef);
    const threadSnap = await tx.get(threadRef);
    const person = await tx.get(sessionRef.collection("participants").doc(scope.authUid));
    const restaurant = await tx.get(db.collection("restaurants").doc(scope.restaurant.id));
    const receipt = await event?.read(tx);
    if (receipt?.complete) throw new RepeatedGuestEvent(receipt);
    const session = sessionSnap.exists ? sessionSnap.data() : null;
    if (!session
      || session.status !== "OPEN"
      || session.restaurantId !== scope.restaurant.id
      || !restaurant.exists || restaurant.data().active === false
      || person.data()?.authUid !== scope.authUid
      || session.branchId !== scope.branch.id) {
      return false;
    }
    if (event) {
      const { reply, unsentCart, ...flags } = answer;
      if (receipt) tx.update(event.ref, { complete: true, flags });
      else event.save(tx, { complete: true, flags });
    }
    if (scope.preferredLanguage && person.data().language !== scope.preferredLanguage) {
      tx.update(person.ref, { language: scope.preferredLanguage });
    }
    const policy = resolveRestaurantTranscriptPrivacy(restaurant.data());
    if (!policy.storeTranscripts) {
      if (threadSnap.exists) tx.delete(threadRef);
      return true;
    }
    const createdAtMs = Date.now();
    const messages = [
      ...storedThread(threadSnap, restaurant.data()),
      { role: "GUEST", createdAtMs, text: question, menuInformationUnavailable: false, orderingUnavailable: false, assistantUnavailable: false },
      {
        role: "ASSISTANT",
        createdAtMs,
        ...(event ? { eventId: event.ref.id } : {}),
        text: answer.reply,
        ...(answer.quickReplies?.length ? { quickReplies: answer.quickReplies } : {}),
        ...(answer.addConfirmation ? { addConfirmation: true } : {}),
        menuInformationUnavailable: answer.menuInformationUnavailable,
        orderingUnavailable: answer.orderingUnavailable,
        assistantUnavailable: answer.assistantUnavailable,
      },
    ].slice(-20);
    tx.set(threadRef, {
      restaurantId: scope.restaurant.id,
      branchId: scope.branch.id,
      tableSessionId: scope.sessionId,
      authUid: scope.authUid,
      messages,
      expiresAt: Timestamp.fromMillis(createdAtMs + policy.transcriptRetentionDays * MS_PER_RETENTION_DAY),
      updatedAt: Timestamp.now(),
    });
    return true;
  });
}

export async function askGuestMenuAssistant(db, auth, data, deps = {}) {
  const scope = await resolveGuestTableScope(db, auth, data);
  const question = normalizeQuestion(data?.message);
  const language = resolveGuestTurnLanguage(question, scope.language, scope.restaurant);
  const event = guestEvent(db, scope, "chat", data.idempotencyKey, [question, data.language, data.drinkTiming, data.quantityConfirmed === true]);
  try {
    const prior = await event?.read();
    if (prior) throw new RepeatedGuestEvent(prior);
    const answer = await answerGuestTurn(db, auth, data, deps, scope, question, language, event);
    return withGuestVoiceTurn(scope, question, answer, event, deps);
  } catch (error) {
    if (!(error instanceof RepeatedGuestEvent)) throw error;
    const thread = await db.collection("tableSessions").doc(scope.sessionId).collection("guestMenuThreads").doc(scope.authUid).get();
    const entry = storedThread(thread, scope.restaurant).find((row) => row.eventId === event.ref.id);
    const { flags, orderId } = error.receipt;
    const answer = publicAnswer(entry?.text ?? guestMenuUnverifiedReply(language), {
      ...flags, orderSubmitted: Boolean(orderId), unsentCart: await readGuestCartLines(db, scope),
    });
    // A replay without its original reply has nothing new to speak or remember.
    return entry ? withGuestVoiceTurn(scope, question, answer, event, deps, entry.createdAtMs) : answer;
  }
}

function guestVoiceSecret(deps) {
  return String(deps.apiKey ?? process.env.GEMINI_API_KEY ?? "").trim();
}

function withGuestVoiceTurn(scope, question, answer, event, deps, issuedAt = Date.now()) {
  if (scope.restaurant.voiceEnabled === false || answer.sessionClosed || answer.assistantUnavailable) return answer;
  const voiceTurn = signGuestVoiceTurn(guestVoiceSecret(deps), scope, question, answer.reply, event?.ref.id, issuedAt);
  return voiceTurn ? { ...answer, voiceTurn } : answer;
}

async function answerGuestTurn(db, auth, data, deps, scope, question, language, event) {
  const configSnap = await db.collection("restaurantAiConfigs").doc(scope.restaurant.id).get();
  const aiConfig = mapAiConfig(scope.restaurant.id, configSnap.exists ? configSnap.data() : {});
  const threadSnap = await db.collection("tableSessions").doc(scope.sessionId).collection("guestMenuThreads").doc(scope.authUid).get();
  const history = threadMessages(threadSnap, scope.restaurant);
  const messageId = event?.ref.id ?? randomBytes(8).toString("hex");
  const cartSnap = await db.collection("draftCarts").doc(`${scope.sessionId}_${scope.authUid}`).get();
  const cartState = { lines: cartSnap.data()?.lines ?? [], pendingConfirmation: cartSnap.data()?.pendingConfirmation === true };
  const describedCart = cartState.lines.length
    ? await readGuestLiveCart(db, scope).then((payload) => payload.cart).catch(() => null)
    : null;
  const context = buildGuestMenuContext(scope, history, question, messageId, language, aiConfig, cartState, describedCart);
  let result = aiIdentityAnswer(question, language);
  if (aiConfig.enabled && !result) result = await resolveRestaurantInfo(db, scope, question, language, aiConfig);
  if (!aiConfig.enabled) {
    result = { assistantUnavailable: true };
  } else if (!result) {
    const runAgent = deps.runAgent ?? runConfiguredAgentProvider;
    try {
      result = await runAgent(context, { db });
    } catch (error) {
      if (error instanceof TableSessionError) throw error;
      result = error instanceof AgentProviderNotConfiguredError
        ? { assistantUnavailable: true }
        : localizedFailClosedResult(context, { human: true, reason: "guest-menu" });
    }
  }

  const orderingBlocked = !operatingAvailable(scope.restaurant, scope.branch, scope.table);
  const wantsCartMutation = Array.isArray(result?.actions)
    && result.actions.some((action) => action && CART_MUTATING_ACTIONS.has(action.type));
  let applied = {
    unsentCart: await readGuestCartLines(db, scope),
    orderSubmitted: false,
    orderConfirmationRequested: false,
  };
  if (wantsCartMutation && orderingBlocked) {
    result = { ...result, actions: [{ type: "NOOP" }] };
    applied = { ...applied, orderingUnavailable: true };
  } else if (Array.isArray(result?.actions) && result.actions.some((action) => action && (
    CART_MUTATING_ACTIONS.has(action.type) || action.type === "REQUEST_ORDER_CONFIRMATION"
  ))) {
    try {
      applied = await applyGuestChatOrderActions(db, auth, scope, result, data, event, cartSnap);
      if (applied.needsDrinkTiming) {
        const prompts = {
          he: "מתי תרצו לקבל את המשקאות? בחרו תזמון ואשרו את ההזמנה.",
          en: "When should the drinks arrive? Choose a timing and confirm the order.",
          ru: "Когда подать напитки? Выберите время и подтвердите заказ.",
          ar: "متى تريد تقديم المشروبات؟ اختر التوقيت وأكّد الطلب.",
          fr: "Quand servir les boissons ? Choisissez le moment et confirmez la commande.",
          es: "¿Cuándo servimos las bebidas? Elige el momento y confirma el pedido.",
        };
        const stalePrompts = {
          he: "המנה שנבחרה לתזמון המשקה כבר לא זמינה, וההזמנה לא נשלחה. בחרו תזמון אחר ואשרו את ההזמנה.",
          en: "The course chosen for your drink is no longer available, so the order was not sent. Choose another timing and confirm the order.",
          ru: "Выбранный для напитка курс больше недоступен, заказ не отправлен. Выберите другое время и подтвердите заказ.",
          ar: "الطبق المختار لتوقيت المشروب لم يعد متاحاً، ولم يُرسل الطلب. اختر توقيتاً آخر وأكّد الطلب.",
          fr: "Le plat choisi pour votre boisson n’est plus disponible, la commande n’a pas été envoyée. Choisissez un autre moment et confirmez la commande.",
          es: "El plato elegido para tu bebida ya no está disponible y el pedido no se envió. Elige otro momento y confirma el pedido.",
        };
        const copy = applied.drinkCourseUnavailable ? stalePrompts : prompts;
        result = { ...result, reply: copy[language] ?? copy.en };
      }
    } catch (error) {
      if (error instanceof RepeatedGuestEvent) throw error;
      if (error?.modifierResult) {
        const answer = presentGuestMenuAnswer({
          reply: error.modifierResult.requiredModifierGroups.flatMap((group) => group.options.map((option) => option.name)).join(" / ")
            || guestMenuUnverifiedReply(language),
          groundingStatus: "NEEDS_CLARIFICATION",
          actions: [{ type: "NOOP" }],
        }, language, { unsentCart: await readGuestCartLines(db, scope) });
        await rememberTurn(db, scope, question, answer, event);
        return answer;
      }
      if (guestChatCannotAdd(error)) {
        const answer = presentGuestMenuAnswer({
          reply: guestMenuCannotAddReply(language),
          groundingStatus: "NEEDS_CLARIFICATION",
          actions: [{ type: "NOOP" }],
        }, language, { unsentCart: await readGuestCartLines(db, scope) });
        await rememberTurn(db, scope, question, answer, event);
        return answer;
      }
      if (error instanceof TableSessionError) throw error;
      const answer = presentGuestMenuAnswer(
        localizedFailClosedResult(context, { human: false, clarification: true, reason: "guest-cart" }),
        language,
        { unsentCart: await readGuestCartLines(db, scope) },
      );
      await rememberTurn(db, scope, question, answer, event);
      return answer;
    }
  }

  const answer = presentGuestMenuAnswer(result, language, {
    unsentCart: applied.unsentCart,
    orderSubmitted: applied.orderSubmitted,
    orderConfirmationRequested: applied.orderConfirmationRequested === true,
    orderingUnavailable: applied.orderingUnavailable === true,
  });
  const saved = await rememberTurn(db, scope, question, answer, event);
  if (!saved) {
    return publicAnswer(guestMenuSessionClosedReply(language), {
      groundingStatus: "NEEDS_HUMAN",
      sessionClosed: true,
      unsentCart: applied.unsentCart,
    });
  }
  return answer;
}

function latestAssistantSpeech(messages) {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const row = messages[index];
    if (row?.role !== "ASSISTANT") continue;
    if (row.assistantUnavailable === true) return "";
    return String(row.text ?? "").replace(/\s+/g, " ").trim();
  }
  return "";
}

/** Speak a signed reply for this guest and visit, or the stored reply when no proof is sent. */
export async function speakGuestMenuReply(db, auth, data, deps = {}) {
  const scope = await resolveGuestTableScope(db, auth, data);
  if (scope.restaurant.voiceEnabled === false) return { mimeType: null, audio: null };
  const configSnap = await db.collection("restaurantAiConfigs").doc(scope.restaurant.id).get();
  const aiConfig = mapAiConfig(scope.restaurant.id, configSnap.exists ? configSnap.data() : {});
  if (!aiConfig.enabled) return { mimeType: null, audio: null };
  const apiKey = guestVoiceSecret(deps);
  let text;
  if (data?.voiceTurn != null) {
    if (!apiKey) fail("failed-precondition", "GEMINI_API_KEY is not configured.");
    const turn = verifyGuestVoiceTurn(apiKey, scope, data.voiceTurn, SPEECH_TURN_TTL_MS);
    if (!turn) fail("permission-denied", "This reply cannot be spoken.");
    text = turn.reply.replace(/\s+/g, " ").trim();
  } else {
    text = latestAssistantSpeech(await ownGuestThread(db, scope));
  }
  if (!text) return { mimeType: null, audio: null };
  if (!apiKey) fail("failed-precondition", "GEMINI_API_KEY is not configured.");
  const synthesize = deps.synthesize ?? synthesizeGeminiSpeech;
  return synthesize(apiKey, text, {
    voice: aiConfig.realtimeVoice,
    language: scope.language,
  });
}

async function ownGuestThread(db, scope) {
  const threadSnap = await db.collection("tableSessions").doc(scope.sessionId).collection("guestMenuThreads").doc(scope.authUid).get();
  const thread = threadSnap.data();
  if (thread && (thread.authUid !== scope.authUid || thread.tableSessionId !== scope.sessionId
    || thread.restaurantId !== scope.restaurant.id || thread.branchId !== scope.branch.id)) return [];
  return threadMessages(threadSnap, scope.restaurant);
}

const MUTATION_ID = /^[A-Za-z0-9_-]{16,80}$/;
const GUEST_LIVE_READ_TOOLS = new Set([
  "search_menu",
  "search_menu_with_details",
  "get_menu_item",
  "get_restaurant_profile",
  "get_restaurant_operations",
  "get_order_draft",
  "search_knowledge",
]);

function emptyGuestOrder(currency = "ILS") {
  return { orderId: null, status: "DRAFT", currency, items: [], subtotal: 0 };
}

function publicGuestOrder(order, currency) {
  if (!order) return emptyGuestOrder(currency);
  const items = Array.isArray(order.items) ? order.items.map((line) => ({
    lineId: String(line.lineId ?? ""),
    menuItemId: String(line.menuItemId ?? ""),
    name: displayText(line.name),
    quantity: Number(line.quantity ?? 0),
    unitPrice: Number(line.unitPrice ?? 0),
    lineTotal: Number(line.lineTotal ?? 0),
    modifiers: Array.isArray(line.modifiers) ? line.modifiers.map((modifier) => ({
      groupId: String(modifier.groupId ?? ""),
      groupName: displayText(modifier.groupName),
      optionId: String(modifier.optionId ?? ""),
      optionName: displayText(modifier.optionName),
      priceDelta: Number(modifier.priceDelta ?? 0),
    })) : [],
    participantAuthUid: String(line.participantAuthUid ?? ""),
  })) : [];
  return {
    orderId: order.id ? String(order.id) : null,
    status: String(order.status ?? "DRAFT"),
    currency: /^[A-Z]{3}$/.test(String(order.currency ?? "")) ? String(order.currency) : currency,
    items,
    subtotal: Number(order.subtotal ?? 0),
  };
}

function orderBelongsToSession(order, scope) {
  return Boolean(order)
    && order.restaurantId === scope.restaurant.id
    && order.branchId === scope.branch.id
    && order.tableId === scope.table.id
    && order.tableSessionId === scope.sessionId;
}

export async function readGuestOrder(db, scope) {
  const draftId = typeof scope.session.guestOrderDraftId === "string" ? scope.session.guestOrderDraftId : "";
  const currency = /^[A-Z]{3}$/.test(String(scope.restaurant.currency ?? "")) ? String(scope.restaurant.currency) : "ILS";
  if (!draftId) return emptyGuestOrder(currency);
  const snap = await db.collection("orderDrafts").doc(draftId).get();
  if (!snap.exists || !orderBelongsToSession(snap.data(), scope)) return emptyGuestOrder(currency);
  return publicGuestOrder({ id: snap.id, ...snap.data() }, currency);
}

export async function loadGuestTableOrder(db, auth, data) {
  const scope = await resolveGuestTableScope(db, auth, data);
  const [order, unsentCart] = await Promise.all([
    readGuestOrder(db, scope),
    readGuestCartLines(db, scope),
  ]);
  return { ...order, unsentCart };
}

function lineSignature(line) {
  const modifiers = Array.isArray(line.modifiers) ? line.modifiers.map((modifier) => String(modifier.optionId ?? "")).sort() : [];
  return [
    String(line.menuItemId ?? ""),
    String(line.participantAuthUid ?? ""),
    modifiers.join(","),
    String(line.specialInstructions ?? ""),
  ].join("|");
}

function requireOwnLine(items, lineId, authUid) {
  const line = items.find((item) => String(item.lineId) === lineId);
  if (!line) fail("not-found", "That order line is not on this table.");
  if (String(line.participantAuthUid ?? "") !== authUid) {
    fail("permission-denied", "This guest can change only the lines they added.");
  }
  return line;
}

async function commitGuestOrder(db, scope, clientMutationId, mutate) {
  if (!MUTATION_ID.test(clientMutationId)) fail("invalid-argument", "clientMutationId is required.");
  if (!operatingAvailable(scope.restaurant, scope.branch, scope.table)) {
    fail("failed-precondition", "Ordering is not currently available.");
  }
  const sessionRef = db.collection("tableSessions").doc(scope.sessionId);
  const mutationRef = sessionRef.collection("guestOrderMutations").doc(clientMutationId);
  const currency = /^[A-Z]{3}$/.test(String(scope.restaurant.currency ?? "")) ? String(scope.restaurant.currency) : "ILS";

  const saved = await db.runTransaction(async (tx) => {
    const [sessionSnap, mutationSnap] = await Promise.all([tx.get(sessionRef), tx.get(mutationRef)]);
    const session = sessionSnap.exists ? sessionSnap.data() : null;
    if (!session || session.status !== "OPEN" || session.restaurantId !== scope.restaurant.id || session.branchId !== scope.branch.id || session.tableId !== scope.table.id) {
      fail("failed-precondition", "This table session is not open.");
    }
    const draftId = typeof session.guestOrderDraftId === "string" ? session.guestOrderDraftId : "";
    let orderRef = draftId ? db.collection("orderDrafts").doc(draftId) : db.collection("orderDrafts").doc();
    const orderSnap = draftId ? await tx.get(orderRef) : null;
    if (mutationSnap.exists) {
      const prior = mutationSnap.data();
      if (prior.authUid !== scope.authUid || prior.tableSessionId !== scope.sessionId) {
        fail("permission-denied", "This order update does not belong to this guest.");
      }
      if (!orderSnap?.exists || !orderBelongsToSession(orderSnap.data(), scope)) return emptyGuestOrder(currency);
      return publicGuestOrder({ id: orderSnap.id, ...orderSnap.data() }, currency);
    }
    const linked = orderSnap?.exists ? orderSnap.data() : null;
    const linkedHere = Boolean(linked && orderBelongsToSession(linked, scope));
    if (draftId && !linkedHere) {
      fail("failed-precondition", "This order can no longer be changed.");
    }
    // A served, submitted, or otherwise closed ticket stays as history. The
    // table is still open, so the next item starts a new draft.
    const closedTicket = linkedHere && linked.status !== "DRAFT";
    if (closedTicket) orderRef = db.collection("orderDrafts").doc();
    const current = closedTicket ? null : linked;
    const items = Array.isArray(current?.items) ? current.items.map((line) => ({ ...line })) : [];
    const nextItems = await mutate(tx, items);
    if (nextItems.length > 40) fail("failed-precondition", "This order has too many lines.");
    const subtotal = canonicalOrderSubtotal(nextItems);
    const now = FieldValue.serverTimestamp();
    if (!current) {
      tx.set(orderRef, {
        restaurantId: scope.restaurant.id,
        branchId: scope.branch.id,
        tableId: scope.table.id,
        tableSessionId: scope.sessionId,
        tableLabel: displayText(scope.table.label),
        conversationSessionId: null,
        status: "DRAFT",
        currency,
        items: nextItems,
        subtotal,
        guestNotes: "",
        guestConfirmed: false,
        source: "GUEST_WEB",
        createdAt: now,
        updatedAt: now,
      });
      tx.set(sessionRef, { guestOrderDraftId: orderRef.id, updatedAt: now }, { merge: true });
    } else {
      tx.update(orderRef, { items: nextItems, subtotal, updatedAt: now });
    }
    tx.set(mutationRef, {
      restaurantId: scope.restaurant.id,
      branchId: scope.branch.id,
      tableSessionId: scope.sessionId,
      authUid: scope.authUid,
      orderId: orderRef.id,
      createdAt: now,
    });
    return publicGuestOrder({
      id: orderRef.id,
      status: "DRAFT",
      currency,
      items: nextItems,
      subtotal,
    }, currency);
  });
  await touchGuestTableView(db, scope.sessionId);
  return saved;
}

async function canonicalGuestLine(tx, db, scope, rawLine) {
  const menuItemId = String(rawLine?.menuItemId ?? "").trim();
  if (!menuItemId) fail("invalid-argument", "menuItemId is required.");
  const itemSnap = await tx.get(db.collection("menuItems").doc(menuItemId));
  if (!itemSnap.exists || itemSnap.data().restaurantId !== scope.restaurant.id
    || (itemSnap.data().branchId && itemSnap.data().branchId !== scope.branch.id)) {
    fail("failed-precondition", "Menu item is missing or belongs to another restaurant.");
  }
  const item = { id: itemSnap.id, ...itemSnap.data() };
  const [menuSnap, categorySnap, settingSnap, modifierSnap] = await Promise.all([
    tx.get(db.collection("menus").doc(String(item.menuId ?? ""))),
    tx.get(db.collection("menuCategories").doc(String(item.categoryId ?? ""))),
    tx.get(db.collection("menuItemBranchSettings").doc(`${scope.branch.id}_${menuItemId}`)),
    tx.get(db.collection("modifierGroups").where("menuItemId", "==", menuItemId)),
  ]);
  const menu = menuSnap.exists ? menuSnap.data() : null;
  const category = categorySnap.exists ? categorySnap.data() : null;
  const menuBranches = Array.isArray(menu?.branchIds) ? menu.branchIds.map(String) : [];
  if (!menu || !category || menu.restaurantId !== scope.restaurant.id || category.restaurantId !== scope.restaurant.id
    || category.menuId !== item.menuId || menu.active === false || category.active === false
    || (menuBranches.length && !menuBranches.includes(scope.branch.id))) {
    fail("failed-precondition", `${item.name || "Menu item"} is unavailable.`);
  }
  const quantity = Number.isInteger(Number(rawLine?.quantity)) ? Number(rawLine.quantity) : 1;
  assertBranchStock(item, settingSnap.exists ? settingSnap.data() : null, quantity);
  const groups = modifierSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((group) => group.restaurantId === scope.restaurant.id && group.menuItemId === menuItemId);
  try {
    const line = canonicalizeOrderLine(rawLine, item, groups);
    return { line: { ...line, participantAuthUid: scope.authUid }, groups, item };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Order line is invalid.";
    if (message.startsWith("Invalid modifier selection") || message.startsWith("Unavailable or invalid modifier") || message.startsWith("A selected modifier")) {
      const modifierError = new TableSessionError("failed-precondition", message);
      modifierError.modifierResult = buildLiveVoiceRequiredModifierResult({
        menuItemId,
        itemName: item.name,
        groups,
        errorMessage: message,
      });
      throw modifierError;
    }
    fail("failed-precondition", message);
  }
}

export async function addGuestOrderLine(db, auth, data) {
  const scope = await resolveGuestTableScope(db, auth, data);
  const clientMutationId = String(data?.clientMutationId ?? "").trim();
  const quantity = Number.isInteger(Number(data?.quantity)) ? Number(data.quantity) : 1;
  const modifierOptionIds = Array.isArray(data?.modifierOptionIds) ? data.modifierOptionIds.map(String) : [];
  try {
    return await commitGuestOrder(db, scope, clientMutationId, async (tx, items) => {
      const { line } = await canonicalGuestLine(tx, db, scope, {
        menuItemId: data?.menuItemId,
        quantity,
        modifierOptionIds,
        specialInstructions: "",
      });
      const existing = items.find((item) => lineSignature(item) === lineSignature(line));
      if (!existing) return [...items, line];
      const combined = existing.quantity + line.quantity;
      const { line: merged } = await canonicalGuestLine(tx, db, scope, {
        lineId: existing.lineId,
        menuItemId: line.menuItemId,
        quantity: combined,
        modifierOptionIds,
        specialInstructions: "",
      });
      return items.map((item) => (item.lineId === existing.lineId ? { ...merged, participantAuthUid: scope.authUid } : item));
    });
  } catch (error) {
    if (error?.modifierResult) return error.modifierResult;
    throw error;
  }
}

export async function removeGuestOrderLine(db, auth, data) {
  const scope = await resolveGuestTableScope(db, auth, data);
  const lineId = String(data?.lineId ?? "").trim();
  if (!lineId) fail("invalid-argument", "lineId is required.");
  return commitGuestOrder(db, scope, String(data?.clientMutationId ?? ""), async (_tx, items) => {
    requireOwnLine(items, lineId, scope.authUid);
    return items.filter((item) => String(item.lineId) !== lineId);
  });
}

export async function updateGuestOrderQuantity(db, auth, data) {
  const scope = await resolveGuestTableScope(db, auth, data);
  const lineId = String(data?.lineId ?? "").trim();
  const quantity = Number(data?.quantity);
  if (!lineId) fail("invalid-argument", "lineId is required.");
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) fail("invalid-argument", "Order quantity must be an integer from 1 to 20.");
  return commitGuestOrder(db, scope, String(data?.clientMutationId ?? ""), async (tx, items) => {
    const current = requireOwnLine(items, lineId, scope.authUid);
    const { line } = await canonicalGuestLine(tx, db, scope, {
      lineId,
      menuItemId: current.menuItemId,
      quantity,
      modifierOptionIds: Array.isArray(current.modifiers) ? current.modifiers.map((modifier) => modifier.optionId) : [],
      specialInstructions: current.specialInstructions ?? "",
    });
    return items.map((item) => (item.lineId === lineId ? { ...line, participantAuthUid: scope.authUid } : item));
  });
}

function liveMenuFilters(raw) {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > 32 || raw.some(tag =>
    typeof tag !== "string" || !tag.trim() || tag.length > 160)) {
    fail("invalid-argument", "Menu filters must be a list of nonempty tags.");
  }
  return [...new Set(raw.map(tag => tag.trim().toLowerCase()))];
}

function liveToolArgs(name, rawArgs) {
  if (name === "search_menu" || name === "search_menu_with_details") {
    const query = String(rawArgs.query ?? "").trim().slice(0, 500);
    if (!query) fail("invalid-argument", "A menu search query is required.");
    const requested = Number(rawArgs.maxResults);
    const defaultMax = name === "search_menu_with_details" ? 3 : 5;
    return {
      query,
      categoryId: null,
      dietaryTags: liveMenuFilters(rawArgs.dietaryTags),
      excludeAllergens: liveMenuFilters(rawArgs.excludeAllergens),
      spiceLevels: [],
      maxPrice: null,
      quickOnly: false,
      maxResults: Number.isInteger(requested) ? Math.max(1, Math.min(5, requested)) : defaultMax,
    };
  }
  if (name === "get_menu_item") {
    const menuItemId = String(rawArgs.menuItemId ?? "").trim().slice(0, 200);
    if (!menuItemId) fail("invalid-argument", "menuItemId is required.");
    return { menuItemId };
  }
  if (name === "search_knowledge") {
    const query = String(rawArgs.query ?? "").trim().slice(0, 500);
    if (!query) fail("invalid-argument", "A knowledge search query is required.");
    const requested = Number(rawArgs.maxResults);
    return { query, kind: null, language: null, maxResults: Number.isInteger(requested) ? Math.max(1, Math.min(5, requested)) : 5 };
  }
  return {};
}

export async function createGuestLiveVoiceSecret(db, auth, data, deps = {}) {
  const scope = await resolveGuestTableScope(db, auth, data);
  if (scope.restaurant.voiceEnabled === false) fail("failed-precondition", "Voice is disabled for this restaurant.");
  const configSnap = await db.collection("restaurantAiConfigs").doc(scope.restaurant.id).get();
  const aiConfig = mapAiConfig(scope.restaurant.id, configSnap.exists ? configSnap.data() : {});
  if (!aiConfig.enabled) fail("failed-precondition", "AI_DISABLED: The assistant is disabled for this restaurant.");
  const apiKey = guestVoiceSecret(deps);
  if (!apiKey) fail("failed-precondition", "GEMINI_API_KEY is not configured.");
  const language = scope.language;
  // Stored history is authoritative when retention is on; otherwise only signed turns held by this device.
  const earlier = resolveRestaurantTranscriptPrivacy(scope.restaurant).storeTranscripts
    ? await ownGuestThread(db, scope).catch(() => [])
    : verifiedContextMessages(apiKey, scope, data?.voiceTurns);
  const createSecret = deps.createSecret ?? createGeminiRealtimeClientSecret;
  return createSecret(apiKey, {
    ...aiConfig,
    defaultLanguage: displayText(scope.restaurant.defaultLanguage) || language,
    startLanguage: language,
    orderFlow: "cart",
    conversationContext: liveVoiceContext(earlier),
  });
}

export async function executeGuestLiveVoiceTool(db, auth, data) {
  const scope = await resolveGuestTableScope(db, auth, data);
  if (scope.restaurant.voiceEnabled === false) fail("failed-precondition", "Voice is disabled for this restaurant.");
  const configSnap = await db.collection("restaurantAiConfigs").doc(scope.restaurant.id).get();
  const aiConfig = mapAiConfig(scope.restaurant.id, configSnap.exists ? configSnap.data() : {});
  if (aiConfig.enabled !== true) fail("failed-precondition", "AI_DISABLED: The assistant is disabled for this restaurant.");
  const name = String(data?.name ?? "").trim();
  const rawArgs = data?.args;
  if (!rawArgs || typeof rawArgs !== "object" || Array.isArray(rawArgs)) fail("invalid-argument", "Tool arguments must be an object.");
  if (name === "get_order_draft") return readGuestLiveCart(db, scope);
  if (name === "get_submitted_order_status") {
    const statusContext = buildGuestMenuContext(scope, [], "menu", "guest-live-tool", scope.language, null);
    statusContext.session.channel = "VOICE";
    const status = await createAgentToolRuntime(db, statusContext).execute(name, {}).catch(() => null);
    return liveOrderStatusResult(status, guestLanguageCode(statusContext));
  }
  if (name === "add_order_item" || name === "remove_order_item" || name === "update_order_item_quantity" || name === "set_drink_timing" || name === "submit_order") {
    const event = guestEvent(db, scope, "voice", data.idempotencyKey ?? data.callId,
      [name, rawArgs.menuItemId, rawArgs.lineId, rawArgs.quantity, rawArgs.modifierOptionIds, rawArgs.guestConfirmed,
        rawArgs.guestUtterance, rawArgs.drinkTiming, rawArgs.quantityConfirmed]);
    try {
      const prior = await event?.read();
      if (prior) throw new RepeatedGuestEvent(prior);
      if (["add_order_item", "update_order_item_quantity", "submit_order"].includes(name)
        && !operatingAvailable(scope.restaurant, scope.branch, scope.table)) {
        fail("failed-precondition", "Ordering is not currently available.");
      }
      const writer = guestMutationDb(db, event, name);
      if (name === "add_order_item") {
        const command = guestAddCommand(String(rawArgs.guestUtterance ?? ""));
        if (command && !/^(?:it|this|that|this one|that one)$/u.test(command.target)) {
          const catalog = await loadCatalog(db, scope);
          const matches = canonicalNamedTargetMatches(command.target, catalog.filter((dish) => dish.available));
          if (matches.length !== 1 || matches[0].id !== rawArgs.menuItemId) {
            fail("failed-precondition", "Ask the guest to clarify the exact available dish.");
          }
        }
        return await addGuestLiveCartItem(writer, scope, rawArgs, (tx, rawLine) => canonicalGuestLine(tx, db, scope, rawLine));
      }
      if (name === "remove_order_item") return await removeGuestLiveCartItem(writer, scope, rawArgs);
      if (name === "update_order_item_quantity") return await updateGuestLiveCartQuantity(writer, scope, rawArgs);
      if (name === "set_drink_timing") return await setGuestLiveDrinkTiming(writer, scope, rawArgs);
      return await submitGuestLiveCart(writer, scope, auth, rawArgs, submitGuestOrder);
    } catch (error) {
      if (error instanceof RepeatedGuestEvent) {
        const { orderId, grossTotalMinor } = error.receipt;
        if (orderId) return { ok: true, trust: "CANONICAL", sentToKitchen: true, orderId, grossTotalMinor,
          instruction: "This order was already submitted. Do not submit again or claim held items are being prepared." };
        return { ...await readGuestLiveCart(db, scope),
          instruction: "This call was already processed. Read the current cart; do not repeat the change." };
      }
      if (error?.modifierResult) return error.modifierResult;
      if (error instanceof TableSessionError && ["permission-denied", "unauthenticated"].includes(error.code)) throw error;
      const message = error instanceof Error ? error.message : "The cart was not changed.";
      return { ok: false, sentToKitchen: false, instruction: `${message} Do not say this was sent. Each dish goes to its own station.` };
    }
  }
  if (!GUEST_LIVE_READ_TOOLS.has(name)) fail("permission-denied", "This Live voice tool is not allowed.");
  if (name === "search_knowledge") {
    const info = await resolveRestaurantInfo(db, scope, liveToolArgs(name, rawArgs).query, scope.language, aiConfig);
    if (info) return {
      trust: info.groundingStatus === "GROUNDED" ? "CANONICAL" : "UNVERIFIED",
      results: info.groundingStatus === "GROUNDED" ? [{ source: "RESTAURANT_INFO", content: info.reply }] : [],
      instruction: info.groundingStatus === "GROUNDED" ? "Use only the supplied restaurant information." : info.reply,
    };
  }
  const order = await readGuestOrder(db, scope);
  const language = scope.language;
  const context = buildGuestMenuContext(scope, [], "menu", "guest-live-tool", language, aiConfig);
  context.recentMessages = [];
  context.session.channel = "VOICE";
  context.session.orderDraftId = order.orderId;
  context.orderDraft = order.orderId ? {
    id: order.orderId,
    restaurantId: scope.restaurant.id,
    branchId: scope.branch.id,
    tableId: scope.table.id,
    tableLabel: order.tableLabel || displayText(scope.table.label),
    conversationSessionId: null,
    status: order.status,
    currency: order.currency,
    items: order.items,
    subtotal: order.subtotal,
    guestNotes: "",
    guestConfirmed: false,
  } : null;
  const runtime = createAgentToolRuntime(db, context, { apiKey: String(process.env.OPENAI_API_KEY ?? "").trim() });
  const result = await runtime.execute(name, liveToolArgs(name, rawArgs));
  const serialized = JSON.stringify(result);
  if (serialized.length > 45000) fail("failed-precondition", "The retrieved information is too large. Please ask a narrower question.");
  return result;
}
