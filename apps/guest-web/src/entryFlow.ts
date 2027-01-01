const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export type GuestNotice =
  | "invalid-token"
  | "revoked-token"
  | "disabled-token"
  | "ordering-disabled"
  | "table-unavailable"
  | "table-not-open"
  | "table-full"
  | "network"
  | "auth"
  | "menu-failed"
  | "assistant-unavailable"
  | "session-closed";

export interface GuestTablePreview {
  tableLabel: string;
  restaurantName: string;
  logoUrl: string | null;
  branchName: string | null;
  themeId?: string;
  voiceEnabled?: boolean;
  status: "OPEN" | "CLOSED";
  joinedGuests: string[];
  ownDisplayName: string | null;
  /** This phone already sits in a visit that staff moved away from this table. */
  movedVisit?: boolean;
}

export interface GuestEntryServices {
  ensureAnonymous: () => Promise<unknown>;
  preview: (publicToken: string) => Promise<GuestTablePreview>;
  join: (publicToken: string, displayName: string, language: string) => Promise<GuestJoinResult>;
  resumeVisit?: (publicToken: string) => Promise<GuestJoinResult>;
  resumeMovedVisit?: (publicToken: string) => Promise<GuestJoinResult>;
  preparePlayback?: () => void;
}

export interface GuestJoinResult {
  session: {
    id: string;
    tableLabel: string;
    restaurantName: string;
    branchName: string | null;
    themeId?: string;
    status: string;
  };
  displayName?: string;
  language?: string;
  menu?: GuestMenuResult;
}

export interface GuestMenuModifierOption {
  localizedNames?: Record<string, string>;
  id: string;
  name: string;
  priceDelta: number;
  available: boolean;
}

export interface GuestMenuModifierGroup {
  localizedNames?: Record<string, string>;
  id: string;
  name: string;
  required: boolean;
  minSelections: number;
  maxSelections: number;
  options: GuestMenuModifierOption[];
}

export interface GuestMenuItem {
  id: string;
  categoryId: string;
  name: string;
  /** Guest-facing names. `name` stays the Hebrew kitchen name. */
  localizedNames?: Record<string, string>;
  localizedDescriptions?: Record<string, string>;
  description: string;
  price: number | null;
  currency: string;
  imageUrl: string;
  available: boolean;
  modifierGroups?: GuestMenuModifierGroup[];
  dietaryTags?: string[];
  isDrink?: boolean;
  /** Present only for food that can anchor a course-timed drink. */
  course?: "starter" | "main";
  allergens?: string[];
  mayContain?: string[];
  allergenDataStatus?: "UNKNOWN" | "PARTIAL" | "VERIFIED";
  stockStatus?: "AVAILABLE" | "LIMITED" | "OUT_OF_STOCK" | "HIDDEN";
  stockLeft?: number | null;
  /** Set only when a payload includes a real remaining count. Absent means no limited-stock figure. */
  remainingQuantity?: number | null;
  hidden?: boolean;
}

const GUEST_STOCK_STATUSES = new Set(["AVAILABLE", "LIMITED", "OUT_OF_STOCK", "HIDDEN"]);

export function mapGuestMenuItem(item: GuestMenuItem): GuestMenuItem {
  const stockStatus = GUEST_STOCK_STATUSES.has(String(item.stockStatus ?? ""))
    ? item.stockStatus
    : undefined;
  const hidden = item.hidden === true || stockStatus === "HIDDEN";
  const available = hidden || stockStatus === "OUT_OF_STOCK" ? false : item.available !== false;
  const stockLeft = stockStatus === "LIMITED" && typeof item.stockLeft === "number" && Number.isFinite(item.stockLeft)
    ? Math.max(0, Math.floor(item.stockLeft))
    : item.stockLeft;
  const remainingQuantity = stockStatus === "LIMITED"
    ? (typeof stockLeft === "number" ? stockLeft : 0)
    : item.remainingQuantity;
  return {
    ...item,
    available,
    hidden,
    ...(stockStatus ? { stockStatus } : {}),
    ...(stockStatus === "LIMITED" && typeof stockLeft === "number" ? { stockLeft } : {}),
    ...(typeof remainingQuantity === "number" ? { remainingQuantity } : {}),
  };
}

export interface GuestOrderLine {
  lineId: string;
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  modifiers: Array<{ optionId: string; optionName: string; groupName: string; priceDelta: number }>;
  participantAuthUid: string;
}

export interface GuestOrder {
  orderId: string | null;
  status: string;
  currency: string;
  items: GuestOrderLine[];
  subtotal: number;
  unsentCart?: GuestCartLine[];
  ok?: boolean;
  error?: string;
}

export interface GuestOrderInput {
  menuItemId: string;
  quantity: number;
  modifierOptionIds: string[];
  clientMutationId: string;
}

export interface GuestCartLine {
  lineId: string;
  menuItemId: string;
  drinkTiming?: GuestDrinkTiming;
  serviceOrderId?: string;
  shared?: boolean;
  allocationMode?: "ALL" | "SUBSET";
  allocationParticipantIds?: string[];
  quantity: number;
  modifierOptionIds: string[];
  notes: string;
  allergyFlag?: boolean;
  guestAllergens?: string[];
  allergyText?: string;
}

export type GuestDrinkTiming = "NOW" | "WITH_STARTERS" | "WITH_MAINS";

export type GuestTableParticipantStatus = "CHOOSING" | "CONFIRMED" | "SENT" | "READY" | "SERVED";

export interface GuestTableDish {
  waitingForTiming?: boolean;
  lineId: string;
  menuItemId?: string;
  name: string;
  quantity: number;
  status: string;
  stationName?: string | null;
  imageUrl?: string | null;
  description?: string;
  unitPriceMinor?: number;
  alcohol?: boolean;
  allergens?: string[];
  allergyFlag?: boolean;
  guestAllergens?: string[];
  allergyText?: string;
  approvalPending: boolean;
  approvalRejected: boolean;
  rejectedReason?: string | null;
  orderedByName: string | null;
}

export interface GuestTableParticipant {
  id: string;
  displayName: string;
  status: GuestTableParticipantStatus;
  dishes: GuestTableDish[];
}

export interface GuestTableSharedItem {
  waitingForTiming?: boolean;
  approvalPending?: boolean;
  orderId: string;
  menuItemId?: string;
  name: string;
  imageUrl: string | null;
  totalMinor: number;
  quantity: number;
  allocationMode: "ALL" | "SUBSET";
  allocationVersion?: number;
  participantIds: string[];
  participantCount: number;
  shares?: Array<GuestShare & { lineId: string }>;
  locked: boolean;
  paidQuantity: number;
  status: string;
  allergyFlag?: boolean;
  guestAllergens?: string[];
  allergyText?: string;
  notes?: string;
  approvalRejected?: boolean;
  rejectedReason?: string | null;
}

export interface GuestTableView {
  sessionId: string;
  tableLabel: string;
  currency: string;
  course: {
    course: string;
    phase: string;
    startersFired: boolean;
    mainsReady: boolean;
    orderingGuests?: number;
    confirmedGuests?: number;
  };
  participants: GuestTableParticipant[];
  sharedItems: GuestTableSharedItem[];
}

export interface GuestShare {
  participantId: string;
  amountMinor: number;
  status: "OPEN" | "RESERVED" | "PAID" | "WRITTEN_OFF";
}

export interface PaySelection {
  orderId: string;
  lineId: string;
  quantity: number;
  shareParticipantId?: string;
}

export interface GuestTableBill {
  sessionStatus?: string;
  participants?: Array<{ id: string; displayName: string }>;
  sharedDraftsEnabled?: boolean;
  visitAllergens?: string[];
  visitHasUnverifiedAllergy?: boolean;
  heldItems?: { courseCancelled?: boolean; reminderOrdinal?: number; name: string; menuItemId?: string; approvalPending: boolean; approvalReminderDue?: boolean; approvalRejected?: boolean; approvedAndSent?: boolean; rejectedReason?: string | null; allergyFlag?: boolean; guestAllergens?: string[]; hasUnverifiedAllergy?: boolean }[];
  rejectedItems?: { name: string; menuItemId?: string; notCharged?: boolean; rejectedReason?: string | null }[];
  hasHeldItems?: boolean;
  voiceEnabled?: boolean;
  payments?: Array<{
    paymentId: string;
    method: string;
    recordingSource?: string | null;
    amountMinor: number;
    payerId: string | null;
    payerName: string | null;
    coverage: Array<{ orderId: string; lineId: string; name: string; quantity: number; guestId: string | null; guestName?: string | null; amountMinor: number }>;
  }>;
  canStartMains?: boolean;
  activeFoodCourses?: Array<"starter" | "main">;
  activeCourseTargets?: Array<{ orderId: string; course: "starter" | "main" }>;
  currency: string;
  grossItemsMinor: number;
  serviceChargeMinor: number;
  grossTotalMinor: number;
  paidMinor: number;
  outstandingMinor: number;
  sharedPayableMinor?: number;
  checkout?: { providerId: string; mode: "demo_card" | "hosted" | "none"; environment?: "sandbox" | "production" };
  cashEnabled?: boolean;
  serviceButtons?: Partial<Record<"WATER" | "NAPKINS" | "CUTLERY" | "HIGH_CHAIR" | "TAKEAWAY" | "STAFF", boolean>>;
  orders: Array<{
    orderId: string;
    status: string;
    subtotalMinor: number;
    guestId?: string;
    guestName?: string;
    orderedByName?: string;
    shared?: boolean;
    lines: Array<{
      lineId?: string;
      name: string;
      quantity: number;
      availableQuantity?: number;
      paidQuantity?: number;
      unitPriceMinor?: number;
      extrasMinor?: number;
      modifiers: string[];
      drinkTiming?: GuestDrinkTiming | null;
      shares?: GuestShare[];
      lock?: "open" | "reserved" | "paid" | "waiting_for_runner" | "held";
    }>;
  }>;
  cashRequests?: Array<{ intentId: string; billAmountMinor: number; accountId: string | null; participantAuthUid?: string }>;
  tasks?: Array<{ taskId: string; orderId: string; name: string; quantity: number; status: string; stationName: string }>;
  accounts?: Array<{
    accountId: string;
    hosted?: boolean;
    cancelPending?: boolean;
    status: string;
    participantAuthUid: string;
    billAmountMinor: number;
    fullSelectionPriceMinor: number;
    lines: Array<{ name: string; quantity: number; orderId?: string; lineId?: string; shareParticipantId?: string; amountMinor?: number }>;
  }>;
}

export type GuestServiceKind = "CUTLERY" | "NAPKINS" | "WATER" | "STAFF" | "TAKEAWAY" | "HIGH_CHAIR" | "BILL" | "MISSING_ITEM" | "RETURN_DISH" | "COLD" | "WRONG" | "OTHER";

export type GuestComplaintKind = "MISSING_ITEM" | "RETURN_DISH" | "COLD" | "WRONG" | "OTHER";

export interface GuestComplaintInput {
  kind: GuestComplaintKind;
  note: string;
  remakeRequested: boolean;
  remakeDeclined?: boolean;
  requestId?: string;
  orderId?: string;
  lineId?: string;
}

export interface GuestServiceRequestRow {
  requestId?: string;
  complaint?: boolean;
  kind: GuestServiceKind;
  status: "PENDING" | "COMPLETED";
  requestedAtMs: number;
  note?: string;
}

export type GuestVoiceVisual = "idle" | "listening" | "thinking" | "speaking" | "unavailable";

export interface GuestVoiceHandlers {
  maySendMicrophone?: () => boolean;
  initiallyMuted?: boolean;
  onReady?: () => void;
  onSpeechStarted?: () => void;
  onSpeakingChanged?: (speaking: boolean) => void;
  onAssistantTranscript?: (text: string | null) => void;
  onGuestTranscript?: (text: string, final?: boolean, turnId?: string | null) => void;
  reviewSubmission?: () => { blocked: boolean; drinkTiming?: GuestDrinkTiming; quantityConfirmed?: boolean };
  onDishPreview?: (preview: { name: string; imageUrl: string } | null) => void;
  onOrderChanged?: () => void;
  onError?: (error: Error) => void;
}

export interface GuestMenuCategory {
  id: string;
  name: string;
  localizedNames?: Record<string, string>;
  sortOrder: number;
  parentCategoryId?: string | null;
}

export interface GuestChatMessage {
  goodbyeKey?: string;
  quickReplies?: string[];
  addConfirmation?: boolean;
  role: "GUEST" | "ASSISTANT";
  text: string;
  liveTurn?: number;
  menuInformationUnavailable: boolean;
  orderingUnavailable: boolean;
  assistantUnavailable: boolean;
}

export interface GuestMenuResult {
  transcriptPrivacy?: { storeTranscripts: boolean; transcriptRetentionDays: number };
  restaurantName: string;
  branchName: string | null;
  tableLabel: string;
  currency: string;
  themeId?: string;
  empty: boolean;
  categories: GuestMenuCategory[];
  items: GuestMenuItem[];
  messages: GuestChatMessage[];
  order?: GuestOrder | null;
}

export interface GuestAnswer {
  quickReplies?: string[];
  addConfirmation?: boolean;
  reply: string;
  groundingStatus: string;
  menuInformationUnavailable: boolean;
  orderingUnavailable: boolean;
  assistantUnavailable: boolean;
  sessionClosed: boolean;
  unsentCart?: GuestCartLine[];
  orderSubmitted?: boolean;
  orderConfirmationRequested?: boolean;
}

export interface AuthLike {
  authStateReady?: () => Promise<void>;
  currentUser: { isAnonymous: boolean } | null;
}

export function publicTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/g\/([^/]+)\/?$/);
  if (!match) return null;
  let token = match[1];
  try {
    token = decodeURIComponent(token);
  } catch {
    return null;
  }
  return TOKEN_PATTERN.test(token) ? token : null;
}

export function joinPayload(publicToken: string, displayName?: string) {
  return { publicToken, ...(displayName === undefined ? {} : { displayName }) };
}

export function menuPayload(sessionId: string, language?: string): { sessionId: string; language?: string } {
  return language ? { sessionId, language } : { sessionId };
}

export function assistantPayload(sessionId: string, message: string, language: string): {
  sessionId: string;
  message: string;
  language: string;
} {
  return { sessionId, message, language };
}

export async function ensureAnonymousGuest(auth: AuthLike, signIn: () => Promise<unknown>): Promise<"existing" | "created"> {
  if (auth.authStateReady) await auth.authStateReady();
  if (auth.currentUser?.isAnonymous) return "existing";
  if (auth.currentUser) {
    const error = new Error("Guest entry requires anonymous authentication.");
    (error as Error & { code: string }).code = "auth/permission-denied";
    throw error;
  }
  await signIn();
  return "created";
}

function errorParts(error: unknown): { code: string; message: string } {
  if (typeof error === "object" && error !== null) {
    const code = "code" in error && typeof error.code === "string" ? error.code : "";
    const message = "message" in error && typeof error.message === "string" ? error.message : "";
    return { code, message };
  }
  return { code: "", message: error instanceof Error ? error.message : "" };
}

function isNetworkError(code: string, message: string): boolean {
  const haystack = `${code} ${message}`.toLowerCase();
  return code.endsWith("unavailable")
    || haystack.includes("network")
    || haystack.includes("failed to fetch")
    || haystack.includes("offline")
    || haystack.includes("deadline");
}

export function classifyGuestError(error: unknown, stage: "join" | "menu" | "assistant"): GuestNotice {
  const { code, message } = errorParts(error);
  if (stage === "join" && code.endsWith("resource-exhausted")) return "table-full";
  if (isNetworkError(code, message)) return "network";
  if (message.includes("revoked")) return "revoked-token";
  if (message.includes("disabled") && message.toLowerCase().includes("token")) return "disabled-token";
  if (message.includes("not eligible")) return "ordering-disabled";
  if (message.includes("could not be loaded")) return "menu-failed";
  if (message.toLowerCase().includes("ask staff to open")) return "table-not-open";
  if (message.includes("not open")) return "session-closed";
  if (message.includes("menu assistant is unavailable")) return "assistant-unavailable";
  if (stage === "join") {
    if (code.endsWith("unauthenticated") || code.endsWith("permission-denied")) return "auth";
    if (code.endsWith("not-found") || code.endsWith("invalid-argument")) return "invalid-token";
    if (code.endsWith("failed-precondition") || code.endsWith("internal")) return "table-unavailable";
    return "network";
  }
  if (stage === "menu") {
    if (message.includes("not eligible")) return "ordering-disabled";
    if (code.endsWith("permission-denied") || code.endsWith("failed-precondition") || code.endsWith("not-found")) {
      return message.includes("not eligible") ? "ordering-disabled" : "table-unavailable";
    }
    return "menu-failed";
  }
  if (code.endsWith("unauthenticated") || code.endsWith("permission-denied")) return "auth";
  return "assistant-unavailable";
}

export function formatMenuPrice(price: number | null, currency: string, locale: string): string | null {
  if (price === null || !Number.isFinite(price)) return null;
  const code = /^[A-Z]{3}$/.test(currency) ? currency : "ILS";
  const intlLocale = ({ he: "he-IL", ru: "ru-RU", es: "es-ES", fr: "fr-FR", ar: "ar-IL" } as Record<string, string>)[locale] ?? "en-US";
  try {
    return new Intl.NumberFormat(intlLocale, { style: "currency", currency: code, currencyDisplay: "narrowSymbol", maximumFractionDigits: 2 }).format(price);
  } catch {
    return `${price} ${code}`;
  }
}

export function guestShellCompact(viewportWidth: number): boolean {
  return viewportWidth <= 480;
}

export interface GuestServices {
  saveLanguage?: (sessionId: string, language: string) => Promise<void>;
  ensureAnonymous: () => Promise<unknown>;
  join: (publicToken: string, displayName?: string, language?: string) => Promise<GuestJoinResult>;
  loadMenu: (sessionId: string, language?: string) => Promise<GuestMenuResult>;
  ask: (sessionId: string, message: string, language: string, drinkTiming?: GuestDrinkTiming, idempotencyKey?: string) => Promise<GuestAnswer>;
  addOrderLine?: (sessionId: string, input: GuestOrderInput) => Promise<GuestOrder>;
  loadOrder?: (sessionId: string) => Promise<GuestOrder>;
  saveDraftCart?: (sessionId: string, lines: GuestCartLine[]) => Promise<void>;
  loadTableView?: (sessionId: string) => Promise<GuestTableView>;
  subscribeGuestUpdates?: (sessionId: string, onChange: (change: "sync" | "offline" | "menu" | "bill") => void) => () => void;
  subscribeTableView?: (sessionId: string, onView: (view: GuestTableView) => void, onError?: () => void) => () => void;
  setSharedAllocation?: (
    sessionId: string,
    orderId: string,
    mode: "ALL" | "SUBSET",
    participantIds: string[],
    expectedVersion?: number,
  ) => Promise<void>;
  viewerId?: () => string | null;
  submitOrder?: (sessionId: string, idempotencyKey: string, drinkTiming?: GuestDrinkTiming, quantityConfirmed?: boolean) => Promise<{ orderId: string; grossTotalMinor: number }>;
  loadBill?: (sessionId: string) => Promise<GuestTableBill>;
  cancelReservation?: (accountId: string) => Promise<void>;
  requestPayment?: (
    sessionId: string,
    billAmountMinor: number,
    tipAmountMinor: 0,
    idempotencyKey: string,
    selections?: PaySelection[],
  ) => Promise<void>;
  cancelCashRequest?: (intentId: string) => Promise<void>;
  payplusCheckout?: (input: {sessionId: string; accountId?: string; selections?: PaySelection[]; billAmountMinor: number; idempotencyKey: string; returnPath?: string; resumeLink?: boolean; cancelLink?: boolean}) => Promise<{ url?: string; paid?: boolean; pending?: boolean; cancelPending?: boolean; released?: boolean }>;
  completeCheckout?: (
    sessionId: string,
    payment: {
      providerId: "demo";
      last4: string;
      simulateFailure?: boolean;
      billAmountMinor: number;
      selections?: PaySelection[];
      accountId?: string;
    },
    idempotencyKey: string,
  ) => Promise<void | { paymentId: string }>;
  requestService?: (sessionId: string, kind: GuestServiceKind, note?: string, idempotencyKey?: string) => Promise<void>;
  requestComplaint?: (sessionId: string, input: GuestComplaintInput, idempotencyKey?: string) => Promise<void | { requestId: string }>;
  cancelService?: (sessionId: string, kind: GuestServiceKind, requestId?: string) => Promise<void>;
  subscribeServiceRequests?: (sessionId: string, onRows: (rows: GuestServiceRequestRow[]) => void) => () => void;
  preparePlayback?: () => void;
  speakReply?: (sessionId: string) => Promise<void>;
  stopSpeech?: () => void;
  startVoice?: (sessionId: string, language: string, handlers: GuestVoiceHandlers) => Promise<void>;
  setVoiceMuted?: (muted: boolean) => void;
  stopVoice?: () => Promise<void>;
}
