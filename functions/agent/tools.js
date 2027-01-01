import { isAdvisoryKnowledgeQuestion, isMenuDiscoveryQuestion, rankMenuItems, recommendationSearchQuery } from "./menuSearch.js";
import { prefetchModifierFollowUp } from "./modifierFollowUp.js";
import { prefetchOrderDisambiguation } from "./orderDisambiguation.js";
import { isOperationsRequest, isRestaurantProfileRequest, isSafetyCriticalRequest, latestAnchorMessage } from "./safety.js";
import {
  guestOrderStatusScope,
  hasSubmittedDishes,
  isOrderStatusRequest,
  isSubmittedOrderReview,
  ORDER_STATUS_PREFETCH,
  ORDER_STATUS_TOOL,
  ORDER_STATUS_TOOL_DEFINITION,
  readOrderStatusForAgent,
} from "./orderStatus.js";
import { loadGuestOrderStatus } from "../guestOrderStatus.js";
import { searchVectorStore } from "./openaiHttp.js";
import { getCachedMenuCatalog } from "./menuCatalogCache.js";
import { assertBranchStock } from "../branchStock.js";
import { prefetchConversationReference } from "./conversationReference.js";
import { isDuplicateQuantityComplaint, isKitchenSendRequest, isOrderReviewRequest } from "./orderReview.js";
import { isPendingOrderSubmit } from "./modifierFollowUp.js";
import { guestLanguageCode, menuDisplayName, sanitizeLocalizedNames } from "./menuNames.js";

function asArray(value) { return Array.isArray(value) ? value : []; }
function normalize(value) { return String(value ?? "").trim().toLocaleLowerCase(); }
function compactStrings(value) { return asArray(value).map((entry) => String(entry).trim()).filter(Boolean); }
function clampInt(value, min, max, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

function finiteNumber(value, fallback = null) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function tokens(value) {
  return normalize(value)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1);
}

function scoreText(query, text) {
  const queryTokens = [...new Set(tokens(query))];
  if (!queryTokens.length) return 1;
  const haystack = normalize(text);
  let score = 0;
  for (const token of queryTokens) {
    if (haystack.includes(token)) score += token.length >= 5 ? 3 : 2;
  }
  if (haystack.includes(normalize(query))) score += 6;
  return score;
}

const DEFAULT_SEARCH_MENU_ARGS = {
  query: "",
  categoryId: null,
  dietaryTags: [],
  excludeAllergens: [],
  spiceLevels: [],
  maxPrice: null,
  quickOnly: false,
  maxResults: 8,
};

function evidenceId(prefix, id) {
  return `${prefix}:${String(id).replace(/[^a-zA-Z0-9_.:-]/g, "_")}`;
}

async function queryRestaurantCollection(db, collectionName, restaurantId) {
  const snap = await db.collection(collectionName).where("restaurantId", "==", restaurantId).get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

export async function loadCatalog(db, context) {
  const restaurantId = context.restaurant.id;
  const branchId = context.branch.id;
  const [menus, categories, items, modifiers, branchSettings, stations] = await Promise.all([
    queryRestaurantCollection(db, "menus", restaurantId),
    queryRestaurantCollection(db, "menuCategories", restaurantId),
    queryRestaurantCollection(db, "menuItems", restaurantId),
    queryRestaurantCollection(db, "modifierGroups", restaurantId),
    queryRestaurantCollection(db, "menuItemBranchSettings", restaurantId),
    queryRestaurantCollection(db, "preparationStations", restaurantId),
  ]);
  const stationNameById = new Map(stations
    .filter((station) => station.branchId === branchId)
    .map((station) => [station.id, String(station.name ?? "").trim()]));
  const menuById = new Map(menus.map((row) => [row.id, row]));
  const categoryById = new Map(categories.map((row) => [row.id, row]));
  const settingsByItem = new Map(branchSettings.filter((row) => row.branchId === branchId).map((row) => [row.menuItemId, row]));
  const modifiersByItem = new Map();
  for (const group of modifiers) {
    if (group.active === false) continue;
    if (!modifiersByItem.has(group.menuItemId)) modifiersByItem.set(group.menuItemId, []);
    modifiersByItem.get(group.menuItemId).push(group);
  }
  return items.map((item) => {
    const menu = menuById.get(item.menuId);
    const category = categoryById.get(item.categoryId);
    const setting = settingsByItem.get(item.id);
    const menuBranches = compactStrings(menu?.branchIds);
    const canonicalPrice = finiteNumber(item.price);
    if (canonicalPrice === null || canonicalPrice < 0) return null;
    let hasStock = true;
    try { assertBranchStock(item, setting, 1); } catch (error) {
      if (error?.code !== "failed-precondition") throw error;
      hasStock = false;
    }
    const available = Boolean(
      menu && menu.active !== false
      && category && category.active !== false
      && category?.menuId === item.menuId
      && (!item.branchId || item.branchId === branchId)
      && (menuBranches.length === 0 || menuBranches.includes(branchId))
      && hasStock
    );
    return {
      id: String(item.id),
      restaurantId: String(item.restaurantId ?? ""),
      menuId: String(item.menuId ?? ""),
      menuName: String(menu?.name ?? ""),
      categoryId: String(item.categoryId ?? ""),
      categoryName: String(category?.name ?? ""),
      name: String(item.name ?? ""),
      aliases: compactStrings(item.aliases),
      localizedNames: sanitizeLocalizedNames(item.localizedNames),
      description: String(item.description ?? ""),
      price: canonicalPrice,
      currency: String(item.currency ?? context.restaurant.currency ?? "ILS"),
      // Inline raster photos belong to public UI, not AI tool payloads.
      imageUrl: /^https:\/\//i.test(String(item.imageUrl ?? "")) ? String(item.imageUrl).trim() : "",
      ingredients: compactStrings(item.ingredients),
      ingredientDataStatus: ["UNKNOWN", "PARTIAL", "VERIFIED"].includes(String(item.ingredientDataStatus)) ? String(item.ingredientDataStatus) : "UNKNOWN",
      allergens: compactStrings(item.allergens),
      mayContain: compactStrings(item.mayContain),
      allergenDataStatus: ["UNKNOWN", "PARTIAL", "VERIFIED"].includes(String(item.allergenDataStatus)) ? String(item.allergenDataStatus) : "UNKNOWN",
      dietaryTags: compactStrings(item.dietaryTags),
      flavorTags: compactStrings(item.flavorTags),
      recommendationTags: compactStrings(item.recommendationTags),
      pairingItemIds: compactStrings(item.pairingItemIds),
      spiceLevel: String(item.spiceLevel ?? "NONE"),
      courseType: String(item.courseType ?? ""),
      portionDescription: String(item.portionDescription ?? ""),
      servesPeople: Number(item.servesPeople ?? 1),
      quickPreparation: item.quickPreparation === true,
      preparationTimeMin: Number(setting?.preparationTimeMin ?? item.preparationTimeMin ?? 0),
      preparationTimeMax: Number(setting?.preparationTimeMax ?? item.preparationTimeMax ?? 0),
      additionalDelayMinutes: Number(setting?.additionalDelayMinutes ?? 0),
      preparationStationId: String(item.preparationStationId ?? ""),
      preparationStationName: stationNameById.get(String(item.preparationStationId ?? "")) || "",
      available,
      modifierGroups: asArray(modifiersByItem.get(item.id)).map((group) => ({
        id: String(group.id),
        name: String(group.name ?? ""),
        required: group.required === true,
        minSelections: Number(group.minSelections ?? 0),
        maxSelections: Number(group.maxSelections ?? asArray(group.options).length),
        options: asArray(group.options).map((option) => {
          const priceDelta = finiteNumber(option.priceDelta ?? 0);
          return {
            id: String(option.id),
            name: String(option.name ?? ""),
            localizedNames: sanitizeLocalizedNames(option.localizedNames),
            priceDelta,
            available: option.available !== false && priceDelta !== null,
          };
        }),
      })),
    };
  }).filter(Boolean);
}

function publicMenuItem(item, includeDetail = false, language = "he") {
  const base = {
    menuItemId: item.id,
    name: item.name,
    guestName: menuDisplayName(item.name, item.localizedNames, language),
    localizedNames: sanitizeLocalizedNames(item.localizedNames),
    categoryId: item.categoryId,
    categoryName: item.categoryName,
    price: item.price,
    currency: item.currency,
    imageUrl: /^https:\/\//i.test(String(item.imageUrl ?? "")) ? String(item.imageUrl).trim() : "",
    available: item.available,
    dietaryTags: item.dietaryTags,
    flavorTags: item.flavorTags,
    recommendationTags: item.recommendationTags,
    spiceLevel: item.spiceLevel,
    quickPreparation: item.quickPreparation,
    preparationTimeMin: item.preparationTimeMin,
    preparationTimeMax: item.preparationTimeMax,
    additionalDelayMinutes: item.additionalDelayMinutes,
  };
  if (!includeDetail) return base;
  return {
    ...base,
    aliases: item.aliases,
    description: item.description,
    ingredients: item.ingredients,
    ingredientDataStatus: item.ingredientDataStatus,
    allergens: item.allergens,
    mayContain: item.mayContain,
    allergenDataStatus: item.allergenDataStatus,
    portionDescription: item.portionDescription,
    servesPeople: item.servesPeople,
    modifierGroups: item.modifierGroups,
  };
}

function menuEvidence(item, detail = false) {
  return {
    evidenceId: evidenceId(detail ? "menu-detail" : "menu", item.id),
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: `menuItems/${item.id}`,
    label: item.name || `Menu item ${item.id}`,
    fieldPaths: detail
      ? ["name", "price", "currency", "availability", "description", "ingredients", "allergens", "mayContain", "dietaryTags", "spiceLevel", "preparationTime", "modifierGroups"]
      : ["name", "price", "currency", "availability", "dietaryTags", "spiceLevel", "preparationTime"],
    facts: {
      requiredGroups: detail && item.available ? item.modifierGroups.filter(group => group.required || group.minSelections > 0) : [],
      prices: [item.price, ...item.modifierGroups.flatMap((group) => group.options.map((option) => option.priceDelta))]
        .filter((value) => Number.isFinite(value)),
      name: item.name,
      localizedNames: sanitizeLocalizedNames(item.localizedNames),
      categoryName: item.categoryName,
      courseType: item.courseType,
      portionDescription: item.portionDescription,
      description: detail ? String(item.description ?? "") : "",
      currency: item.currency,
      available: item.available,
      ingredients: item.ingredients,
      dietaryTags: item.dietaryTags,
      allergens: item.allergens,
      mayContain: item.mayContain,
      ingredientDataStatus: item.ingredientDataStatus,
      allergenDataStatus: item.allergenDataStatus,
      preparationTimeMin: item.preparationTimeMin,
      preparationTimeMax: item.preparationTimeMax,
      additionalDelayMinutes: item.additionalDelayMinutes,
      minuteValues: [
        finiteNumber(item.preparationTimeMin),
        finiteNumber(item.preparationTimeMax),
        finiteNumber(item.additionalDelayMinutes),
        finiteNumber(Number(item.preparationTimeMin) + Number(item.additionalDelayMinutes)),
        finiteNumber(Number(item.preparationTimeMax) + Number(item.additionalDelayMinutes)),
      ].filter((value) => value !== null),
      menuItemId: item.id,
    },
  };
}

function operationsEvidence(context) {
  const wait = finiteNumber(context.branch.estimatedWaitMinutes);
  return {
    evidenceId: "operations:current",
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: `branches/${context.branch.id}`,
    label: `${context.branch.name || context.branch.id} operations`,
    fieldPaths: ["restaurant.active", "restaurant.orderingEnabled", "branch.active", "branch.orderingEnabled", "branch.kitchenStatus", "branch.estimatedWaitMinutes", "branch.weeklyHours", "branch.timezone", "table.active"],
    facts: { minuteValues: wait === null ? [] : [wait] },
  };
}

function restaurantProfileEvidence(context) {
  return {
    evidenceId: "restaurant:profile",
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: `restaurants/${context.restaurant.id}`,
    label: context.restaurant.name || "Restaurant profile",
    fieldPaths: ["name", "restaurantInfo", "conceptDescription", "cuisineTypes", "serviceStyle", "priceLevel", "targetAudience", "atmosphereTags", "supportedLanguages", "currency"],
    facts: {},
  };
}

function orderEvidence(context) {
  return {
    evidenceId: "order:current",
    trust: "CANONICAL",
    source: "FIRESTORE",
    sourceId: context.orderDraft?.id ? `orderDrafts/${context.orderDraft.id}` : "orderDrafts/none",
    label: "Current order draft",
    fieldPaths: ["status", "items", "subtotal", "guestNotes", "currency"],
    facts: {
      prices: context.orderDraft
        ? [context.orderDraft.subtotal, ...asArray(context.orderDraft.items).flatMap((line) => [line.unitPrice, line.lineTotal])]
          .map((value) => finiteNumber(value))
          .filter((value) => value !== null)
        : [],
    },
  };
}

function sessionEvidence(context) {
  return {
    evidenceId: "session:memory",
    trust: "SESSION",
    source: "SESSION",
    sourceId: `conversationSessions/${context.session.id}`,
    label: "Conversation memory",
    fieldPaths: ["summary", "conversationFocus", "recentMessages", "internalNotes"],
    facts: {},
  };
}

async function firestoreKnowledgeSearch(db, context, args) {
  const snap = await db.collection("restaurantKnowledge").where("restaurantId", "==", context.restaurant.id).get();
  const kind = args.kind ? String(args.kind) : null;
  const language = args.language ? String(args.language) : null;
  const rank = (rows, { kindFilter = null, languageFilter = null } = {}) => rows
    .filter((row) => row.active !== false)
    .filter((row) => !row.branchId || row.branchId === context.branch.id)
    .filter((row) => !kindFilter || row.kind === kindFilter)
    .filter((row) => !languageFilter || row.language === languageFilter)
    .map((row) => ({
      row,
      score: scoreText(args.query, `${row.title ?? ""} ${row.content ?? ""} ${compactStrings(row.tags).join(" ")}`),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, clampInt(args.maxResults, 1, 8, 5));

  const allRows = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
  const scoped = rank(allRows, { kindFilter: kind, languageFilter: language });
  // Models often guess kind=FAQ/DISH_STORY incorrectly. If that filter blanks the
  // result set, retry without kind/language so distinctive guest stories still hit.
  if (scoped.length || (!kind && !language)) return scoped;
  return rank(allRows);
}

export { firestoreKnowledgeSearch, scoreText };


function vectorFilter(context) {
  return {
    type: "and",
    filters: [
      { type: "eq", key: "restaurantId", value: context.restaurant.id },
      { type: "eq", key: "branchId", value: context.branch.id },
    ],
  };
}

async function vectorKnowledgeSearch(context, args, apiKey) {
  const vectorStoreId = context.aiConfig?.vectorStoreId;
  if (!apiKey || !vectorStoreId) return [];
  const body = await searchVectorStore(apiKey, vectorStoreId, {
    query: String(args.query ?? ""),
    max_num_results: clampInt(args.maxResults, 1, 8, 5),
    filters: vectorFilter(context),
  });
  return asArray(body?.data).map((row, index) => {
    const content = asArray(row.content).filter((part) => part?.type === "text").map((part) => String(part.text ?? "")).join("\n").trim();
    return {
      id: String(row.file_id ?? row.id ?? `vector_${index}`),
      filename: String(row.filename ?? "Knowledge snapshot"),
      score: Number(row.score ?? 0),
      content: content.slice(0, 4000),
      attributes: row.attributes && typeof row.attributes === "object" ? row.attributes : {},
    };
  }).filter((row) => row.content);
}

export const AGENT_TOOL_DEFINITIONS = [
  {
    type: "function",
    name: "search_menu",
    description: "Search the restaurant's canonical current menu. Use before answering menu, recommendation, price, availability, dietary, allergen, spice, preparation-time, or ordering questions. For broad category questions (fish/pasta/meat/dessert etc.) pass the guest's wording as query and list the returned matches.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string" },
        categoryId: { type: ["string", "null"] },
        dietaryTags: { type: "array", items: { type: "string" } },
        excludeAllergens: { type: "array", items: { type: "string" } },
        spiceLevels: { type: "array", items: { type: "string", enum: ["NONE", "MILD", "MEDIUM", "HOT", "VERY_HOT"] } },
        maxPrice: { type: ["number", "null"] },
        quickOnly: { type: "boolean" },
        maxResults: { type: "integer", minimum: 1, maximum: 8 },
      },
      required: ["query", "categoryId", "dietaryTags", "excludeAllergens", "spiceLevels", "maxPrice", "quickOnly", "maxResults"],
    },
  },
  {
    type: "function",
    name: "get_menu_item",
    description: "Fetch one menu item by immutable menuItemId with canonical ingredients, allergens, may-contain data, price, branch availability, preparation time, and modifier IDs. Use before any ADD_ITEM action and before exact safety/allergen claims.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: { menuItemId: { type: "string" } },
      required: ["menuItemId"],
    },
  },
  {
    type: "function",
    name: "get_order_draft",
    description: "Fetch the current canonical order draft including immutable lineIds. Required before removing/changing lines or answering what is currently ordered.",
    strict: true,
    parameters: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    type: "function",
    name: "get_restaurant_profile",
    description: "Fetch canonical restaurant profile facts including Wi-Fi, toilets, opening hours, kosher status, parking, concept, cuisine, service style, atmosphere, supported languages and currency. Use before factual questions about what kind of restaurant this is.",
    strict: true,
    parameters: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    type: "function",
    name: "get_restaurant_operations",
    description: "Fetch canonical current restaurant/branch/table ordering state, kitchen status, estimated wait, timezone and configured weekly hours. Use before claims about whether ordering is open, current wait, or opening hours/operations.",
    strict: true,
    parameters: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    type: "function",
    name: "get_conversation_memory",
    description: "Fetch structured current-table conversation memory. Use to answer what the guest previously said, preferences, allergies, dietary needs, budget or special requests.",
    strict: true,
    parameters: { type: "object", additionalProperties: false, properties: {}, required: [] },
  },
  {
    type: "function",
    name: "search_knowledge",
    description: "Search advisory restaurant knowledge such as FAQ, policy, dish stories, house secrets, and service guidance. Leave kind and language null unless you are certain. Do not invent restaurant stories from menu names. This source is NOT authoritative for price, availability, modifiers, allergens or operational order facts; use canonical menu/operations tools for those.",
    strict: true,
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: { type: "string" },
        kind: { type: ["string", "null"], enum: ["FAQ", "POLICY", "DISH_STORY", "SERVICE_GUIDE", "GENERAL", null] },
        language: { type: ["string", "null"] },
        maxResults: { type: "integer", minimum: 1, maximum: 8 },
      },
      required: ["query", "kind", "language", "maxResults"],
    },
  },
];

export function createAgentToolRuntime(db, context, { apiKey = "" } = {}) {
  const evidence = new Map();
  const initialSessionEvidence = sessionEvidence(context);
  evidence.set(initialSessionEvidence.evidenceId, initialSessionEvidence);
  let catalogPromise = null;
  let menuCatalogCacheMeta = null;
  const getCatalog = () => {
    if (!catalogPromise) {
      catalogPromise = getCachedMenuCatalog(db, context, () => loadCatalog(db, context))
        .then(({ catalog, meta }) => {
          menuCatalogCacheMeta = meta;
          return catalog;
        });
    }
    return catalogPromise;
  };
  const register = (entry) => {
    evidence.set(entry.evidenceId, entry);
    const { facts: _facts, ...publicEvidence } = entry;
    return publicEvidence;
  };

  const orderStatusEnabled = Boolean(guestOrderStatusScope(context));
  const definitions = orderStatusEnabled ? [...AGENT_TOOL_DEFINITIONS, ORDER_STATUS_TOOL_DEFINITION] : AGENT_TOOL_DEFINITIONS;
  let orderStatusPromise = null;

  async function execute(name, args = {}) {
    if (name === ORDER_STATUS_TOOL && orderStatusEnabled) {
      orderStatusPromise ??= readOrderStatusForAgent(context, (scope) => loadGuestOrderStatus(db, scope), getCatalog)
        .then(({ result, evidence: entry }) => {
          register(entry);
          return result;
        });
      return orderStatusPromise;
    }

    if (name === "search_menu") {
      const catalog = await getCatalog();
      const dietary = compactStrings(args.dietaryTags).map(normalize);
      const excluded = compactStrings(args.excludeAllergens).map(normalize);
      const spice = new Set(compactStrings(args.spiceLevels));
      const query = String(args.query ?? "");
      const filteredCatalog = catalog
        .filter((item) => item.available)
        .filter((item) => !args.categoryId || item.categoryId === args.categoryId)
        .filter((item) => !dietary.length || dietary.every((tag) => item.dietaryTags.map(normalize).includes(tag)))
        .filter((item) => !excluded.length || (item.allergenDataStatus === "VERIFIED"
          && excluded.every((allergen) => ![...item.allergens, ...item.mayContain].map(normalize)
            .some((candidate) => candidate.includes(allergen) || allergen.includes(candidate)))))
        .filter((item) => !spice.size || spice.has(item.spiceLevel))
        .filter((item) => args.maxPrice == null || Number(item.price) <= Number(args.maxPrice))
        .filter((item) => !args.quickOnly || item.quickPreparation);
      const results = rankMenuItems(query, filteredCatalog, {
        maxResults: clampInt(args.maxResults, 1, 8, 5),
      });
      return {
        trust: "CANONICAL",
        results: results.map(({ item }) => {
          const ev = menuEvidence(item, false);
          return { ...publicMenuItem(item, false, guestLanguageCode(context)), evidenceId: register(ev).evidenceId };
        }),
      };
    }

    if (name === "get_menu_item") {
      const catalog = await getCatalog();
      const requestedId = String(args.menuItemId ?? "");
      const item = catalog.find((candidate) => candidate.id === requestedId);
      // `available` is the branch catalog flag from loadCatalog: active menu for this
      // branch, active category, item availability, and branch-setting availability.
      // search_menu uses the same flag. An id alone never widens the catalog.
      if (!item || item.restaurantId !== context.restaurant.id || item.available !== true) {
        return { found: false, trust: "CANONICAL", menuItemId: requestedId };
      }
      const ev = menuEvidence(item, true);
      return { found: true, trust: "CANONICAL", item: publicMenuItem(item, true, guestLanguageCode(context)), evidenceId: register(ev).evidenceId };
    }

    // Live Voice coalesced retrieval: one callable round-trip returns ranked hits
    // plus full canonical detail for each hit (same evidence as search + get_menu_item).
    if (name === "search_menu_with_details") {
      const maxResults = clampInt(args.maxResults, 1, 5, 3);
      const search = await execute("search_menu", {
        ...DEFAULT_SEARCH_MENU_ARGS,
        query: String(args.query ?? ""),
        dietaryTags: args.dietaryTags,
        excludeAllergens: args.excludeAllergens,
        maxResults,
      });
      const details = [];
      for (const row of asArray(search.results)) {
        const detail = await execute("get_menu_item", { menuItemId: String(row.menuItemId ?? "") });
        if (detail.found === true && detail.item) {
          details.push({ ...detail.item, evidenceId: detail.evidenceId });
        }
      }
      return {
        trust: "CANONICAL",
        results: search.results,
        details,
      };
    }

    if (name === "get_order_draft") {
      const ev = orderEvidence(context);
      const status = String(context.orderDraft?.status ?? "");
      const closedTicket = Boolean(context.orderDraft) && status !== "DRAFT";
      const catalog = await getCatalog();
      const language = guestLanguageCode(context);
      const catalogById = new Map(catalog.map((item) => [item.id, item]));
      const stationByItem = new Map(catalog.map((item) => [item.id, String(item.preparationStationName ?? "")]));
      return {
        trust: "CANONICAL",
        order: context.orderDraft ? {
          orderId: context.orderDraft.id,
          status: context.orderDraft.status,
          currency: context.orderDraft.currency,
          ...(closedTicket ? {
            visitStillOpen: true,
            instruction: "This ticket is no longer a draft. The table visit is still open. A confirmed add_order_item starts a new ticket on this same visit and leaves this ticket unchanged.",
          } : {}),
          items: asArray(context.orderDraft.items).map((line) => {
            const dish = catalogById.get(String(line.menuItemId ?? ""));
            return {
              lineId: String(line.lineId ?? ""),
              menuItemId: String(line.menuItemId ?? ""),
              name: String(line.name ?? ""),
              guestName: menuDisplayName(dish?.name || line.name, dish?.localizedNames, language),
              quantity: Number(line.quantity ?? 0),
              ...(line.drinkTiming ? { drinkTiming: line.drinkTiming } : {}),
              ...(line.serviceOrderId ? { serviceOrderId: line.serviceOrderId } : {}),
              unitPrice: Number(line.unitPrice ?? 0),
              modifiers: asArray(line.modifiers),
              specialInstructions: String(line.specialInstructions ?? ""),
              lineTotal: Number(line.lineTotal ?? 0),
              stationName: stationByItem.get(String(line.menuItemId ?? "")) || "",
            };
          }),
          instruction: "Each line has stationName, the preparation station that receives it. Name that station when asking to send the order. A bar station is not the kitchen.",
          subtotal: Number(context.orderDraft.subtotal ?? 0),
          guestNotes: String(context.orderDraft.guestNotes ?? ""),
        } : null,
        evidenceId: register(ev).evidenceId,
      };
    }

    if (name === "get_restaurant_profile") {
      const ev = restaurantProfileEvidence(context);
      return {
        trust: "CANONICAL",
        restaurant: {
          restaurantId: context.restaurant.id,
          name: context.restaurant.name,
          restaurantInfo: Object.fromEntries(["wifi", "toilets", "openingHours", "kosher", "parking"]
            .filter(field => typeof context.restaurant.restaurantInfo?.[field] === "string")
            .map(field => [field, context.restaurant.restaurantInfo[field]])),
          conceptDescription: context.restaurant.conceptDescription,
          cuisineTypes: context.restaurant.cuisineTypes,
          serviceStyle: context.restaurant.serviceStyle,
          priceLevel: context.restaurant.priceLevel,
          targetAudience: context.restaurant.targetAudience,
          atmosphereTags: context.restaurant.atmosphereTags,
          supportedLanguages: context.restaurant.supportedLanguages,
          currency: context.restaurant.currency,
        },
        evidenceId: register(ev).evidenceId,
      };
    }

    if (name === "get_restaurant_operations") {
      const ev = operationsEvidence(context);
      return {
        trust: "CANONICAL",
        restaurant: { active: context.restaurant.active, orderingEnabled: context.restaurant.orderingEnabled },
        branch: {
          active: context.branch.active, orderingEnabled: context.branch.orderingEnabled,
          kitchenStatus: context.branch.kitchenStatus, estimatedWaitMinutes: context.branch.estimatedWaitMinutes,
          timezone: context.branch.timezone, weeklyHours: context.branch.weeklyHours,
        },
        table: { active: context.table.active },
        evidenceId: register(ev).evidenceId,
      };
    }

    if (name === "get_conversation_memory") {
      const ev = sessionEvidence(context);
      return {
        trust: "SESSION",
        summary: context.session.summary,
        conversationFocus: context.session.conversationFocus ?? null,
        recentMessages: asArray(context.recentMessages).slice(-20).map((message) => ({
          id: message.id, role: message.role, source: message.source, content: message.content,
        })),
        internalManagerInstructions: asArray(context.internalNotes).slice(-20).map((note) => ({ id: note.id, content: note.content })),
        evidenceId: register(ev).evidenceId,
      };
    }

    if (name === "search_knowledge") {
      const mode = context.aiConfig?.knowledgeMode ?? "FIRESTORE";
      const rows = [];
      if (mode !== "OPENAI_VECTOR") {
        const firestoreRows = await firestoreKnowledgeSearch(db, context, args);
        for (const { row, score } of firestoreRows) {
          const ev = {
            evidenceId: evidenceId("kb", row.id), trust: "ADVISORY", source: "FIRESTORE_KB",
            sourceId: `restaurantKnowledge/${row.id}`, label: String(row.title ?? "Restaurant knowledge"),
            fieldPaths: ["title", "content", "tags", "kind", "language"], facts: {},
          };
          rows.push({
            evidenceId: register(ev).evidenceId,
            source: "FIRESTORE_KB",
            title: String(row.title ?? ""), content: String(row.content ?? "").slice(0, 4000),
            kind: String(row.kind ?? "GENERAL"), language: String(row.language ?? ""), score,
          });
        }
      }
      if (mode !== "FIRESTORE" && context.aiConfig?.vectorStoreId) {
        const vectorRows = await vectorKnowledgeSearch(context, args, apiKey);
        for (const row of vectorRows) {
          const ev = {
            evidenceId: evidenceId("vector", `${row.id}:${Math.round(row.score * 1000)}`), trust: "ADVISORY", source: "OPENAI_VECTOR",
            sourceId: `vectorStore/${context.aiConfig.vectorStoreId}/file/${row.id}`, label: row.filename,
            fieldPaths: ["semantic_chunk"], facts: {},
          };
          rows.push({
            evidenceId: register(ev).evidenceId,
            source: "OPENAI_VECTOR", title: row.filename, content: row.content,
            kind: "VECTOR_CHUNK", language: String(row.attributes?.language ?? ""), score: row.score,
          });
        }
      }
      rows.sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0));
      return { trust: "ADVISORY", results: rows.slice(0, clampInt(args.maxResults, 1, 8, 5)) };
    }

    // Never turn a model-side tool-name hallucination into a conversation-level
    // human handoff. Gemini occasionally guesses mutation-style tool names such
    // as add_item/add_item_to_order even though mutations are deliberately only
    // represented in the final AgentTurnResult.actions array. Return a structured
    // correction so the model can recover on its next tool round.
    return {
      ok: false,
      errorCode: "UNKNOWN_TOOL",
      requestedTool: String(name ?? "").slice(0, 100),
      allowedTools: definitions.map((definition) => definition.name),
      instruction: "Only the listed retrieval tools exist. Never call mutation tools. Put order mutations in the final AgentTurnResult.actions array after canonical retrieval and explicit guest authorization.",
    };
  }

  return {
    definitions,
    execute,
    evidence,
    async warmMenuCatalog() {
      await getCatalog();
      return menuCatalogCacheMeta;
    },
    async prefetchMenuDiscovery(context) {
      if (orderStatusEnabled) {
        const statusQuery = String(latestAnchorMessage(context)?.content ?? "").trim();
        const cartEmpty = !asArray(context.orderDraft?.items).some((line) => Number(line?.quantity ?? 0) > 0);
        const explicit = isOrderStatusRequest(statusQuery);
        if ((explicit || (cartEmpty && isSubmittedOrderReview(statusQuery)))
          && !isSafetyCriticalRequest(statusQuery) && !isPendingOrderSubmit(context, statusQuery)) {
          const status = await execute(ORDER_STATUS_TOOL, {});
          if (explicit || hasSubmittedDishes(status)) return { kind: ORDER_STATUS_PREFETCH, ...status };
          // Nothing was sent, so the ordinary cart review answers this turn.
          evidence.delete(status.evidenceId);
          orderStatusPromise = null;
        }
      }
      const modifierPrefetch = await prefetchModifierFollowUp(context, { execute, getCatalog });
      if (modifierPrefetch) return modifierPrefetch;
      const disambiguationPrefetch = await prefetchOrderDisambiguation(context, { execute, getCatalog });
      if (disambiguationPrefetch) return disambiguationPrefetch;
      const referencePrefetch = await prefetchConversationReference(context, { execute, getCatalog });
      if (referencePrefetch) return referencePrefetch;
      const anchor = latestAnchorMessage(context);
      const query = String(anchor?.content ?? "").trim();
      if (
        isOrderReviewRequest(query)
        || isKitchenSendRequest(query)
        || isDuplicateQuantityComplaint(query)
        || isPendingOrderSubmit(context, query)
      ) {
        const orderDraft = await execute("get_order_draft", {});
        return { kind: "ORDER_DRAFT_PREFETCHED", ...orderDraft };
      }
      if (isOperationsRequest(query)) {
        const operations = await execute("get_restaurant_operations", {});
        return { kind: "OPERATIONS_PREFETCHED", ...operations };
      }
      if (isRestaurantProfileRequest(query)) {
        const profile = await execute("get_restaurant_profile", {});
        return { kind: "RESTAURANT_PROFILE_PREFETCHED", ...profile };
      }
      if (isAdvisoryKnowledgeQuestion(query)) {
        const knowledge = await execute("search_knowledge", {
          query,
          kind: null,
          language: null,
          maxResults: 5,
        });
        if (asArray(knowledge?.results).length) {
          return { kind: "KNOWLEDGE_PREFETCHED", ...knowledge };
        }
        return null;
      }
      if (!isMenuDiscoveryQuestion(query)) return null;
      const menuMatches = await execute("search_menu", {
        ...DEFAULT_SEARCH_MENU_ARGS,
        query: recommendationSearchQuery(query),
        maxResults: 8,
      });
      return { kind: "MENU_DISCOVERY_PREFETCHED", ...menuMatches };
    },
    publicEvidence(ids) {
      return [...new Set(asArray(ids).map(String))]
        .map((id) => evidence.get(id))
        .filter(Boolean)
        .map(({ facts, ...entry }) => {
          if (!context.guestMenuAssistant || !facts?.requiredGroups?.length) return entry;
          const language = guestLanguageCode(context);
          return {
            ...entry,
            requiredChoices: facts.requiredGroups.map(group => group.options
              .filter(option => option.available && option.id && option.name)
              .map(option => menuDisplayName(option.name, option.localizedNames, language))),
          };
        });
    },
    internalEvidence(ids) {
      return [...new Set(asArray(ids).map(String))].map((id) => evidence.get(id)).filter(Boolean);
    },
    menuCatalogCacheMeta() {
      return menuCatalogCacheMeta;
    },
  };
}

/** Prefetch the process-local menu catalog so the first Live tool call is a HIT. */
export async function warmMenuCatalogForContext(db, context, options = {}) {
  const runtime = createAgentToolRuntime(db, context, options);
  return runtime.warmMenuCatalog();
}
