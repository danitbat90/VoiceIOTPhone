import type { RestaurantInfoSettings, ServiceButtonSettings, ShiftHours, StationTimers } from "./gaiaSettings";

export type AccountRole = "PLATFORM_ADMIN" | "RESTAURANT_OWNER" | "SHIFT_MANAGER";
/** Historical actor values and station display contexts, never provisionable roles. */
export type UserRole = AccountRole | "HOSTESS" | "WAITER" | "KITCHEN_EMPLOYEE";

/** Independent staff membership of one account in one restaurant. */
export interface StaffMembership {
  restaurantId: string;
  role: "RESTAURANT_OWNER" | "SHIFT_MANAGER";
  branchId: string | null;
  active: boolean;
}

export interface UserProfile {
  uid: string;
  role: UserRole;
  displayName: string;
  email: string;
  active: boolean;
  restaurantIds: string[];
  restaurantId: string | null;
  branchId: string | null;
  /** Present only for accounts whose staff access differs per restaurant. */
  memberships?: StaffMembership[];
}

export interface RestaurantProfile {
  id: string;
  name: string;
  timezone: string;
  contactEmail: string;
  phone: string;
  active: boolean;
  conceptDescription: string;
  cuisineTypes: string[];
  serviceStyle: string;
  priceLevel: number;
  targetAudience: string;
  atmosphereTags: string[];
  website: string;
  logoUrl: string;
  primaryColor: string;
  /** Restaurant-wide palette. Missing values resolve to the original bronze theme. */
  themeId: string;
  defaultLanguage: string;
  stationDisplayLanguage?: "he" | "en" | "ar";
  /** Language GAIA Live Voice greets in before any guest language switch. */
  voiceStartLanguage: string;
  supportedLanguages: string[];
  currency: string;
  orderingEnabled: boolean;
  voiceEnabled: boolean;
  operatingMode: "SIMULATION" | "PILOT" | "PRODUCTION";
  /** Simulated card checkout also requires server capability. Cash is independent. */
  paymentProviderId: "none" | "demo";
  storeTranscripts: boolean;
  transcriptRetentionDays: number;
  timezoneConfigured: boolean;
  cashPaymentsEnabled: boolean;
  /** Owner PayPlus visibility. Missing values stay enabled so existing restaurants keep current behavior. */
  payplusPaymentsEnabled: boolean;
  approvalReminderMinutes: number;
  shiftHours: ShiftHours | null;
  dayCutoff: string | null;
  stationTimers: StationTimers;
  serviceRoutes?: Record<string, string>;
  serviceButtons: ServiceButtonSettings;
  restaurantInfo: RestaurantInfoSettings;
}

export interface Menu {
  id: string;
  restaurantId: string;
  name: string;
  currency: string;
  language: string;
  branchIds: string[];
  version: number;
  isDefault: boolean;
  active: boolean;
}

export type MenuTranslationStatus = "READY" | "ERROR" | "PENDING";

export interface MenuCategory {
  id: string;
  restaurantId: string;
  menuId: string;
  name: string;
  sortOrder: number;
  parentCategoryId: string | null;
  active: boolean;
  /** Cached guest names. `name` stays the Hebrew source. */
  localizedNames?: Record<string, string>;
  translationStatus?: MenuTranslationStatus;
  translationError?: string | null;
}

export type SpiceLevel = "NONE" | "MILD" | "MEDIUM" | "HOT" | "VERY_HOT";
export type MenuKnowledgeVerificationStatus = "UNKNOWN" | "PARTIAL" | "VERIFIED";
export type MenuStockStatus = "AVAILABLE" | "LIMITED" | "OUT_OF_STOCK" | "HIDDEN";

export interface MenuItem {
  id: string;
  restaurantId: string;
  menuId: string;
  categoryId: string;
  name: string;
  aliases: string[];
  /** Guest-facing names keyed by language. `name` stays the Hebrew kitchen name. */
  localizedNames?: Record<string, string>;
  description: string;
  /** Cached guest descriptions. `description` stays the Hebrew source. */
  localizedDescriptions?: Record<string, string>;
  translationStatus?: MenuTranslationStatus;
  translationError?: string | null;
  price: number;
  currency: string;
  imageUrl: string;
  ingredients: string[];
  ingredientDataStatus: MenuKnowledgeVerificationStatus;
  allergens: string[];
  mayContain: string[];
  allergenDataStatus: MenuKnowledgeVerificationStatus;
  dietaryTags: string[];
  flavorTags: string[];
  recommendationTags: string[];
  pairingItemIds: string[];
  spiceLevel: SpiceLevel;
  portionDescription: string;
  isAlcohol?: boolean;
  servesPeople: number;
  preparationTimeMin: number;
  preparationTimeMax: number;
  kitchenStation: string;
  preparationStationId?: string | null;
  branchId?: string | null;
  courseType: string;
  quickPreparation: boolean;
  available: boolean;
  stockStatus?: MenuStockStatus;
  stockLeft?: number | null;
}

export interface ModifierOption {
  id: string;
  name: string;
  priceDelta: number;
  available: boolean;
  localizedNames?: Record<string, string>;
}

export interface ModifierGroup {
  id: string;
  restaurantId: string;
  menuItemId: string;
  name: string;
  required: boolean;
  minSelections: number;
  maxSelections: number;
  options: ModifierOption[];
  localizedNames?: Record<string, string>;
  translationStatus?: MenuTranslationStatus;
  translationError?: string | null;
}

export interface MenuItemBranchSetting {
  id: string;
  restaurantId: string;
  branchId: string;
  menuItemId: string;
  available: boolean;
  stockStatus?: MenuStockStatus;
  stockLeft?: number | null;
  preparationTimeMin: number;
  preparationTimeMax: number;
  additionalDelayMinutes: number;
}

export type ConversationChannel = "TEXT" | "VOICE";
export type ConversationStatus = "ACTIVE" | "SUMMARIZED" | "CLOSED";
export type ConversationAgentStatus = "IDLE" | "WAITING" | "RESPONDING" | "NEEDS_HUMAN" | "ERROR";
export type ConversationMessageRole = "GUEST" | "ASSISTANT" | "SYSTEM" | "STAFF";
export type ConversationMessageSource = "DEVICE" | "AI" | "SYSTEM" | "MANAGER";
export type ConversationMessageVisibility = "PUBLIC" | "INTERNAL";
export type ConversationControlMode = "AI_ACTIVE" | "HUMAN_ACTIVE" | "PAUSED";
export type TranslationStatus = "PENDING" | "READY" | "NOT_NEEDED" | "ERROR";
export type AgentProviderName = "OPENAI" | "GEMINI" | "ANTHROPIC" | "CUSTOM";
export type VoiceProviderName = "OPENAI" | "ELEVENLABS" | "DEEPGRAM" | "GEMINI" | "CUSTOM";
export type TranscriptionProviderName = "OPENAI" | "DEEPGRAM" | "GEMINI" | "CUSTOM";
export type TtsProviderName = "OPENAI" | "ELEVENLABS" | "DEEPGRAM" | "GEMINI" | "CUSTOM";
export type TranslationProviderName = "OPENAI" | "GEMINI" | "CUSTOM" | "NONE";

export interface MessageTranslation {
  text: string;
  language: string;
  provider: TranslationProviderName;
}

export interface VoiceMessageMetadata {
  provider: VoiceProviderName | TranscriptionProviderName;
  providerItemId: string | null;
  voiceTurnId: string | null;
  transcriptFinal: boolean;
}

export type KnowledgeKind = "FAQ" | "POLICY" | "DISH_STORY" | "SERVICE_GUIDE" | "GENERAL";
export type KnowledgeTrustClass = "ADVISORY";

export interface RestaurantKnowledgeEntry {
  id: string;
  restaurantId: string;
  branchId: string | null;
  kind: KnowledgeKind;
  language: string;
  title: string;
  content: string;
  tags: string[];
  active: boolean;
  trustClass: KnowledgeTrustClass;
  sourceLabel: string;
  createdAt: string;
  updatedAt: string;
}

export type KnowledgeMode = "FIRESTORE" | "OPENAI_VECTOR" | "HYBRID";

export interface RestaurantAiConfig {
  restaurantId: string;
  enabled: boolean;
  provider: AgentProviderName;
  model: string;
  temperature: number;
  voiceProvider: VoiceProviderName;
  realtimeModel: string;
  realtimeVoice: string;
  transcriptionProvider: TranscriptionProviderName;
  transcriptionModel: string;
  ttsProvider: TtsProviderName;
  translationProvider: TranslationProviderName;
  translationModel: string;
  staffLanguage: string;
  autoDetectLanguage: boolean;
  autoTranslateForStaff: boolean;
  knowledgeMode: KnowledgeMode;
  vectorStoreId: string | null;
  vectorFileId: string | null;
  vectorFileIds?: Record<string, string>;
  knowledgeSyncStatus: "NOT_CONFIGURED" | "PENDING" | "READY" | "ERROR";
  knowledgeSyncedAt: string | null;
  knowledgeSyncError: string | null;
  maxToolRounds: number;
  updatedAt: string;
}

export type AgentEvidenceTrust = "CANONICAL" | "ADVISORY" | "SESSION";
export type AgentEvidenceSource = "FIRESTORE" | "FIRESTORE_KB" | "OPENAI_VECTOR" | "SESSION";

export interface AgentGroundingEvidence {
  evidenceId: string;
  trust: AgentEvidenceTrust;
  source: AgentEvidenceSource;
  sourceId: string;
  label: string;
  fieldPaths: string[];
}

export interface ConversationSummary {
  guestCount: number | null;
  preferences: string[];
  allergies: string[];
  dietaryRequirements: string[];
  budgetPerGuest: number | null;
  specialRequests: string[];
  summaryText: string;
  requiresHumanReview: boolean;
}

export interface ConversationMenuFocus {
  primaryMenuItemId: string | null;
  primaryMenuItemName: string | null;
  candidates: { menuItemId: string; name: string }[];
  sourceAssistantMessageId: string;
  updatedAt: string | null;
}

export interface ConversationSession {
  id: string;
  restaurantId: string;
  branchId: string;
  tableId: string;
  deviceId: string | null;
  /** Auth UID that owns this device session; must match the signed-in device UID. */
  deviceAuthUid: string | null;
  channel: ConversationChannel;
  status: ConversationStatus;
  language: string;
  languageMode: "AUTO" | "LOCKED";
  currentGuestLanguage: string;
  lastDetectedLanguage: string | null;
  staffLanguage: string;
  transcript: string;
  summary: ConversationSummary;
  conversationFocus: ConversationMenuFocus | null;
  orderDraftId: string | null;
  agentStatus: ConversationAgentStatus;
  controlMode: ConversationControlMode;
  controlRevision: number;
  humanOwnerId: string | null;
  takenOverAt: string | null;
  resumedAt: string | null;
  lastControlActorId: string | null;
  activeAgentRunId: string | null;
  lastMessageAt: string | null;
  lastMessagePreview: string;
  lastMessageRole: ConversationMessageRole | null;
  lastMessageId: string | null;
  /** Latest public GUEST message id; used when resuming AI after staff/assistant turns. */
  lastGuestMessageId: string | null;
  messageCount: number;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationInternalNote {
  id: string;
  sessionId: string;
  content: string;
  actorId: string;
  createdAt: string;
}

export interface AgentRunDebug {
  id: string;
  sessionId: string;
  triggerType: "GUEST_MESSAGE" | "MANAGER_RESUME";
  triggerId: string;
  anchorMessageId: string | null;
  status: string;
  provider: string;
  model: string;
  providerResponseId: string;
  toolRounds: number;
  toolTrace: { name: string; evidenceIds: string[] }[];
  providerCallCount: number;
  providerLatencyMs: number;
  recoveryAttempts: number;
  combinedStructuredOutput: boolean;
  combinedCompatibilityFallbacks: number;
  modelFallbackCount: number;
  modelCooldownSkips: number;
  menuCatalogCacheStatus: "UNUSED" | "HIT" | "MISS" | "REFRESH" | "WAITED_FOR_REFRESH";
  menuCatalogCacheAgeMs: number;
  temperature: number | null;
  safetyIntervention: string | null;
  groundingStatus: "GROUNDED" | "NEEDS_CLARIFICATION" | "NEEDS_HUMAN" | null;
  evidenceIds: string[];
  grounding: AgentGroundingEvidence[];
  actionCount: number;
  error: string | null;
  createdAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface ConversationMessage {
  id: string;
  sessionId: string;
  role: ConversationMessageRole;
  source: ConversationMessageSource;
  visibility: ConversationMessageVisibility;
  channel: ConversationChannel;
  content: string;
  originalText: string;
  originalLanguage: string | null;
  detectedLanguage: string | null;
  responseLanguage: string | null;
  staffTranslation: MessageTranslation | null;
  guestTranslation: MessageTranslation | null;
  translationStatus: TranslationStatus;
  translationError: string | null;
  voice: VoiceMessageMetadata | null;
  clientMessageId: string;
  actorId: string | null;
  createdAt: string;
  transcriptStored?: boolean;
  storeTranscriptsApplied?: boolean;
  transcriptRetentionDaysApplied?: number | null;
  expiresAt?: string | null;
  privacyScrubbedAt?: string | null;
  privacyCleanupPending?: boolean;
  groundingStatus?: "GROUNDED" | "NEEDS_CLARIFICATION" | "NEEDS_HUMAN";
  grounding?: AgentGroundingEvidence[];
}

export type AgentIntent =
  | "GREETING"
  | "MENU_QUESTION"
  | "RECOMMENDATION"
  | "ADD_ITEM"
  | "CHANGE_ITEM"
  | "REMOVE_ITEM"
  | "ORDER_REVIEW"
  | "CONFIRM_ORDER"
  | "SERVICE_REQUEST"
  | "HUMAN_HELP"
  | "OTHER";

export type AgentAction =
  | { type: "ADD_ITEM"; menuItemId: string; quantity: number; modifierOptionIds: string[]; specialInstructions: string; authorizationMessageId: string }
  | { type: "REMOVE_ITEM"; lineId: string; authorizationMessageId: string }
  | { type: "UPDATE_QUANTITY"; lineId: string; quantity: number; authorizationMessageId: string }
  | { type: "SET_GUEST_NOTES"; notes: string; authorizationMessageId: string }
  | { type: "REQUEST_ORDER_CONFIRMATION" }
  | { type: "CONFIRM_ORDER"; authorizationMessageId: string }
  | { type: "REQUEST_HUMAN"; reason: string }
  | { type: "NOOP" };

export interface AgentMenuItemContext {
  id: string;
  name: string;
  aliases: string[];
  description: string;
  categoryId: string;
  price: number;
  currency: string;
  ingredients: string[];
  ingredientDataStatus: MenuKnowledgeVerificationStatus;
  allergens: string[];
  mayContain: string[];
  allergenDataStatus: MenuKnowledgeVerificationStatus;
  dietaryTags: string[];
  flavorTags: string[];
  recommendationTags: string[];
  spiceLevel: SpiceLevel;
  preparationTimeMin: number;
  preparationTimeMax: number;
  additionalDelayMinutes: number;
  modifierGroups: ModifierGroup[];
}

export interface AgentTurnContext {
  restaurant: Pick<RestaurantProfile, "id" | "name" | "conceptDescription" | "cuisineTypes" | "serviceStyle" | "priceLevel" | "targetAudience" | "atmosphereTags" | "defaultLanguage" | "supportedLanguages" | "currency" | "active" | "orderingEnabled" | "operatingMode">;
  branch: Pick<BranchProfile, "id" | "name" | "active" | "timezone" | "kitchenStatus" | "estimatedWaitMinutes" | "orderingEnabled" | "weeklyHours">;
  table: Pick<TableProfile, "id" | "label" | "active">;
  session: ConversationSession;
  recentMessages: ConversationMessage[];
  internalNotes: ConversationInternalNote[];
  orderDraft: OrderDraft | null;
  aiConfig?: RestaurantAiConfig;
  availableMenuItems?: AgentMenuItemContext[];
}


export interface AgentSummaryPatch {
  guestCount?: number | null;
  preferences?: string[];
  allergies?: string[];
  dietaryRequirements?: string[];
  budgetPerGuest?: number | null;
  specialRequests?: string[];
  summaryText?: string;
  requiresHumanReview?: boolean;
}

export interface AgentTurnResult {
  reply: string;
  intent: AgentIntent;
  requiresClarification: boolean;
  requiresHumanReview: boolean;
  groundingStatus: "GROUNDED" | "NEEDS_CLARIFICATION" | "NEEDS_HUMAN";
  evidenceIds: string[];
  actions: AgentAction[];
  summaryPatch?: AgentSummaryPatch;
}

export interface OrderModifierSnapshot {
  groupId: string;
  groupName: string;
  optionId: string;
  optionName: string;
  priceDelta: number;
}

export interface OrderLineItem {
  lineId: string;
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  modifiers: OrderModifierSnapshot[];
  specialInstructions: string;
  lineTotal: number;
}

export type OrderDraftStatus =
  | "DRAFT"
  | "PENDING_CONFIRMATION"
  | "CONFIRMED"
  | "SUBMITTED"
  | "ACCEPTED"
  | "PREPARING"
  | "READY"
  | "SERVED"
  | "CANCELLED";

export interface OrderDraft {
  id: string;
  restaurantId: string;
  branchId: string;
  tableId: string;
  tableLabel: string;
  conversationSessionId: string | null;
  status: OrderDraftStatus;
  currency: string;
  items: OrderLineItem[];
  subtotal: number;
  guestNotes: string;
  guestConfirmed: boolean;
  confirmedAt: string | null;
  statusUpdatedAt: string;
  lastTransitionId: string;
  createdAt: string;
  updatedAt: string;
}

/** `BUSY` remains for the existing console. Phone ordering treats only `OPEN` as accepting new orders. */
export type KitchenStatus = "OPEN" | "BUSY" | "PAUSED" | "CLOSED";
export type Weekday = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export interface OperatingWindow {
  open: string;
  close: string;
}

export type WeeklyOperatingHours = Record<Weekday, OperatingWindow[]>;

export interface BranchProfile {
  id: string;
  restaurantId: string;
  name: string;
  address: string;
  timezone: string;
  active: boolean;
  orderingEnabled: boolean;
  kitchenStatus: KitchenStatus;
  estimatedWaitMinutes: number;
  weeklyHours: WeeklyOperatingHours;
}

export type TableEntryTokenState = "ACTIVE" | "DISABLED" | "REVOKED";

export type TableArea = "INSIDE" | "PATIO" | `CUSTOM:${string}`;
export type TableShape = "ROUND" | "SQUARE" | "RECTANGLE";
export type TableSize = "SMALL" | "MEDIUM" | "LARGE";
export interface TableSettings {
  label: string;
  seats: number;
  tableShape: TableShape;
  tableSize: TableSize;
}

export interface TableProfile {
  id: string;
  restaurantId: string;
  branchId: string;
  label: string;
  active: boolean;
  /** Seating area when staff have configured one. Missing layout is not inferred. */
  area: TableArea | null;
  seats?: number | null;
  tableShape?: TableShape;
  tableSize?: TableSize;
  /** Percentage across the area map, 0–100, only when staff saved a position. */
  posX: number | null;
  posY: number | null;
  /** Present only when staff can already read the table. Never written by the client. */
  publicToken: string | null;
  publicTokenState: TableEntryTokenState | null;
}

export function calculateLineTotal(line: Pick<OrderLineItem, "quantity" | "unitPrice" | "modifiers">): number {
  const modifiers = line.modifiers.reduce((sum, option) => sum + option.priceDelta, 0);
  return Math.round((line.unitPrice + modifiers) * line.quantity * 100) / 100;
}

export function calculateOrderSubtotal(items: OrderLineItem[]): number {
  return Math.round(items.reduce((sum, item) => sum + calculateLineTotal(item), 0) * 100) / 100;
}

export function canTransitionOrder(from: OrderDraftStatus, to: OrderDraftStatus): boolean {
  return (from === "DRAFT" && (to === "PENDING_CONFIRMATION" || to === "CANCELLED"))
    || (from === "PENDING_CONFIRMATION" && (to === "CONFIRMED" || to === "DRAFT" || to === "CANCELLED"))
    || (from === "CONFIRMED" && (to === "SUBMITTED" || to === "CANCELLED"))
    || (from === "SUBMITTED" && (to === "ACCEPTED" || to === "CANCELLED"))
    || (from === "ACCEPTED" && (to === "PREPARING" || to === "CANCELLED"))
    || (from === "PREPARING" && to === "READY")
    || (from === "READY" && to === "SERVED");
}

export function validateModifierSelections(groups: ModifierGroup[], selected: OrderModifierSnapshot[]): string[] {
  const errors: string[] = [];
  for (const group of groups) {
    const choices = selected.filter((choice) => choice.groupId === group.id);
    if (choices.length < group.minSelections || (group.required && choices.length === 0)) {
      errors.push(`${group.name}: at least ${Math.max(1, group.minSelections)} selection is required`);
    }
    if (choices.length > group.maxSelections) errors.push(`${group.name}: too many selections`);
    for (const choice of choices) {
      const option = group.options.find((candidate) => candidate.id === choice.optionId);
      if (!option?.available) errors.push(`${group.name}: ${choice.optionName} is unavailable`);
    }
  }
  return errors;
}
