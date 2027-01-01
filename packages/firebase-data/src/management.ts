import {
  addDoc,
  arrayUnion,
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from "firebase/firestore";
import { httpsCallable, type Functions } from "firebase/functions";
import { normalizeRasterImageUrl } from "./rasterImage";
import {
  normalizeGuestLanguageCode,
  normalizeSupportedLanguageCodes,
} from "./languages";
import { normalizeRestaurantThemeId } from "./restaurantTheme";
import { normalizeTranscriptRetentionDays } from "./transcriptPrivacy";
import { assertGaiaSettingsPatch, readDayCutoff, readRestaurantInfo, readServiceButtons, readShiftHours, readStationTimers } from "./gaiaSettings";
import { tableShapeOf, tableSizeOf, tableSeatsOf, validateTableSettings, normalizeTableArea } from "./tableSettings";
import { mapTableEntryFields } from "./tableEntry";
import { mapAuditHistoryEntry, mergeAuditPage, type AuditHistoryEntry } from "./auditHistory";
import type {
  AccountRole,
  BranchProfile,
  KitchenStatus,
  MenuCategory,
  MenuStockStatus,
  RestaurantProfile,
  StaffMembership,
  TableProfile,
  TableArea,
  TableSettings,
  UserProfile,
  WeeklyOperatingHours,
} from "./types";

const EMPTY_WEEKLY_HOURS: WeeklyOperatingHours = {
  sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [],
};

function isAccountRole(value: unknown): value is AccountRole {
  return value === "PLATFORM_ADMIN" || value === "RESTAURANT_OWNER" || value === "SHIFT_MANAGER";
}

function mapStaffMemberships(value: unknown): StaffMembership[] | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Object.entries(value as Record<string, unknown>).flatMap(([restaurantId, raw]): StaffMembership[] => {
    if (!restaurantId || restaurantId.includes("/") || !raw || typeof raw !== "object") return [];
    const entry = raw as Record<string, unknown>;
    if (entry.role !== "RESTAURANT_OWNER" && entry.role !== "SHIFT_MANAGER") return [];
    const branchId = entry.role === "SHIFT_MANAGER" && typeof entry.branchId === "string" && entry.branchId ? entry.branchId : null;
    return [{ restaurantId, role: entry.role, branchId, active: entry.active === true }];
  });
}

/**
 * Console contexts available to an account. Owned restaurants share one owner
 * context; each shift-manager membership is its own context. Every context is
 * a single-role profile, so existing screens keep their usual checks.
 */
export function staffProfileContexts(profile: UserProfile): UserProfile[] {
  const { memberships, ...account } = profile;
  if (!memberships || profile.role === "PLATFORM_ADMIN") return [profile];
  const active = profile.active ? memberships.filter((row) => row.active) : [];
  const owned = active.filter((row) => row.role === "RESTAURANT_OWNER").map((row) => row.restaurantId);
  const contexts: UserProfile[] = owned.length
    ? [{ ...account, role: "RESTAURANT_OWNER", active: true, restaurantIds: owned, restaurantId: null, branchId: null }]
    : [];
  for (const row of active) {
    if (row.role === "SHIFT_MANAGER" && row.branchId) {
      contexts.push({ ...account, role: "SHIFT_MANAGER", active: true, restaurantIds: [], restaurantId: row.restaurantId, branchId: row.branchId });
    }
  }
  return contexts;
}

function mapUser(uid: string, data: Record<string, unknown>): UserProfile | null {
  if (!isAccountRole(data.role)) return null;
  const profile: UserProfile = {
    uid,
    role: data.role,
    displayName: String(data.displayName ?? ""),
    email: String(data.email ?? ""),
    active: data.active === true,
    restaurantIds: Array.isArray(data.restaurantIds)
      ? data.restaurantIds.filter((id): id is string => typeof id === "string" && !!id && !id.includes("/"))
      : [],
    restaurantId: data.restaurantId ? String(data.restaurantId) : null,
    branchId: data.branchId ? String(data.branchId) : null,
  };
  const memberships = data.role === "PLATFORM_ADMIN" ? null : mapStaffMemberships(data.memberships);
  if (!memberships) return profile;
  const [primary] = staffProfileContexts({ ...profile, memberships });
  return primary
    ? { ...primary, memberships }
    : { ...profile, active: false, restaurantIds: [], restaurantId: null, branchId: null, memberships };
}

function storedDayCutoff(value: unknown) {
  try {
    return readDayCutoff(value);
  } catch {
    return null;
  }
}

function storedShiftHours(value: unknown) {
  try {
    return readShiftHours(value);
  } catch {
    return null;
  }
}

function storedRestaurantInfo(value: unknown) {
  try {
    return readRestaurantInfo(value);
  } catch {
    return readRestaurantInfo({});
  }
}

function paymentProviderIdFromDocument(value: unknown): RestaurantProfile["paymentProviderId"] {
  return value === "demo" ? "demo" : "none";
}

function mapRestaurant(id: string, data: Record<string, unknown>): RestaurantProfile {
  return {
    id,
    name: String(data.name ?? ""),
    timezone: String(data.timezone ?? "Asia/Jerusalem"),
    contactEmail: String(data.contactEmail ?? ""),
    phone: String(data.phone ?? ""),
    active: data.active !== false,
    conceptDescription: String(data.conceptDescription ?? ""),
    cuisineTypes: Array.isArray(data.cuisineTypes) ? data.cuisineTypes.map(String) : [],
    serviceStyle: String(data.serviceStyle ?? "CASUAL_DINING"),
    priceLevel: Number(data.priceLevel ?? 2),
    targetAudience: String(data.targetAudience ?? ""),
    atmosphereTags: Array.isArray(data.atmosphereTags) ? data.atmosphereTags.map(String) : [],
    website: String(data.website ?? ""),
    logoUrl: String(data.logoUrl ?? ""),
    primaryColor: String(data.primaryColor ?? "#0b7a74"),
    themeId: normalizeRestaurantThemeId(data.themeId),
    defaultLanguage: normalizeGuestLanguageCode(data.defaultLanguage, "he"),
    stationDisplayLanguage: data.stationDisplayLanguage === "en" || data.stationDisplayLanguage === "ar" ? data.stationDisplayLanguage : "he",
    voiceStartLanguage: normalizeGuestLanguageCode(
      data.voiceStartLanguage ?? data.defaultLanguage,
      normalizeGuestLanguageCode(data.defaultLanguage, "he"),
    ),
    supportedLanguages: Array.isArray(data.supportedLanguages) ? data.supportedLanguages.map(String) : ["he"],
    currency: String(data.currency ?? "ILS"),
    orderingEnabled: data.orderingEnabled !== false,
    voiceEnabled: data.voiceEnabled !== false,
    operatingMode: (data.operatingMode as RestaurantProfile["operatingMode"]) ?? "PILOT",
    paymentProviderId: paymentProviderIdFromDocument(data.paymentProviderId),
    storeTranscripts: data.storeTranscripts !== false,
    transcriptRetentionDays: normalizeTranscriptRetentionDays(data.transcriptRetentionDays),
    timezoneConfigured: String(data.timezone ?? "").trim().length > 0,
    cashPaymentsEnabled: data.cashPaymentsEnabled !== false,
    payplusPaymentsEnabled: data.payplusPaymentsEnabled === true,
    approvalReminderMinutes: Number.isInteger(Number(data.approvalReminderMinutes)) ? Number(data.approvalReminderMinutes) : 3,
    shiftHours: storedShiftHours(data.shiftHours),
    dayCutoff: storedDayCutoff(data.dayCutoff),
    stationTimers: readStationTimers(data.stationTimers),
    serviceRoutes: Object.fromEntries(Object.entries(data.serviceRoutes ?? {}).filter(([, value]) => typeof value === "string" && ["RUNNERS", "BAR", "KITCHEN", "HOSTESS"].includes(value))),
    serviceButtons: readServiceButtons(data.serviceButtons),
    restaurantInfo: storedRestaurantInfo(data.restaurantInfo),
  };
}

function mapBranch(id: string, data: Record<string, unknown>): BranchProfile {
  const rawHours = (data.weeklyHours ?? {}) as Partial<WeeklyOperatingHours>;
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    name: String(data.name ?? ""),
    address: String(data.address ?? ""),
    timezone: String(data.timezone ?? "Asia/Jerusalem"),
    active: data.active !== false,
    orderingEnabled: data.orderingEnabled !== false,
    kitchenStatus: (data.kitchenStatus as KitchenStatus) ?? "OPEN",
    estimatedWaitMinutes: Math.max(0, Number(data.estimatedWaitMinutes ?? 0)),
    weeklyHours: {
      sun: Array.isArray(rawHours.sun) ? rawHours.sun : [],
      mon: Array.isArray(rawHours.mon) ? rawHours.mon : [],
      tue: Array.isArray(rawHours.tue) ? rawHours.tue : [],
      wed: Array.isArray(rawHours.wed) ? rawHours.wed : [],
      thu: Array.isArray(rawHours.thu) ? rawHours.thu : [],
      fri: Array.isArray(rawHours.fri) ? rawHours.fri : [],
      sat: Array.isArray(rawHours.sat) ? rawHours.sat : [],
    },
  };
}

function mapPosition(value: unknown): number | null {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 100) return null;
  return number;
}

function mapTable(id: string, data: Record<string, unknown>): TableProfile {
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    branchId: String(data.branchId ?? ""),
    label: String(data.label ?? ""),
    active: data.active !== false,
    area: normalizeTableArea(data.area),
    seats: tableSeatsOf(data.seats ?? data.seatCount ?? data.capacity),
    tableShape: tableShapeOf(data.tableShape),
    tableSize: tableSizeOf(data.tableSize),
    posX: mapPosition(data.posX),
    posY: mapPosition(data.posY),
    ...mapTableEntryFields(data),
  };
}

export async function getUserProfile(db: Firestore, uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? mapUser(uid, snap.data()) : null;
}

/** Live account profile. Only server-confirmed snapshots are reported. */
export function subscribeUserProfile(
  db: Firestore,
  uid: string,
  onChange: (profile: UserProfile | null) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, "users", uid),
    { includeMetadataChanges: true },
    (snap) => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
      onChange(snap.exists() ? mapUser(uid, snap.data()) : null);
    },
    onError,
  );
}

export async function getRestaurantProfile(
  db: Firestore,
  restaurantId: string,
): Promise<RestaurantProfile | null> {
  const snap = await getDoc(doc(db, "restaurants", restaurantId));
  if (!snap.exists()) return null;
  return mapRestaurant(snap.id, snap.data() as Record<string, unknown>);
}

export function subscribeRestaurantProfile(
  db: Firestore,
  restaurantId: string,
  onChange: (restaurant: RestaurantProfile | null) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, "restaurants", restaurantId),
    (snap) => onChange(snap.exists() ? mapRestaurant(snap.id, snap.data() as Record<string, unknown>) : null),
    (error) => onError?.(error),
  );
}

export function subscribeRestaurants(
  db: Firestore,
  profile: UserProfile,
  onChange: (rows: RestaurantProfile[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!profile.active || profile.role !== "PLATFORM_ADMIN") {
    // The profile is authoritative. Document listeners also work before a
    // restaurant's optional ownerIds backlink is populated.
    const ids = !profile.active ? [] : profile.role === "RESTAURANT_OWNER"
      ? [...new Set(profile.restaurantIds)]
      : profile.role === "SHIFT_MANAGER" && profile.restaurantId ? [profile.restaurantId] : [];
    const rows = new Map<string, RestaurantProfile | null>();
    if (!ids.length) onChange([]);
    const update = (id: string, row: RestaurantProfile | null) => {
      rows.set(id, row);
      if (rows.size === ids.length) {
        onChange([...rows.values()].filter((item): item is RestaurantProfile => !!item)
          .sort((a, b) => a.name.localeCompare(b.name)));
      }
    };
    const listeners = ids.map((id) => subscribeRestaurantProfile(db, id,
      (row) => update(id, row),
      (error) => { update(id, null); onError?.(error); }));
    return () => listeners.forEach((stop) => stop());
  }
  return onSnapshot(
    query(collection(db, "restaurants"), orderBy("name")),
    (snap) => onChange(snap.docs.map((row) => mapRestaurant(row.id, row.data()))),
    (error) => onError?.(error),
  );
}

/**
 * Subscribe to every branch-owned resource in a restaurant.
 *
 * @remarks Owner/admin only. Shift managers must use `subscribeBranchResources`;
 * Firestore correctly rejects restaurant-wide list queries for branch-scoped users.
 */
export function subscribeRestaurantResources(
  db: Firestore,
  restaurantId: string,
  onChange: (data: {
    branches: BranchProfile[];
    tables: TableProfile[];
  }) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  let branches: BranchProfile[] = [];
  let tables: TableProfile[] = [];
  const emit = () => onChange({ branches, tables });
  const unsubs = [
    onSnapshot(
      query(collection(db, "branches"), where("restaurantId", "==", restaurantId)),
      (snap) => {
        branches = snap.docs.map((row) => mapBranch(row.id, row.data())).sort((a, b) => a.name.localeCompare(b.name));
        emit();
      },
      (error) => onError?.(error),
    ),
    onSnapshot(
      query(collection(db, "tables"), where("restaurantId", "==", restaurantId)),
      (snap) => {
        tables = snap.docs.map((row) => mapTable(row.id, row.data())).sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
        emit();
      },
      (error) => onError?.(error),
    ),
  ];
  return () => unsubs.forEach((unsub) => unsub());
}

export function subscribeBranchResources(
  db: Firestore,
  restaurantId: string,
  branchId: string,
  onChange: (data: { branch: BranchProfile | null; tables: TableProfile[] }) => void,
  onError?: (error: Error) => void,
  onLive?: (live: boolean) => void,
): Unsubscribe {
  let branch: BranchProfile | null = null;
  let tables: TableProfile[] = [];
  const emit = () => onChange({ branch, tables });
  const unsubs = [
    onSnapshot(
      doc(db, "branches", branchId),
      { includeMetadataChanges: Boolean(onLive) },
      (snap) => {
        onLive?.(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites);
        const next = snap.exists() ? mapBranch(snap.id, snap.data()) : null;
        branch = next?.restaurantId === restaurantId ? next : null;
        emit();
      },
      (error) => onError?.(error),
    ),
    onSnapshot(
      query(
        collection(db, "tables"),
        where("restaurantId", "==", restaurantId),
        where("branchId", "==", branchId),
      ),
      (snap) => {
        tables = snap.docs
          .map((row) => mapTable(row.id, row.data()))
          .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
        emit();
      },
      (error) => onError?.(error),
    ),
  ];
  return () => unsubs.forEach((unsub) => unsub());
}

export function subscribeRestaurantUsers(
  db: Firestore,
  profile: UserProfile,
  restaurantId: string,
  onChange: (users: UserProfile[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  void profile;
  let managers: UserProfile[] = [];
  const emit = () => {
    onChange([...managers].sort((a, b) => a.displayName.localeCompare(b.displayName)));
  };
  const unsubs = [
    onSnapshot(
      query(
        collection(db, "users"),
        where("restaurantId", "==", restaurantId),
        where("role", "==", "SHIFT_MANAGER"),
      ),
      (snap) => {
        managers = snap.docs.map((row) => mapUser(row.id, row.data())).filter((user): user is UserProfile => user !== null);
        emit();
      },
      (error) => onError?.(error),
    ),
  ];
  return () => unsubs.forEach((unsub) => unsub());
}

export async function createRestaurant(
  db: Firestore,
  input: { name: string; timezone: string; contactEmail: string; phone: string },
): Promise<string> {
  const ref = await addDoc(collection(db, "restaurants"), {
    ...input,
    ownerIds: [],
    active: true,
    conceptDescription: "",
    cuisineTypes: [],
    serviceStyle: "CASUAL_DINING",
    priceLevel: 2,
    targetAudience: "",
    atmosphereTags: [],
    website: "",
    logoUrl: "",
    primaryColor: "#0b7a74",
    themeId: "gaia-bronze",
    defaultLanguage: "he",
    voiceStartLanguage: "he",
    supportedLanguages: ["he", "en"],
    currency: "ILS",
    orderingEnabled: true,
    voiceEnabled: true,
    operatingMode: "PILOT",
    paymentProviderId: "none",
    storeTranscripts: true,
    transcriptRetentionDays: 30,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateRestaurantProfile(
  db: Firestore,
  restaurantId: string,
  patch: Partial<Omit<RestaurantProfile, "id">>,
): Promise<void> {
  if (patch.priceLevel !== undefined && (patch.priceLevel < 1 || patch.priceLevel > 4)) {
    throw new Error("Price level must be between 1 and 4.");
  }
  if (patch.paymentProviderId !== undefined && patch.paymentProviderId !== "none" && patch.paymentProviderId !== "demo") {
    throw new Error("Choose a payment provider from the list.");
  }
  if (patch.themeId !== undefined && normalizeRestaurantThemeId(patch.themeId) !== patch.themeId) {
    throw new Error("Choose a theme from the list.");
  }
  if (patch.transcriptRetentionDays !== undefined) {
    patch = { ...patch, transcriptRetentionDays: normalizeTranscriptRetentionDays(patch.transcriptRetentionDays) };
  }
  assertGaiaSettingsPatch(patch);

  const normalizedPatch: Partial<Omit<RestaurantProfile, "id">> = { ...patch };
  if (patch.logoUrl !== undefined) normalizedPatch.logoUrl = normalizeRasterImageUrl(patch.logoUrl);
  if (patch.stationDisplayLanguage !== undefined && !["he", "en", "ar"].includes(patch.stationDisplayLanguage)) {
    throw new Error("Unsupported station language.");
  }
  if (patch.defaultLanguage !== undefined) {
    normalizedPatch.defaultLanguage = normalizeGuestLanguageCode(patch.defaultLanguage, "he");
  }
  if (patch.voiceStartLanguage !== undefined) {
    normalizedPatch.voiceStartLanguage = normalizeGuestLanguageCode(
      patch.voiceStartLanguage,
      normalizedPatch.defaultLanguage ?? "he",
    );
  }
  if (patch.supportedLanguages !== undefined) {
    const fallback = normalizedPatch.defaultLanguage
      ?? normalizeGuestLanguageCode(patch.defaultLanguage, "he");
    normalizedPatch.supportedLanguages = normalizeSupportedLanguageCodes(
      patch.supportedLanguages,
      fallback,
    );
  }
  const ensureSupported = (code: string | undefined) => {
    if (!code || !normalizedPatch.supportedLanguages) return;
    if (!normalizedPatch.supportedLanguages.includes(code)) {
      normalizedPatch.supportedLanguages = [code, ...normalizedPatch.supportedLanguages];
    }
  };
  ensureSupported(normalizedPatch.defaultLanguage);
  ensureSupported(normalizedPatch.voiceStartLanguage);
  if (normalizedPatch.supportedLanguages && normalizedPatch.supportedLanguages.length === 0) {
    throw new Error("At least one supported language is required.");
  }
  if (
    normalizedPatch.defaultLanguage
    && normalizedPatch.supportedLanguages
    && !normalizedPatch.supportedLanguages.includes(normalizedPatch.defaultLanguage)
  ) {
    throw new Error("Default language must be included in supported languages.");
  }
  if (
    normalizedPatch.voiceStartLanguage
    && normalizedPatch.supportedLanguages
    && !normalizedPatch.supportedLanguages.includes(normalizedPatch.voiceStartLanguage)
  ) {
    throw new Error("Voice start language must be included in supported languages.");
  }

  await updateDoc(doc(db, "restaurants", restaurantId), {
    ...normalizedPatch,
    updatedAt: serverTimestamp(),
  });
}

export async function createBranch(
  db: Firestore,
  input: {
    restaurantId: string;
    name: string;
    address: string;
    timezone: string;
    weeklyHours?: WeeklyOperatingHours;
  },
): Promise<string> {
  const ref = await addDoc(collection(db, "branches"), {
    ...input,
    active: true,
    orderingEnabled: true,
    kitchenStatus: "OPEN",
    estimatedWaitMinutes: 0,
    weeklyHours: input.weeklyHours ?? EMPTY_WEEKLY_HOURS,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateBranchOperations(
  db: Firestore,
  branchId: string,
  patch: {
    orderingEnabled?: boolean;
    kitchenStatus?: KitchenStatus;
    estimatedWaitMinutes?: number;
    weeklyHours?: WeeklyOperatingHours;
  },
): Promise<void> {
  if (patch.estimatedWaitMinutes !== undefined && patch.estimatedWaitMinutes < 0) {
    throw new Error("Estimated wait time cannot be negative.");
  }
  await updateDoc(doc(db, "branches", branchId), {
    ...patch,
    updatedAt: serverTimestamp(),
  });
}

export async function setBranchActive(db: Firestore, branchId: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, "branches", branchId), {
    active,
    updatedAt: serverTimestamp(),
  });
}

export async function createTable(
  functions: Functions,
  input: { restaurantId: string; branchId: string; label: string; area?: TableArea | null } & Partial<Omit<TableSettings, "label">>,
): Promise<string> {
  const result = await httpsCallable<Record<string, unknown>, { tableId: string }>(functions, "createManagedTable")({
    restaurantId: input.restaurantId,
    branchId: input.branchId,
    ...validateTableSettings({ label: input.label, seats: input.seats ?? 4, tableShape: input.tableShape ?? "ROUND", tableSize: input.tableSize ?? "MEDIUM" }),
    ...(normalizeTableArea(input.area) ? { area: normalizeTableArea(input.area) } : {}),
  });
  return result.data.tableId;
}

export async function updateTableSettings(functions: Functions, tableId: string, settings: TableSettings): Promise<void> {
  await httpsCallable(functions, "updateManagedTable")({ tableId, ...validateTableSettings(settings) });
}

export async function deleteTable(functions: Functions, tableId: string): Promise<void> {
  await httpsCallable(functions, "deleteManagedTable")({ tableId });
}

export async function setTableActive(db: Firestore, tableId: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, "tables", tableId), {
    active,
    updatedAt: serverTimestamp(),
  });
}

export async function createUserProfile(
  db: Firestore,
  input: {
    uid: string;
    role: AccountRole;
    displayName: string;
    email: string;
    restaurantIds?: string[];
    restaurantId?: string | null;
    branchId?: string | null;
  },
): Promise<void> {
  if (!isAccountRole(input.role)) throw new Error("Unsupported account role.");
  const batch = writeBatch(db);
  batch.set(doc(db, "users", input.uid), {
    role: input.role,
    displayName: input.displayName,
    email: input.email.toLowerCase(),
    active: true,
    restaurantIds: input.restaurantIds ?? [],
    restaurantId: input.restaurantId ?? null,
    branchId: input.branchId ?? null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (input.role === "RESTAURANT_OWNER") {
    for (const restaurantId of input.restaurantIds ?? []) {
      batch.update(doc(db, "restaurants", restaurantId), {
        ownerIds: arrayUnion(input.uid),
        updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();
}

export async function setUserActive(db: Firestore, uid: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, "users", uid), {
    active,
    updatedAt: serverTimestamp(),
  });
}

export interface ApprovalHistoryEntry {
  id: string;
  actorName: string;
  actorId: string;
  role: string;
  approved: boolean;
  orderId: string;
  taskId: string;
  reason: string;
  at: number | null;
}

/** Use stored attribution even when the actor has since left the restaurant. */
export async function getApprovalHistory(
  db: Firestore,
  restaurantId: string,
  branchId: string,
  cursor?: string,
): Promise<{ rows: ApprovalHistoryEntry[]; next?: string }> {
  const pageSize = 50;
  const page = await getDocs(query(collection(db, "auditLogs"),
    where("restaurantId", "==", restaurantId),
    where("branchId", "==", branchId),
    where("action", "in", ["ORDER_LINE_APPROVED", "ORDER_LINE_REJECTED"]),
    orderBy(documentId()),
    ...(cursor ? [startAfter(cursor)] : []),
    limit(pageSize)));
  const rows = page.docs.map((snapshot) => {
    const record = snapshot.data();
    const at = record.createdAt ?? record.at;
    return {
      id: snapshot.id,
      actorName: String(record.actorName ?? ""),
      actorId: String(record.actorId ?? ""),
      role: String(record.role ?? record.actorRole ?? ""),
      approved: record.action === "ORDER_LINE_APPROVED",
      orderId: String(record.detail?.orderId ?? ""),
      taskId: String(record.detail?.taskId ?? ""),
      reason: String(record.detail?.reason ?? ""),
      at: typeof at?.toMillis === "function" ? Number(at.toMillis()) : null,
    };
  });
  return { rows, next: rows.length === pageSize ? rows.at(-1)?.id : undefined };
}

export type { AuditHistoryEntry };

export interface AuditHistoryCursor {
  createdAt?: QueryDocumentSnapshot;
  at?: QueryDocumentSnapshot;
}

/** Read both timestamp formats without skipping unconsumed rows from either query. */
export async function getAuditHistory(
  db: Firestore,
  restaurantId: string,
  branchId?: string | null,
  cursor?: AuditHistoryCursor,
): Promise<{ rows: AuditHistoryEntry[]; next?: AuditHistoryCursor }> {
  const pageSize = 50;
  const scoped = branchId
    ? [where("restaurantId", "==", restaurantId), where("branchId", "==", branchId)]
    : [where("restaurantId", "==", restaurantId)];
  const read = (field: "createdAt" | "at", after = cursor?.[field]) =>
    getDocs(query(collection(db, "auditLogs"), ...scoped, orderBy(field, "desc"),
      ...(after ? [startAfter(after)] : []), limit(pageSize)));
  const [created, firstTimed] = await Promise.all([read("createdAt"), read("at")]);
  const map = (snapshot: QueryDocumentSnapshot) => mapAuditHistoryEntry(snapshot.id, snapshot.data());
  // Documents with both fields belong to the createdAt stream only.
  const legacy: QueryDocumentSnapshot[] = [];
  let timed = firstTimed;
  let lastTimed = cursor?.at;
  while (true) {
    legacy.push(...timed.docs.filter(snapshot => snapshot.data().createdAt == null));
    lastTimed = timed.docs.at(-1) ?? lastTimed;
    if (legacy.length >= pageSize || timed.size < pageSize) break;
    timed = await read("at", lastTimed);
  }
  const page = mergeAuditPage(created.docs.map(map), legacy.map(map), pageSize);
  const more = page.createdCount < created.size || page.legacyCount < legacy.length
    || created.size === pageSize || timed.size === pageSize;
  return {
    rows: page.rows,
    next: more ? {
      createdAt: created.docs[page.createdCount - 1] ?? cursor?.createdAt,
      at: page.legacyCount === legacy.length ? lastTimed : legacy[page.legacyCount - 1] ?? cursor?.at,
    } : undefined,
  };
}

const MENU_STOCK_STATUSES: readonly MenuStockStatus[] = ["AVAILABLE", "LIMITED", "OUT_OF_STOCK", "HIDDEN"];

export interface MenuStockSnapshot {
  stockStatus: MenuStockStatus;
  stockLeft: number | null;
  available: boolean;
  hidden: boolean;
}

export interface MenuStockMaps {
  items: Record<string, { stockStatus?: unknown; stockLeft?: unknown; available?: unknown }>;
  branchSettings: Record<string, { stockStatus?: unknown; stockLeft?: unknown; available?: unknown; branchId: string; menuItemId: string }>;
}

function isMenuStockStatus(value: unknown): value is MenuStockStatus {
  return typeof value === "string" && (MENU_STOCK_STATUSES as readonly string[]).includes(value);
}

function publicStockLeft(value: unknown): number | null {
  const count = Number(value);
  if (!Number.isFinite(count) || count < 1) return null;
  return Math.min(9999, Math.floor(count));
}

function readStockRecord(row: { stockStatus?: unknown; stockLeft?: unknown; available?: unknown } | null | undefined): MenuStockSnapshot {
  const explicit = isMenuStockStatus(row?.stockStatus) ? row.stockStatus : null;
  if (explicit === "HIDDEN") return { stockStatus: "HIDDEN", stockLeft: null, available: false, hidden: true };
  if (explicit === "OUT_OF_STOCK" || row?.available === false) {
    return { stockStatus: "OUT_OF_STOCK", stockLeft: null, available: false, hidden: false };
  }
  if (explicit === "LIMITED") {
    const stockLeft = publicStockLeft(row?.stockLeft);
    if (stockLeft == null) return { stockStatus: "OUT_OF_STOCK", stockLeft: null, available: false, hidden: false };
    return { stockStatus: "LIMITED", stockLeft, available: true, hidden: false };
  }
  return { stockStatus: "AVAILABLE", stockLeft: null, available: true, hidden: false };
}

/** Both stock limits apply to a branch order. */
export function resolveMenuStock(
  item: { stockStatus?: unknown; stockLeft?: unknown; available?: unknown },
  setting?: { stockStatus?: unknown; stockLeft?: unknown; available?: unknown } | null,
): MenuStockSnapshot {
  const itemStock = readStockRecord(item);
  if (!setting) return itemStock;
  const branchStock = readStockRecord(setting);
  if (itemStock.hidden || branchStock.hidden) {
    return { stockStatus: "HIDDEN", stockLeft: null, available: false, hidden: true };
  }
  if (!itemStock.available || !branchStock.available) {
    return { stockStatus: "OUT_OF_STOCK", stockLeft: null, available: false, hidden: false };
  }
  if (itemStock.stockLeft != null && branchStock.stockLeft != null) {
    return { ...branchStock, stockLeft: Math.min(itemStock.stockLeft, branchStock.stockLeft) };
  }
  return itemStock.stockLeft != null ? itemStock : branchStock;
}

function stockWrite(input: { stockStatus: MenuStockStatus; stockLeft?: number | null }) {
  if (!isMenuStockStatus(input.stockStatus)) throw new Error("Stock status must be Available, Limited, Out of stock, or Hidden.");
  if (input.stockStatus === "LIMITED") {
    const stockLeft = publicStockLeft(input.stockLeft);
    if (stockLeft == null) throw new Error("Limited stock needs a remaining count of at least 1.");
    return { stockStatus: "LIMITED" as const, stockLeft, available: true };
  }
  return {
    stockStatus: input.stockStatus,
    stockLeft: null,
    available: input.stockStatus === "AVAILABLE",
  };
}

export async function setMenuItemStock(
  db: Firestore,
  itemId: string,
  input: { stockStatus: MenuStockStatus; stockLeft?: number | null },
): Promise<void> {
  await updateDoc(doc(db, "menuItems", itemId), { ...stockWrite(input), updatedAt: serverTimestamp() });
}

export async function setMenuItemBranchStock(
  db: Firestore,
  input: {
    restaurantId: string;
    branchId: string;
    menuItemId: string;
    stockStatus: MenuStockStatus;
    stockLeft?: number | null;
    preparationTimeMin: number;
    preparationTimeMax: number;
    additionalDelayMinutes: number;
  },
  stockOnly?: { exists: boolean },
): Promise<void> {
  if (stockOnly?.exists) {
    await updateDoc(
      doc(db, "menuItemBranchSettings", `${input.branchId}_${input.menuItemId}`),
      { ...stockWrite(input), updatedAt: serverTimestamp() },
    );
    return;
  }
  if (input.preparationTimeMin < 0 || input.preparationTimeMax < input.preparationTimeMin) {
    throw new Error("Maximum preparation time must be greater than or equal to the minimum.");
  }
  if (input.additionalDelayMinutes < 0) throw new Error("Additional delay cannot be negative.");
  await setDoc(
    doc(db, "menuItemBranchSettings", `${input.branchId}_${input.menuItemId}`),
    { ...input, ...stockWrite(input), updatedAt: serverTimestamp() },
    { merge: true },
  );
}

export function subscribeMenuStock(
  db: Firestore,
  restaurantId: string,
  onChange: (data: MenuStockMaps) => void,
  onError?: (error: Error) => void,
  branchId?: string,
  onLive?: (live: boolean) => void,
): Unsubscribe {
  let items: MenuStockMaps["items"] = {};
  let branchSettings: MenuStockMaps["branchSettings"] = {};
  const current = new Set<string>();
  const mark = (key: string, meta: { fromCache: boolean; hasPendingWrites: boolean }) => {
    if (meta.fromCache || meta.hasPendingWrites) current.delete(key);
    else current.add(key);
    onLive?.(current.size === 2);
  };
  const emit = () => {
    if (!onLive || current.size === 2) onChange({ items, branchSettings });
  };
  const settingsQuery = branchId
    ? query(collection(db, "menuItemBranchSettings"), where("restaurantId", "==", restaurantId), where("branchId", "==", branchId))
    : query(collection(db, "menuItemBranchSettings"), where("restaurantId", "==", restaurantId));
  const unsubs = [
    onSnapshot(
      query(collection(db, "menuItems"), where("restaurantId", "==", restaurantId)),
      { includeMetadataChanges: Boolean(onLive) },
      (snap) => {
        mark("items", snap.metadata);
        items = Object.fromEntries(snap.docs.map((row) => [row.id, {
          stockStatus: row.data().stockStatus,
          stockLeft: row.data().stockLeft,
          available: row.data().available,
        }]));
        emit();
      },
      (error) => onError?.(error),
    ),
    onSnapshot(
      settingsQuery,
      { includeMetadataChanges: Boolean(onLive) },
      (snap) => {
        mark("branchSettings", snap.metadata);
        branchSettings = Object.fromEntries(snap.docs.map((row) => [row.id, {
          stockStatus: row.data().stockStatus,
          stockLeft: row.data().stockLeft,
          available: row.data().available,
          branchId: String(row.data().branchId ?? ""),
          menuItemId: String(row.data().menuItemId ?? ""),
        }]));
        emit();
      },
      (error) => onError?.(error),
    ),
  ];
  return () => unsubs.forEach((unsub) => unsub());
}

export function siblingCategoryOrder(
  categories: Array<Pick<MenuCategory, "id" | "menuId" | "parentCategoryId" | "sortOrder" | "name">>,
  menuId: string,
  categoryId: string,
  direction: -1 | 1,
): string[] {
  const current = categories.find((category) => category.id === categoryId);
  if (!current || current.menuId !== menuId) throw new Error("Category was not found on this menu.");
  const parentId = current.parentCategoryId ?? null;
  const siblings = categories
    .filter((category) => category.menuId === menuId && (category.parentCategoryId ?? null) === parentId)
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const index = siblings.findIndex((category) => category.id === categoryId);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= siblings.length) {
    return siblings.map((category) => category.id);
  }
  const ordered = siblings.map((category) => category.id);
  const swap = ordered[index];
  ordered[index] = ordered[nextIndex];
  ordered[nextIndex] = swap;
  return ordered;
}

export async function reorderMenuCategories(
  db: Firestore,
  restaurantId: string,
  menuId: string,
  orderedIds: string[],
): Promise<void> {
  if (!restaurantId || !menuId) throw new Error("Restaurant and menu are required.");
  if (!orderedIds.length) throw new Error("Category order cannot be empty.");
  if (new Set(orderedIds).size !== orderedIds.length) throw new Error("Category order cannot repeat an id.");
  const snaps = await Promise.all(orderedIds.map((categoryId) => getDoc(doc(db, "menuCategories", categoryId))));
  const rows = snaps.map((snap, index) => {
    if (!snap.exists()) throw new Error("Category was not found on this menu.");
    const data = snap.data();
    if (data.restaurantId !== restaurantId || data.menuId !== menuId) {
      throw new Error("Categories must belong to this restaurant menu.");
    }
    return { id: orderedIds[index], parentCategoryId: String(data.parentCategoryId ?? "").trim() || null };
  });
  const parentId = rows[0]?.parentCategoryId ?? null;
  if (rows.some((row) => row.parentCategoryId !== parentId)) {
    throw new Error("Only sibling categories can be reordered together.");
  }
  const batch = writeBatch(db);
  rows.forEach((row, sortOrder) => {
    batch.update(doc(db, "menuCategories", row.id), { sortOrder, updatedAt: serverTimestamp() });
  });
  await batch.commit();
}

export async function updateMenuCategoryHebrewName(
  db: Firestore,
  categoryId: string,
  name: string,
): Promise<void> {
  const hebrew = String(name ?? "").trim();
  if (!hebrew) throw new Error("Category name is required.");
  await updateDoc(doc(db, "menuCategories", categoryId), { name: hebrew, updatedAt: serverTimestamp() });
}

export async function updateMenuItemHebrewSource(
  db: Firestore,
  itemId: string,
  input: { name: string; description: string },
): Promise<void> {
  const name = String(input.name ?? "").trim();
  if (!name) throw new Error("Dish name is required.");
  await updateDoc(doc(db, "menuItems", itemId), {
    name,
    description: String(input.description ?? "").trim(),
    updatedAt: serverTimestamp(),
  });
}
