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
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import {
  normalizeGuestLanguageCode,
  normalizeSupportedLanguageCodes,
} from "./languages";
import { normalizeRestaurantThemeId } from "./restaurantTheme";
import { normalizeTranscriptRetentionDays } from "./transcriptPrivacy";
import { assertGaiaSettingsPatch, readDayCutoff, readRestaurantInfo, readServiceButtons, readShiftHours, readStationTimers } from "./gaiaSettings";
import { mapTableEntryFields } from "./tableEntry";
import type {
  AccountRole,
  BranchProfile,
  KitchenStatus,
  RestaurantProfile,
  TableProfile,
  UserProfile,
  WeeklyOperatingHours,
} from "./types";

const EMPTY_WEEKLY_HOURS: WeeklyOperatingHours = {
  sun: [], mon: [], tue: [], wed: [], thu: [], fri: [], sat: [],
};

function isAccountRole(value: unknown): value is AccountRole {
  return value === "PLATFORM_ADMIN" || value === "RESTAURANT_OWNER" || value === "SHIFT_MANAGER";
}

function mapUser(uid: string, data: Record<string, unknown>): UserProfile | null {
  if (!isAccountRole(data.role)) return null;
  return {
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
    voiceStartLanguage: normalizeGuestLanguageCode(
      data.voiceStartLanguage ?? data.defaultLanguage,
      normalizeGuestLanguageCode(data.defaultLanguage, "he"),
    ),
    supportedLanguages: Array.isArray(data.supportedLanguages) ? data.supportedLanguages.map(String) : ["he"],
    currency: String(data.currency ?? "ILS"),
    orderingEnabled: data.orderingEnabled !== false,
    voiceEnabled: data.voiceEnabled === true,
    operatingMode: (data.operatingMode as RestaurantProfile["operatingMode"]) ?? "PILOT",
    paymentProviderId: paymentProviderIdFromDocument(data.paymentProviderId),
    storeTranscripts: data.storeTranscripts !== false,
    transcriptRetentionDays: normalizeTranscriptRetentionDays(data.transcriptRetentionDays),
    timezoneConfigured: String(data.timezone ?? "").trim().length > 0,
    cashPaymentsEnabled: data.cashPaymentsEnabled !== false,
    approvalReminderMinutes: Number.isInteger(Number(data.approvalReminderMinutes)) ? Number(data.approvalReminderMinutes) : 3,
    shiftHours: storedShiftHours(data.shiftHours),
    dayCutoff: storedDayCutoff(data.dayCutoff),
    stationTimers: readStationTimers(data.stationTimers),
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
    area: data.area === "INSIDE" || data.area === "PATIO" ? data.area : null,
    posX: mapPosition(data.posX),
    posY: mapPosition(data.posY),
    ...mapTableEntryFields(data),
  };
}

export async function getUserProfile(db: Firestore, uid: string): Promise<UserProfile | null> {
  const snap = await getDoc(doc(db, "users", uid));
  return snap.exists() ? mapUser(uid, snap.data()) : null;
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
): Unsubscribe {
  let branch: BranchProfile | null = null;
  let tables: TableProfile[] = [];
  const emit = () => onChange({ branch, tables });
  const unsubs = [
    onSnapshot(
      doc(db, "branches", branchId),
      (snap) => {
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
  let managers: UserProfile[] = [];
  let owners: UserProfile[] = [];
  const emit = () => {
    const byId = new Map([...owners, ...managers].map((user) => [user.uid, user]));
    onChange([...byId.values()].sort((a, b) => a.displayName.localeCompare(b.displayName)));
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
  if (profile.role === "PLATFORM_ADMIN") {
    unsubs.push(
      onSnapshot(
        query(collection(db, "users"), where("restaurantIds", "array-contains", restaurantId)),
        (snap) => {
          owners = snap.docs.map((row) => mapUser(row.id, row.data())).filter((user): user is UserProfile => user?.role === "RESTAURANT_OWNER");
          emit();
        },
        (error) => onError?.(error),
      ),
    );
  }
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
    voiceEnabled: false,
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
  db: Firestore,
  input: { restaurantId: string; branchId: string; label: string; area?: "INSIDE" | "PATIO" | null },
): Promise<string> {
  const ref = await addDoc(collection(db, "tables"), {
    restaurantId: input.restaurantId,
    branchId: input.branchId,
    label: input.label,
    ...(input.area === "INSIDE" || input.area === "PATIO" ? { area: input.area } : {}),
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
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
