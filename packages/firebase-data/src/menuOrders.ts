import {
  Timestamp,
  addDoc,
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { normalizeRasterImageUrl } from "./rasterImage";
import {
  canTransitionOrder,
  type ConversationSession,
  type ConversationSummary,
  type Menu,
  type MenuCategory,
  type MenuItem,
  type MenuItemBranchSetting,
  type ModifierGroup,
  type OrderDraft,
  type OrderDraftStatus,
  type OrderLineItem,
} from "./types";
import { normalizeGuestLanguageCode, sanitizeLocalizedNames } from "./languages";

function iso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  return typeof value === "string" ? value : "";
}

const strings = (value: unknown): string[] => Array.isArray(value) ? value.map(String) : [];

function mapMenu(id: string, data: Record<string, unknown>): Menu {
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    name: String(data.name ?? ""),
    currency: String(data.currency ?? "ILS"),
    language: String(data.language ?? "he"),
    branchIds: strings(data.branchIds),
    version: Number(data.version ?? 1),
    isDefault: data.isDefault === true,
    active: data.active !== false,
  };
}

function mapCategory(id: string, data: Record<string, unknown>): MenuCategory {
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    menuId: String(data.menuId ?? ""),
    name: String(data.name ?? ""),
    sortOrder: Number(data.sortOrder ?? 0),
    parentCategoryId: String(data.parentCategoryId ?? "").trim() || null,
    active: data.active !== false,
  };
}

function mapItem(id: string, data: Record<string, unknown>): MenuItem {
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    menuId: String(data.menuId ?? ""),
    categoryId: String(data.categoryId ?? ""),
    name: String(data.name ?? ""),
    aliases: strings(data.aliases),
    localizedNames: sanitizeLocalizedNames(data.localizedNames),
    description: String(data.description ?? ""),
    price: Number(data.price ?? 0),
    currency: String(data.currency ?? "ILS"),
    imageUrl: String(data.imageUrl ?? ""),
    ingredients: strings(data.ingredients),
    ingredientDataStatus: (["UNKNOWN", "PARTIAL", "VERIFIED"] as const).includes(data.ingredientDataStatus as MenuItem["ingredientDataStatus"])
      ? data.ingredientDataStatus as MenuItem["ingredientDataStatus"] : "UNKNOWN",
    allergens: strings(data.allergens),
    mayContain: strings(data.mayContain),
    allergenDataStatus: (["UNKNOWN", "PARTIAL", "VERIFIED"] as const).includes(data.allergenDataStatus as MenuItem["allergenDataStatus"])
      ? data.allergenDataStatus as MenuItem["allergenDataStatus"] : "UNKNOWN",
    dietaryTags: strings(data.dietaryTags),
    flavorTags: strings(data.flavorTags),
    recommendationTags: strings(data.recommendationTags),
    pairingItemIds: strings(data.pairingItemIds),
    spiceLevel: (data.spiceLevel as MenuItem["spiceLevel"]) ?? "NONE",
    portionDescription: String(data.portionDescription ?? ""),
    isAlcohol: data.isAlcohol === true || data.alcoholic === true || data.alcohol === true,
    servesPeople: Number(data.servesPeople ?? 1),
    preparationTimeMin: Number(data.preparationTimeMin ?? 0),
    preparationTimeMax: Number(data.preparationTimeMax ?? 0),
    kitchenStation: String(data.kitchenStation ?? ""),
    preparationStationId: typeof data.preparationStationId === "string" ? data.preparationStationId : null,
    branchId: typeof data.branchId === "string" ? data.branchId : null,
    courseType: String(data.courseType ?? ""),
    quickPreparation: data.quickPreparation === true,
    available: data.available !== false,

  };
}

function mapModifier(id: string, data: Record<string, unknown>): ModifierGroup {
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    menuItemId: String(data.menuItemId ?? ""),
    name: String(data.name ?? ""),
    required: data.required === true,
    minSelections: Number(data.minSelections ?? 0),
    maxSelections: Number(data.maxSelections ?? 1),
    options: Array.isArray(data.options) ? data.options as ModifierGroup["options"] : [],
  };
}

function mapBranchSetting(id: string, data: Record<string, unknown>): MenuItemBranchSetting {
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    branchId: String(data.branchId ?? ""),
    menuItemId: String(data.menuItemId ?? ""),
    available: data.available !== false,
    preparationTimeMin: Math.max(0, Number(data.preparationTimeMin ?? 0)),
    preparationTimeMax: Math.max(0, Number(data.preparationTimeMax ?? 0)),
    additionalDelayMinutes: Math.max(0, Number(data.additionalDelayMinutes ?? 0)),
  };
}

function mapOrder(id: string, data: Record<string, unknown>): OrderDraft {
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    branchId: String(data.branchId ?? ""),
    tableId: String(data.tableId ?? ""),
    tableLabel: String(data.tableLabel ?? data.tableId ?? ""),
    conversationSessionId: data.conversationSessionId ? String(data.conversationSessionId) : null,
    status: (data.status as OrderDraftStatus) ?? "DRAFT",
    currency: String(data.currency ?? "ILS"),
    items: Array.isArray(data.items) ? data.items.map((raw, index) => {
      const line = (raw ?? {}) as Partial<OrderLineItem>;
      return {
        lineId: String(line.lineId ?? `legacy-${index}`),
        menuItemId: String(line.menuItemId ?? ""),
        name: String(line.name ?? ""),
        quantity: Math.max(0, Number(line.quantity ?? 0)),
        unitPrice: Number(line.unitPrice ?? 0),
        modifiers: Array.isArray(line.modifiers) ? line.modifiers : [],
        specialInstructions: String(line.specialInstructions ?? ""),
        lineTotal: Number(line.lineTotal ?? 0),
      };
    }) : [],
    subtotal: Number(data.subtotal ?? 0),
    guestNotes: String(data.guestNotes ?? ""),
    guestConfirmed: data.guestConfirmed === true,
    confirmedAt: data.confirmedAt ? iso(data.confirmedAt) : null,
    statusUpdatedAt: iso(data.statusUpdatedAt ?? data.updatedAt),
    lastTransitionId: String(data.lastTransitionId ?? ""),
    createdAt: iso(data.createdAt),
    updatedAt: iso(data.updatedAt),

  };
}

export function subscribeMenuData(
  db: Firestore,
  restaurantId: string,
  onChange: (data: {
    menus: Menu[];
    categories: MenuCategory[];
    items: MenuItem[];
    modifiers: ModifierGroup[];
    branchSettings: MenuItemBranchSetting[];
  }) => void,
  onError?: (error: Error) => void,
  branchId?: string,
  onLive?: (live: boolean) => void,
): Unsubscribe {
  let menus: Menu[] = [];
  let categories: MenuCategory[] = [];
  let items: MenuItem[] = [];
  let modifiers: ModifierGroup[] = [];
  let branchSettings: MenuItemBranchSetting[] = [];
  const current = new Set<string>();
  const mark = (key: string, meta: { fromCache: boolean; hasPendingWrites: boolean }) => {
    if (meta.fromCache || meta.hasPendingWrites) current.delete(key);
    else current.add(key);
    onLive?.(current.size === 5);
  };
  const emit = () => {
    if (!onLive || current.size === 5) onChange({ menus, categories, items, modifiers, branchSettings });
  };
  const watch = <T>(
    name: string,
    map: (id: string, data: Record<string, unknown>) => T,
    set: (rows: T[]) => void,
  ) => onSnapshot(
    query(collection(db, name), where("restaurantId", "==", restaurantId)),
    { includeMetadataChanges: Boolean(onLive) },
    (snap) => {
      mark(name, snap.metadata);
      set(snap.docs.map((row) => map(row.id, row.data())));
      emit();
    },
    (error) => onError?.(error),
  );
  const branchSettingsSource = branchId
    ? query(
      collection(db, "menuItemBranchSettings"),
      where("restaurantId", "==", restaurantId),
      where("branchId", "==", branchId),
    )
    : query(collection(db, "menuItemBranchSettings"), where("restaurantId", "==", restaurantId));
  const unsubs = [
    watch("menus", mapMenu, (rows) => { menus = rows; }),
    watch("menuCategories", mapCategory, (rows) => { categories = rows; }),
    watch("menuItems", mapItem, (rows) => { items = rows; }),
    watch("modifierGroups", mapModifier, (rows) => { modifiers = rows; }),
    onSnapshot(
      branchSettingsSource,
      { includeMetadataChanges: Boolean(onLive) },
      (snap) => {
        mark("branchSettings", snap.metadata);
        branchSettings = snap.docs.map((row) => mapBranchSetting(row.id, row.data()));
        emit();
      },
      (error) => onError?.(error),
    ),
  ];
  return () => unsubs.forEach((unsub) => unsub());
}

export function subscribeOrderDrafts(
  db: Firestore,
  restaurantId: string,
  onChange: (rows: OrderDraft[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "orderDrafts"), where("restaurantId", "==", restaurantId)),
    (snap) => onChange(snap.docs.map((row) => mapOrder(row.id, row.data())).sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
    (error) => onError?.(error),
  );
}

export function subscribeBranchOrderDrafts(
  db: Firestore,
  restaurantId: string,
  branchId: string,
  onChange: (rows: OrderDraft[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(db, "orderDrafts"),
      where("restaurantId", "==", restaurantId),
      where("branchId", "==", branchId),
    ),
    (snap) => onChange(snap.docs.map((row) => mapOrder(row.id, row.data())).sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
    (error) => onError?.(error),
  );
}

export function subscribeOrderDraft(
  db: Firestore,
  orderId: string,
  onChange: (order: OrderDraft | null) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, "orderDrafts", orderId),
    (snap) => onChange(snap.exists() ? mapOrder(snap.id, snap.data()) : null),
    (error) => onError?.(error),
  );
}

export async function createMenu(db: Firestore, input: Omit<Menu, "id" | "version" | "active">): Promise<string> {
  const ref = await addDoc(collection(db, "menus"), {
    ...input,
    version: 1,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function createMenuCategory(db: Firestore, input: Omit<MenuCategory, "id" | "active">): Promise<string> {
  const ref = await addDoc(collection(db, "menuCategories"), {
    ...input,
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function setMenuActive(db: Firestore, menuId: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, "menus", menuId), { active, updatedAt: serverTimestamp() });
}

export async function setMenuCategoryActive(db: Firestore, categoryId: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, "menuCategories", categoryId), { active, updatedAt: serverTimestamp() });
}

export function normalizeMenuItemImageUrl(value: unknown): string {
  return normalizeRasterImageUrl(value);
}

export async function setMenuItemAlcohol(db: Firestore, id: string, isAlcohol: boolean) {
  await updateDoc(doc(db, "menuItems", id), {
    isAlcohol, updatedAt: serverTimestamp(),
  });
}

type DishDetails = Pick<MenuItem, "categoryId" | "price" | "allergens" | "mayContain" | "dietaryTags" | "courseType"
  | "aliases" | "ingredients" | "flavorTags" | "recommendationTags" | "spiceLevel" | "portionDescription"
  | "servesPeople" | "preparationTimeMin" | "preparationTimeMax" | "quickPreparation">;

function validateDish(input: DishDetails) {
  if (!Number.isFinite(input.price) || input.price < 0 || Number(input.price.toFixed(2)) !== input.price) {
    throw new Error("Price must be non-negative and use at most two decimal places.");
  }
  if (input.servesPeople < 1) throw new Error("Serves people must be at least 1.");
  if (input.preparationTimeMin < 0 || input.preparationTimeMax < input.preparationTimeMin) {
    throw new Error("Maximum preparation time must be greater than or equal to the minimum.");
  }
}

export async function updateMenuItemDetails(db: Firestore, itemId: string, input: DishDetails) {
  validateDish(input);
  await updateDoc(doc(db, "menuItems", itemId), { ...input, updatedAt: serverTimestamp() });
}

export async function createMenuItem(db: Firestore, input: Omit<MenuItem, "id">): Promise<string> {
  validateDish(input);
  const imageUrl = normalizeMenuItemImageUrl(input.imageUrl);
  const ref = await addDoc(collection(db, "menuItems"), {
    ...input,
    imageUrl,
    localizedNames: sanitizeLocalizedNames(input.localizedNames),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

type ModifierDetails = Pick<ModifierGroup, "name" | "required" | "minSelections" | "maxSelections" | "options">;

function validateModifierGroup(input: ModifierDetails) {
  if (!input.name.trim()) throw new Error("Modifier group name is required.");
  if (!input.options.length) throw new Error("A modifier group needs at least one option.");
  if (!Number.isInteger(input.minSelections) || !Number.isInteger(input.maxSelections) || input.maxSelections < 1)
    throw new Error("Selection limits must be whole numbers and allow at least one option.");
  if (input.options.some(option => !Number.isFinite(option.priceDelta) || option.priceDelta < 0
    || Number(option.priceDelta.toFixed(2)) !== option.priceDelta))
    throw new Error("Option prices must be non-negative and use at most two decimal places.");
  if (input.minSelections < 0 || input.maxSelections < input.minSelections) {
    throw new Error("Maximum selections must be greater than or equal to minimum selections.");
  }
  if (input.required && input.minSelections < 1) {
    throw new Error("Required modifier groups must require at least one selection.");
  }
  if (input.maxSelections > input.options.length) {
    throw new Error("Maximum selections cannot exceed the number of options.");
  }
  if (input.options.some((option) => !option.name.trim())) {
    throw new Error("Modifier option names cannot be empty.");
  }
}

export async function updateModifierGroup(db: Firestore, groupId: string, input: ModifierDetails) {
  validateModifierGroup(input);
  await updateDoc(doc(db, "modifierGroups", groupId), { ...input, updatedAt: serverTimestamp() });
}

export async function createModifierGroup(db: Firestore, input: Omit<ModifierGroup, "id">): Promise<string> {
  validateModifierGroup(input);
  const ref = await addDoc(collection(db, "modifierGroups"), {
    ...input,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function setMenuItemAvailability(db: Firestore, itemId: string, available: boolean): Promise<void> {
  await updateDoc(doc(db, "menuItems", itemId), { available, updatedAt: serverTimestamp() });
}

export async function setMenuItemLocalizedNames(db: Firestore, itemId: string, localizedNames: unknown): Promise<void> {
  await updateDoc(doc(db, "menuItems", itemId), {
    localizedNames: sanitizeLocalizedNames(localizedNames),
    updatedAt: serverTimestamp(),
  });
}

export async function setMenuItemImageUrl(db: Firestore, itemId: string, imageUrl: string): Promise<void> {
  await updateDoc(doc(db, "menuItems", itemId), {
    imageUrl: normalizeMenuItemImageUrl(imageUrl),
    updatedAt: serverTimestamp(),
  });
}

export async function setMenuItemKnowledgeVerification(
  db: Firestore,
  itemId: string,
  input: Pick<MenuItem, "ingredientDataStatus" | "allergenDataStatus">,
): Promise<void> {
  const allowed = new Set(["UNKNOWN", "PARTIAL", "VERIFIED"]);
  if (!allowed.has(input.ingredientDataStatus) || !allowed.has(input.allergenDataStatus)) {
    throw new Error("Invalid menu knowledge verification status.");
  }
  await updateDoc(doc(db, "menuItems", itemId), {
    ingredientDataStatus: input.ingredientDataStatus,
    allergenDataStatus: input.allergenDataStatus,
    knowledgeVerifiedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function setMenuItemBranchSetting(
  db: Firestore,
  input: Omit<MenuItemBranchSetting, "id">,
): Promise<void> {
  if (input.preparationTimeMin < 0 || input.preparationTimeMax < input.preparationTimeMin) {
    throw new Error("Maximum preparation time must be greater than or equal to the minimum.");
  }
  if (input.additionalDelayMinutes < 0) throw new Error("Additional delay cannot be negative.");
  await setDoc(
    doc(db, "menuItemBranchSettings", `${input.branchId}_${input.menuItemId}`),
    { ...input, updatedAt: serverTimestamp() },
    { merge: true },
  );
}

export function resolveMenuItemForBranch(
  item: MenuItem,
  branchId: string,
  settings: MenuItemBranchSetting[],
  context?: { menus: Menu[]; categories: MenuCategory[] },
): { available: boolean; preparationTimeMin: number; preparationTimeMax: number; additionalDelayMinutes: number } {
  const branch = settings.find((setting) => setting.branchId === branchId && setting.menuItemId === item.id);
  let menuAndCategoryAvailable = true;
  if (context) {
    const menu = context.menus.find((candidate) => candidate.id === item.menuId);
    const category = context.categories.find((candidate) => candidate.id === item.categoryId);
    menuAndCategoryAvailable = Boolean(
      menu?.active
      && category?.active
      && category.menuId === item.menuId
      && (menu.branchIds.length === 0 || menu.branchIds.includes(branchId)),
    );
  }
  return {
    available: menuAndCategoryAvailable && item.available && (branch?.available ?? true),
    preparationTimeMin: branch?.preparationTimeMin ?? item.preparationTimeMin,
    preparationTimeMax: branch?.preparationTimeMax ?? item.preparationTimeMax,
    additionalDelayMinutes: branch?.additionalDelayMinutes ?? 0,
  };
}

function conversationLanguage(value: string | null | undefined): string {
  // Keep guest/session languages aligned with restaurant defaults (incl. fr/ar/…).
  // Previously only he/en/ru were accepted, so French default silently became Hebrew.
  return normalizeGuestLanguageCode(value, "he");
}

export async function createConversationSession(
  db: Firestore,
  input: {
    restaurantId: string;
    branchId: string;
    tableId: string;
    deviceId?: string | null;
    deviceAuthUid?: string | null;
    channel?: ConversationSession["channel"];
    language: string;
    staffLanguage?: string;
  },
): Promise<string> {
  const language = conversationLanguage(input.language);
  const staffLanguage = conversationLanguage(input.staffLanguage ?? language);
  const summary: ConversationSummary = {
    guestCount: null,
    preferences: [],
    allergies: [],
    dietaryRequirements: [],
    budgetPerGuest: null,
    specialRequests: [],
    summaryText: "",
    requiresHumanReview: false,
  };
  const deviceId = input.deviceId ?? null;
  const deviceAuthUid = deviceId ? (input.deviceAuthUid ?? null) : null;
  if (deviceId && !deviceAuthUid) {
    throw new Error("deviceAuthUid is required when creating a device-owned conversation.");
  }
  const ref = await addDoc(collection(db, "conversationSessions"), {
    restaurantId: input.restaurantId,
    branchId: input.branchId,
    tableId: input.tableId,
    deviceId,
    deviceAuthUid,
    channel: input.channel ?? "TEXT",
    language,
    status: "ACTIVE",
    languageMode: "AUTO",
    currentGuestLanguage: language,
    lastDetectedLanguage: null,
    staffLanguage,
    transcript: "",
    summary,
    conversationFocus: null,
    orderDraftId: null,
    agentStatus: "IDLE",
    controlMode: "AI_ACTIVE",
    controlRevision: 0,
    humanOwnerId: null,
    takenOverAt: null,
    resumedAt: null,
    lastControlActorId: null,
    activeAgentRunId: null,
    lastMessageAt: null,
    lastMessagePreview: "",
    lastMessageRole: null,
    lastMessageId: null,
    lastGuestMessageId: null,
    messageCount: 0,
    closedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function saveConversationSummary(
  db: Firestore,
  sessionId: string,
  input: { transcript: string; summary: ConversationSummary; orderDraftId?: string | null },
): Promise<void> {
  await updateDoc(doc(db, "conversationSessions", sessionId), {
    transcript: input.transcript,
    summary: input.summary,
    status: "SUMMARIZED",
    orderDraftId: input.orderDraftId ?? null,
    agentStatus: input.summary.requiresHumanReview ? "NEEDS_HUMAN" : "IDLE",
    updatedAt: serverTimestamp(),
  });
}

export async function createOrderDraft(
  db: Firestore,
  input: {
    restaurantId: string;
    branchId: string;
    tableId: string;
    tableLabel: string;
    currency: string;
    items: Omit<OrderLineItem, "lineTotal">[];
    guestNotes: string;
    conversationSessionId?: string | null;
  },
  actorId: string,
): Promise<string> {
  if (!input.items.length) throw new Error("An order draft needs at least one item.");
  if (input.items.some((line) => line.quantity <= 0 || line.unitPrice < 0)) {
    throw new Error("Order quantities and prices must be valid.");
  }
  void actorId;
  const mutate = httpsCallable<
    Record<string, unknown>,
    { orderId: string }
  >(getFunctions(db.app, "europe-west1"), "mutateCanonicalOrderDraft");
  const result = await mutate({
    operation: "CREATE",
    restaurantId: input.restaurantId,
    branchId: input.branchId,
    tableId: input.tableId,
    conversationSessionId: input.conversationSessionId ?? null,
    guestNotes: input.guestNotes,
    items: input.items.map((line) => ({
      lineId: line.lineId,
      menuItemId: line.menuItemId,
      quantity: line.quantity,
      modifierOptionIds: line.modifiers.map((modifier) => modifier.optionId),
      specialInstructions: line.specialInstructions,
    })),
  });
  return result.data.orderId;
}

export async function updateOrderDraftContents(
  db: Firestore,
  order: OrderDraft,
  input: { items: Omit<OrderLineItem, "lineTotal">[]; guestNotes: string },
): Promise<void> {
  if (order.status !== "DRAFT") throw new Error("Only draft orders can be edited.");
  if (!input.items.length) throw new Error("An order draft needs at least one item.");
  const mutate = httpsCallable<Record<string, unknown>, { orderId: string }>(
    getFunctions(db.app, "europe-west1"),
    "mutateCanonicalOrderDraft",
  );
  await mutate({
    operation: "UPDATE",
    orderId: order.id,
    guestNotes: input.guestNotes,
    items: input.items.map((line) => ({
      lineId: line.lineId,
      menuItemId: line.menuItemId,
      quantity: line.quantity,
      modifierOptionIds: line.modifiers.map((modifier) => modifier.optionId),
      specialInstructions: line.specialInstructions,
    })),
  });
}

export async function transitionOrderDraft(
  db: Firestore,
  order: OrderDraft,
  next: OrderDraftStatus,
  actorId: string,
  explicitGuestConfirmation = false,
): Promise<void> {
  if (!canTransitionOrder(order.status, next)) {
    throw new Error(`Illegal order transition: ${order.status} → ${next}`);
  }
  if (next === "CONFIRMED" && !explicitGuestConfirmation) {
    throw new Error("Explicit guest confirmation is required.");
  }

  const orderRef = doc(db, "orderDrafts", order.id);
  const historyRef = doc(collection(orderRef, "history"));
  const batch = writeBatch(db);
  const patch: Record<string, unknown> = {
    status: next,
    updatedAt: serverTimestamp(),
    statusUpdatedAt: serverTimestamp(),
    lastTransitionId: historyRef.id,
  };
  if (next === "CONFIRMED") {
    patch.guestConfirmed = true;
    patch.confirmedAt = serverTimestamp();
  } else if (next === "DRAFT" || next === "PENDING_CONFIRMATION") {
    patch.guestConfirmed = false;
    patch.confirmedAt = null;
  }
  batch.update(orderRef, patch);
  batch.set(historyRef, {
    restaurantId: order.restaurantId,
    branchId: order.branchId,
    fromStatus: order.status,
    toStatus: next,
    actorType: "STAFF",
    actorId,
    createdAt: serverTimestamp(),
  });
  await batch.commit();
}
