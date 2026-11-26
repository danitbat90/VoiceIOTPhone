import {
  Timestamp,
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import type { KnowledgeKind, KnowledgeMode, RestaurantAiConfig, RestaurantKnowledgeEntry } from "./types";

function iso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  return typeof value === "string" ? value : "";
}

function isoOrNull(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  return typeof value === "string" ? value : null;
}

const strings = (value: unknown): string[] => Array.isArray(value) ? value.map(String) : [];

function boundedText(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

function sanitizeTags(values: string[]): string[] {
  return Array.from(new Set(values
    .map((value) => boundedText(value, 80))
    .filter(Boolean)))
    .slice(0, 30);
}

export function mapKnowledgeEntry(id: string, data: Record<string, unknown>): RestaurantKnowledgeEntry {
  const kind = ["FAQ", "POLICY", "DISH_STORY", "SERVICE_GUIDE", "GENERAL"].includes(String(data.kind))
    ? String(data.kind) as KnowledgeKind
    : "GENERAL";
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    branchId: data.branchId ? String(data.branchId) : null,
    kind,
    language: String(data.language ?? "he"),
    title: String(data.title ?? ""),
    content: String(data.content ?? ""),
    tags: strings(data.tags),
    active: data.active !== false,
    trustClass: "ADVISORY",
    sourceLabel: String(data.sourceLabel ?? "Restaurant knowledge base"),
    createdAt: iso(data.createdAt),
    updatedAt: iso(data.updatedAt ?? data.createdAt),
  };
}

export function defaultRestaurantAiConfig(restaurantId: string): RestaurantAiConfig {
  return {
    restaurantId,
    enabled: false,
    provider: "OPENAI",
    model: "gpt-4.1-mini",
    temperature: 0.1,
    voiceProvider: "OPENAI",
    realtimeModel: "gpt-realtime",
    realtimeVoice: "marin",
    transcriptionProvider: "OPENAI",
    transcriptionModel: "gpt-4o-transcribe",
    ttsProvider: "OPENAI",
    translationProvider: "OPENAI",
    translationModel: "gpt-5-mini",
    staffLanguage: "he",
    autoDetectLanguage: true,
    autoTranslateForStaff: true,
    knowledgeMode: "FIRESTORE",
    vectorStoreId: null,
    vectorFileId: null,
    vectorFileIds: {},
    knowledgeSyncStatus: "NOT_CONFIGURED",
    knowledgeSyncedAt: null,
    knowledgeSyncError: null,
    maxToolRounds: 4,
    updatedAt: "",
  };
}

export function mapRestaurantAiConfig(restaurantId: string, data: Record<string, unknown> | undefined): RestaurantAiConfig {
  const base = defaultRestaurantAiConfig(restaurantId);
  if (!data) return base;
  const knowledgeMode = ["FIRESTORE", "OPENAI_VECTOR", "HYBRID"].includes(String(data.knowledgeMode))
    ? String(data.knowledgeMode) as KnowledgeMode
    : base.knowledgeMode;
  const status = ["NOT_CONFIGURED", "PENDING", "READY", "ERROR"].includes(String(data.knowledgeSyncStatus))
    ? data.knowledgeSyncStatus as RestaurantAiConfig["knowledgeSyncStatus"]
    : base.knowledgeSyncStatus;
  return {
    restaurantId,
    enabled: data.enabled === true,
    provider: ["OPENAI", "GEMINI", "ANTHROPIC", "CUSTOM"].includes(String(data.provider))
      ? String(data.provider) as RestaurantAiConfig["provider"] : base.provider,
    model: String(data.model ?? base.model),
    temperature: Math.min(0.3, Math.max(0, Number(data.temperature ?? base.temperature))),
    voiceProvider: ["OPENAI", "ELEVENLABS", "DEEPGRAM", "GEMINI", "CUSTOM"].includes(String(data.voiceProvider))
      ? String(data.voiceProvider) as RestaurantAiConfig["voiceProvider"] : base.voiceProvider,
    realtimeModel: String(data.realtimeModel ?? base.realtimeModel),
    realtimeVoice: String(data.realtimeVoice ?? base.realtimeVoice),
    transcriptionProvider: ["OPENAI", "DEEPGRAM", "GEMINI", "CUSTOM"].includes(String(data.transcriptionProvider))
      ? String(data.transcriptionProvider) as RestaurantAiConfig["transcriptionProvider"] : base.transcriptionProvider,
    transcriptionModel: String(data.transcriptionModel ?? base.transcriptionModel),
    ttsProvider: ["OPENAI", "ELEVENLABS", "DEEPGRAM", "GEMINI", "CUSTOM"].includes(String(data.ttsProvider))
      ? String(data.ttsProvider) as RestaurantAiConfig["ttsProvider"] : base.ttsProvider,
    translationProvider: ["OPENAI", "GEMINI", "CUSTOM", "NONE"].includes(String(data.translationProvider))
      ? String(data.translationProvider) as RestaurantAiConfig["translationProvider"] : base.translationProvider,
    translationModel: String(data.translationModel ?? base.translationModel),
    staffLanguage: String(data.staffLanguage ?? base.staffLanguage),
    autoDetectLanguage: data.autoDetectLanguage !== false,
    autoTranslateForStaff: data.autoTranslateForStaff !== false,
    knowledgeMode,
    vectorStoreId: data.vectorStoreId ? String(data.vectorStoreId) : null,
    vectorFileId: data.vectorFileId ? String(data.vectorFileId) : null,
    vectorFileIds: data.vectorFileIds && typeof data.vectorFileIds === "object" && !Array.isArray(data.vectorFileIds)
      ? Object.fromEntries(Object.entries(data.vectorFileIds as Record<string, unknown>).map(([key, value]) => [key, String(value)]))
      : {},
    knowledgeSyncStatus: status,
    knowledgeSyncedAt: isoOrNull(data.knowledgeSyncedAt),
    knowledgeSyncError: data.knowledgeSyncError ? String(data.knowledgeSyncError) : null,
    maxToolRounds: Math.min(8, Math.max(1, Number(data.maxToolRounds ?? base.maxToolRounds))),
    updatedAt: iso(data.updatedAt),
  };
}

export function subscribeRestaurantKnowledge(
  db: Firestore,
  restaurantId: string,
  onChange: (rows: RestaurantKnowledgeEntry[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "restaurantKnowledge"), where("restaurantId", "==", restaurantId)),
    (snap) => onChange(snap.docs
      .map((row) => mapKnowledgeEntry(row.id, row.data({ serverTimestamps: "estimate" })))
      .sort((a, b) => a.kind.localeCompare(b.kind) || a.title.localeCompare(b.title))),
    (error) => onError?.(error),
  );
}

export async function createRestaurantKnowledgeEntry(
  db: Firestore,
  input: Omit<RestaurantKnowledgeEntry, "id" | "trustClass" | "createdAt" | "updatedAt">,
): Promise<string> {
  const ref = await addDoc(collection(db, "restaurantKnowledge"), {
    restaurantId: input.restaurantId,
    branchId: input.branchId,
    kind: input.kind,
    language: boundedText(input.language, 20) || "he",
    title: boundedText(input.title, 200),
    content: boundedText(input.content, 12000),
    tags: sanitizeTags(input.tags),
    active: input.active,
    trustClass: "ADVISORY",
    sourceLabel: boundedText(input.sourceLabel, 200) || "Restaurant knowledge base",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function updateRestaurantKnowledgeEntry(
  db: Firestore,
  id: string,
  patch: Partial<Pick<RestaurantKnowledgeEntry, "branchId" | "kind" | "language" | "title" | "content" | "tags" | "active" | "sourceLabel">>,
): Promise<void> {
  const safePatch: Record<string, unknown> = {};
  if (patch.branchId !== undefined) safePatch.branchId = patch.branchId;
  if (patch.kind !== undefined) safePatch.kind = patch.kind;
  if (patch.language !== undefined) safePatch.language = boundedText(patch.language, 20) || "he";
  if (patch.title !== undefined) safePatch.title = boundedText(patch.title, 200);
  if (patch.content !== undefined) safePatch.content = boundedText(patch.content, 12000);
  if (patch.tags !== undefined) safePatch.tags = sanitizeTags(patch.tags);
  if (patch.active !== undefined) safePatch.active = patch.active;
  if (patch.sourceLabel !== undefined) safePatch.sourceLabel = boundedText(patch.sourceLabel, 200) || "Restaurant knowledge base";
  await updateDoc(doc(db, "restaurantKnowledge", id), { ...safePatch, updatedAt: serverTimestamp() });
}

export async function deleteRestaurantKnowledgeEntry(db: Firestore, id: string): Promise<void> {
  await deleteDoc(doc(db, "restaurantKnowledge", id));
}

export function subscribeRestaurantAiConfig(
  db: Firestore,
  restaurantId: string,
  onChange: (config: RestaurantAiConfig) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    doc(db, "restaurantAiConfigs", restaurantId),
    (snap) => onChange(mapRestaurantAiConfig(restaurantId, snap.exists() ? snap.data({ serverTimestamps: "estimate" }) : undefined)),
    (error) => onError?.(error),
  );
}

export async function getRestaurantAiConfig(db: Firestore, restaurantId: string): Promise<RestaurantAiConfig> {
  const snap = await getDoc(doc(db, "restaurantAiConfigs", restaurantId));
  return mapRestaurantAiConfig(restaurantId, snap.exists() ? snap.data() : undefined);
}

export async function saveRestaurantAiConfig(
  db: Firestore,
  restaurantId: string,
  patch: Pick<RestaurantAiConfig,
    "enabled" | "provider" | "model" | "temperature" | "voiceProvider" | "realtimeModel" | "realtimeVoice"
    | "transcriptionProvider" | "transcriptionModel" | "ttsProvider" | "translationProvider" | "translationModel"
    | "staffLanguage" | "autoDetectLanguage" | "autoTranslateForStaff" | "knowledgeMode" | "maxToolRounds">,
): Promise<void> {
  const ref = doc(db, "restaurantAiConfigs", restaurantId);
  await setDoc(ref, {
    restaurantId,
    provider: patch.provider,
    enabled: patch.enabled,
    model: patch.model.trim() || (patch.provider === "GEMINI" ? "gemini-3.5-flash-lite" : "gpt-4.1-mini"),
    temperature: Math.min(0.3, Math.max(0, patch.temperature)),
    voiceProvider: patch.voiceProvider,
    realtimeModel: patch.realtimeModel.trim() || (patch.voiceProvider === "GEMINI" ? "gemini-3.1-flash-live-preview" : "gpt-realtime"),
    realtimeVoice: patch.realtimeVoice.trim() || (patch.voiceProvider === "GEMINI" ? "Aoede" : "marin"),
    transcriptionProvider: patch.transcriptionProvider,
    transcriptionModel: patch.transcriptionModel.trim() || (patch.transcriptionProvider === "GEMINI" ? "gemini-3.1-flash-live-preview" : "gpt-4o-transcribe"),
    ttsProvider: patch.ttsProvider,
    translationProvider: patch.translationProvider,
    translationModel: patch.translationModel.trim() || (patch.translationProvider === "GEMINI" ? "gemini-3.5-flash-lite" : "gpt-5-mini"),
    staffLanguage: patch.staffLanguage.trim() || "he",
    autoDetectLanguage: patch.autoDetectLanguage,
    autoTranslateForStaff: patch.autoTranslateForStaff,
    knowledgeMode: patch.knowledgeMode,
    maxToolRounds: Math.min(8, Math.max(1, Math.round(patch.maxToolRounds))),
    updatedAt: serverTimestamp(),
  }, { merge: true });
}

export async function requestKnowledgeVectorSync(db: Firestore, restaurantId: string, actorId: string): Promise<string> {
  const ref = await addDoc(collection(db, "knowledgeSyncRequests"), {
    restaurantId,
    actorId,
    status: "REQUESTED",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}
