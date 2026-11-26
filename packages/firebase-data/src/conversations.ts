import {
  Timestamp,
  collection,
  doc,
  getDoc,
  increment,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import { httpsCallable, type Functions } from "firebase/functions";
import type {
  AgentRunDebug,
  ConversationAgentStatus,
  ConversationControlMode,
  ConversationInternalNote,
  ConversationMessage,
  ConversationMessageRole,
  ConversationMessageSource,
  ConversationMessageVisibility,
  ConversationSession,
  ConversationSummary,
  VoiceMessageMetadata,
  VoiceProviderName,
  TranscriptionProviderName,
} from "./types";
import {
  assertFinalVoiceTranscript,
  resolveVoiceTurnId,
  voiceMessageIdempotencyKey,
} from "./voiceTurn";

function iso(value: unknown): string {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string") return value;
  return new Date(0).toISOString();
}

function isoOrNull(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === "string") return value;
  return null;
}

const EMPTY_SUMMARY: ConversationSummary = {
  guestCount: null,
  preferences: [],
  allergies: [],
  dietaryRequirements: [],
  budgetPerGuest: null,
  specialRequests: [],
  summaryText: "",
  requiresHumanReview: false,
};

function mapSummary(value: unknown): ConversationSummary {
  const data = (value ?? {}) as Partial<ConversationSummary>;
  return {
    guestCount: typeof data.guestCount === "number" ? data.guestCount : null,
    preferences: Array.isArray(data.preferences) ? data.preferences.map(String) : [],
    allergies: Array.isArray(data.allergies) ? data.allergies.map(String) : [],
    dietaryRequirements: Array.isArray(data.dietaryRequirements) ? data.dietaryRequirements.map(String) : [],
    budgetPerGuest: typeof data.budgetPerGuest === "number" ? data.budgetPerGuest : null,
    specialRequests: Array.isArray(data.specialRequests) ? data.specialRequests.map(String) : [],
    summaryText: String(data.summaryText ?? ""),
    requiresHumanReview: data.requiresHumanReview === true,
  };
}

function controlMode(value: unknown): ConversationControlMode {
  return (["AI_ACTIVE", "HUMAN_ACTIVE", "PAUSED"] as const).includes(value as ConversationControlMode)
    ? value as ConversationControlMode
    : "AI_ACTIVE";
}

function mapConversationFocus(value: unknown): ConversationSession["conversationFocus"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const rawCandidates = Array.isArray(row.candidates) ? row.candidates : [];
  const candidates = rawCandidates.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const candidate = entry as Record<string, unknown>;
    const menuItemId = String(candidate.menuItemId ?? "").trim();
    if (!menuItemId) return [];
    return [{ menuItemId, name: String(candidate.name ?? "") }];
  }).slice(0, 8);
  const sourceAssistantMessageId = String(row.sourceAssistantMessageId ?? "").trim();
  if (!sourceAssistantMessageId || candidates.length === 0) return null;
  const primaryMenuItemId = row.primaryMenuItemId ? String(row.primaryMenuItemId) : null;
  return {
    primaryMenuItemId,
    primaryMenuItemName: row.primaryMenuItemName ? String(row.primaryMenuItemName) : null,
    candidates,
    sourceAssistantMessageId,
    updatedAt: isoOrNull(row.updatedAt),
  };
}

export function mapConversationSession(id: string, data: Record<string, unknown>): ConversationSession {
  return {
    id,
    restaurantId: String(data.restaurantId ?? ""),
    branchId: String(data.branchId ?? ""),
    tableId: String(data.tableId ?? ""),
    deviceId: data.deviceId ? String(data.deviceId) : null,
    deviceAuthUid: data.deviceAuthUid ? String(data.deviceAuthUid) : null,
    channel: data.channel === "VOICE" ? "VOICE" : "TEXT",
    status: data.status === "SUMMARIZED" || data.status === "CLOSED" ? data.status : "ACTIVE",
    language: String(data.language ?? "he"),
    languageMode: data.languageMode === "LOCKED" ? "LOCKED" : "AUTO",
    currentGuestLanguage: String(data.currentGuestLanguage ?? data.language ?? "he"),
    lastDetectedLanguage: data.lastDetectedLanguage ? String(data.lastDetectedLanguage) : null,
    staffLanguage: String(data.staffLanguage ?? data.language ?? "he"),
    transcript: String(data.transcript ?? ""),
    summary: mapSummary(data.summary ?? EMPTY_SUMMARY),
    conversationFocus: mapConversationFocus(data.conversationFocus),
    orderDraftId: data.orderDraftId ? String(data.orderDraftId) : null,
    agentStatus: (["IDLE", "WAITING", "RESPONDING", "NEEDS_HUMAN", "ERROR"] as const).includes(
      data.agentStatus as ConversationAgentStatus,
    ) ? data.agentStatus as ConversationAgentStatus : "IDLE",
    controlMode: controlMode(data.controlMode),
    controlRevision: Math.max(0, Number(data.controlRevision ?? 0)),
    humanOwnerId: data.humanOwnerId ? String(data.humanOwnerId) : null,
    takenOverAt: isoOrNull(data.takenOverAt),
    resumedAt: isoOrNull(data.resumedAt),
    lastControlActorId: data.lastControlActorId ? String(data.lastControlActorId) : null,
    activeAgentRunId: data.activeAgentRunId ? String(data.activeAgentRunId) : null,
    lastMessageAt: isoOrNull(data.lastMessageAt),
    lastMessagePreview: String(data.lastMessagePreview ?? ""),
    lastMessageRole: (["GUEST", "ASSISTANT", "SYSTEM", "STAFF"] as const).includes(
      data.lastMessageRole as ConversationMessageRole,
    ) ? data.lastMessageRole as ConversationMessageRole : null,
    lastMessageId: data.lastMessageId ? String(data.lastMessageId) : null,
    lastGuestMessageId: data.lastGuestMessageId ? String(data.lastGuestMessageId) : null,
    messageCount: Math.max(0, Number(data.messageCount ?? 0)),
    closedAt: isoOrNull(data.closedAt),
    createdAt: iso(data.createdAt),
    updatedAt: iso(data.updatedAt ?? data.createdAt),
  };
}

function mapGrounding(value: unknown): NonNullable<ConversationMessage["grounding"]> {
  return Array.isArray(value) ? value.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const row = entry as Record<string, unknown>;
    const trust = ["CANONICAL", "ADVISORY", "SESSION"].includes(String(row.trust)) ? String(row.trust) as "CANONICAL" | "ADVISORY" | "SESSION" : "ADVISORY";
    const source = ["FIRESTORE", "FIRESTORE_KB", "OPENAI_VECTOR", "SESSION"].includes(String(row.source)) ? String(row.source) as "FIRESTORE" | "FIRESTORE_KB" | "OPENAI_VECTOR" | "SESSION" : "FIRESTORE_KB";
    return [{
      evidenceId: String(row.evidenceId ?? ""), trust, source, sourceId: String(row.sourceId ?? ""),
      label: String(row.label ?? "Source"), fieldPaths: Array.isArray(row.fieldPaths) ? row.fieldPaths.map(String) : [],
    }];
  }) : [];
}

function mapVoiceMetadata(row: Record<string, unknown>): VoiceMessageMetadata {
  const providerItemId = row.providerItemId ? String(row.providerItemId) : null;
  const voiceTurnId = row.voiceTurnId
    ? String(row.voiceTurnId)
    : providerItemId;
  return {
    provider: String(row.provider ?? "OPENAI") as NonNullable<ConversationMessage["voice"]>["provider"],
    providerItemId,
    voiceTurnId,
    transcriptFinal: row.transcriptFinal === true,
  };
}

function mapConversationMessage(id: string, sessionId: string, data: Record<string, unknown>): ConversationMessage {
  const role = (["GUEST", "ASSISTANT", "SYSTEM", "STAFF"] as const).includes(
    data.role as ConversationMessageRole,
  ) ? data.role as ConversationMessageRole : "SYSTEM";
  const source = (["DEVICE", "AI", "SYSTEM", "MANAGER"] as const).includes(
    data.source as ConversationMessageSource,
  ) ? data.source as ConversationMessageSource : "SYSTEM";
  const visibility = (["PUBLIC", "INTERNAL"] as const).includes(
    data.visibility as ConversationMessageVisibility,
  ) ? data.visibility as ConversationMessageVisibility : "PUBLIC";
  const mapTranslation = (value: unknown): ConversationMessage["staffTranslation"] => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const row = value as Record<string, unknown>;
    const provider = ["OPENAI", "GEMINI", "CUSTOM", "NONE"].includes(String(row.provider))
      ? String(row.provider) as NonNullable<ConversationMessage["staffTranslation"]>["provider"]
      : "CUSTOM";
    const text = String(row.text ?? "");
    const language = String(row.language ?? "");
    return text && language ? { text, language, provider } : null;
  };
  const translationStatus = ["PENDING", "READY", "NOT_NEEDED", "ERROR"].includes(String(data.translationStatus))
    ? data.translationStatus as ConversationMessage["translationStatus"]
    : "NOT_NEEDED";
  const voice = data.voice && typeof data.voice === "object" && !Array.isArray(data.voice)
    ? mapVoiceMetadata(data.voice as Record<string, unknown>)
    : null;
  return {
    id,
    sessionId,
    role,
    source,
    visibility,
    channel: data.channel === "VOICE" ? "VOICE" : "TEXT",
    content: String(data.content ?? ""),
    originalText: String(data.originalText ?? data.content ?? ""),
    originalLanguage: data.originalLanguage ? String(data.originalLanguage) : null,
    detectedLanguage: data.detectedLanguage ? String(data.detectedLanguage) : null,
    responseLanguage: data.responseLanguage ? String(data.responseLanguage) : null,
    staffTranslation: mapTranslation(data.staffTranslation),
    guestTranslation: mapTranslation(data.guestTranslation),
    translationStatus,
    translationError: data.translationError ? String(data.translationError) : null,
    voice,
    clientMessageId: String(data.clientMessageId ?? id),
    actorId: data.actorId ? String(data.actorId) : null,
    createdAt: iso(data.createdAt),
    transcriptStored: data.transcriptStored === true,
    storeTranscriptsApplied: data.storeTranscriptsApplied === true,
    transcriptRetentionDaysApplied: typeof data.transcriptRetentionDaysApplied === "number"
      ? data.transcriptRetentionDaysApplied
      : null,
    expiresAt: isoOrNull(data.expiresAt),
    privacyScrubbedAt: isoOrNull(data.privacyScrubbedAt),
    privacyCleanupPending: data.privacyCleanupPending === true,
    groundingStatus: ["GROUNDED", "NEEDS_CLARIFICATION", "NEEDS_HUMAN"].includes(String(data.groundingStatus))
      ? String(data.groundingStatus) as ConversationMessage["groundingStatus"]
      : undefined,
    grounding: mapGrounding(data.grounding),
  };
}

function mapInternalNote(id: string, sessionId: string, data: Record<string, unknown>): ConversationInternalNote {
  return {
    id,
    sessionId,
    content: String(data.content ?? ""),
    actorId: String(data.actorId ?? ""),
    createdAt: iso(data.createdAt),
  };
}

function mapAgentRun(id: string, sessionId: string, data: Record<string, unknown>): AgentRunDebug {
  const groundingStatus = ["GROUNDED", "NEEDS_CLARIFICATION", "NEEDS_HUMAN"].includes(String(data.groundingStatus))
    ? String(data.groundingStatus) as AgentRunDebug["groundingStatus"] : null;
  return {
    id, sessionId,
    triggerType: data.triggerType === "MANAGER_RESUME" ? "MANAGER_RESUME" : "GUEST_MESSAGE",
    triggerId: String(data.triggerId ?? ""),
    anchorMessageId: data.anchorMessageId ? String(data.anchorMessageId) : null,
    status: String(data.status ?? ""), provider: String(data.provider ?? ""), model: String(data.model ?? ""),
    providerResponseId: String(data.providerResponseId ?? ""), toolRounds: Number(data.toolRounds ?? 0),
    providerCallCount: Number(data.providerCallCount ?? 0),
    providerLatencyMs: Number(data.providerLatencyMs ?? 0),
    recoveryAttempts: Number(data.recoveryAttempts ?? 0),
    combinedStructuredOutput: data.combinedStructuredOutput === true,
    combinedCompatibilityFallbacks: Number(data.combinedCompatibilityFallbacks ?? 0),
    modelFallbackCount: Number(data.modelFallbackCount ?? 0),
    modelCooldownSkips: Number(data.modelCooldownSkips ?? 0),
    menuCatalogCacheStatus: ["UNUSED", "HIT", "MISS", "REFRESH", "WAITED_FOR_REFRESH"].includes(String(data.menuCatalogCacheStatus))
      ? String(data.menuCatalogCacheStatus) as AgentRunDebug["menuCatalogCacheStatus"]
      : "UNUSED",
    menuCatalogCacheAgeMs: Number(data.menuCatalogCacheAgeMs ?? 0),
    toolTrace: Array.isArray(data.toolTrace) ? data.toolTrace.map((entry) => {
      const row = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
      return { name: String(row.name ?? ""), evidenceIds: Array.isArray(row.evidenceIds) ? row.evidenceIds.map(String) : [] };
    }).filter((entry) => entry.name) : [],
    temperature: typeof data.temperature === "number" ? data.temperature : null,
    safetyIntervention: data.safetyIntervention ? String(data.safetyIntervention) : null, groundingStatus,
    evidenceIds: Array.isArray(data.evidenceIds) ? data.evidenceIds.map(String) : [],
    grounding: mapGrounding(data.grounding), actionCount: Number(data.actionCount ?? 0),
    error: data.error ? String(data.error) : null, createdAt: iso(data.createdAt), completedAt: isoOrNull(data.completedAt),
    updatedAt: iso(data.updatedAt ?? data.createdAt),
  };
}

function sortSessions(rows: ConversationSession[]): ConversationSession[] {
  return [...rows].sort((a, b) => {
    const aTime = a.lastMessageAt ?? a.updatedAt ?? a.createdAt;
    const bTime = b.lastMessageAt ?? b.updatedAt ?? b.createdAt;
    return bTime.localeCompare(aTime);
  });
}

/**
 * Subscribe to restaurant conversation sessions.
 *
 * @remarks `branchId` is mandatory for shift-manager callers. Omitting it is
 * supported only for restaurant owners and platform administrators.
 */
export function subscribeConversationSessions(
  db: Firestore,
  input: { restaurantId: string; branchId?: string | null },
  onChange: (rows: ConversationSession[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const source = input.branchId
    ? query(
      collection(db, "conversationSessions"),
      where("restaurantId", "==", input.restaurantId),
      where("branchId", "==", input.branchId),
    )
    : query(collection(db, "conversationSessions"), where("restaurantId", "==", input.restaurantId));
  return onSnapshot(
    source,
    (snap) => onChange(sortSessions(snap.docs.map((row) => mapConversationSession(row.id, row.data({ serverTimestamps: "estimate" }))))),
    (error) => onError?.(error),
  );
}

export function subscribeDeviceConversationSessions(
  db: Firestore,
  device: { id: string; restaurantId: string; branchId: string; tableId: string },
  onChange: (rows: ConversationSession[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(db, "conversationSessions"),
      where("restaurantId", "==", device.restaurantId),
      where("branchId", "==", device.branchId),
      where("tableId", "==", device.tableId),
      where("deviceId", "==", device.id),
    ),
    (snap) => onChange(sortSessions(snap.docs.map((row) => mapConversationSession(row.id, row.data({ serverTimestamps: "estimate" }))))),
    (error) => onError?.(error),
  );
}

export function subscribeConversationMessages(
  db: Firestore,
  sessionId: string,
  onChange: (rows: ConversationMessage[]) => void,
  onError?: (error: Error) => void,
  access?: { deviceAuthUid: string } | { restaurantId: string; branchId?: string | null },
): Unsubscribe {
  // Device and staff list rules authorize via denormalized message fields.
  // Unfiltered collection listens hit emulator "evaluation error" denials when
  // the parent session is missing or when resource-based rules lack a matching
  // equality filter.
  const messages = collection(db, "conversationSessions", sessionId, "messages");
  let source = query(messages);
  if (access && "deviceAuthUid" in access) {
    if (typeof access.deviceAuthUid !== "string" || !access.deviceAuthUid) {
      throw new Error("subscribeConversationMessages requires a string deviceAuthUid.");
    }
    source = query(messages, where("deviceAuthUid", "==", access.deviceAuthUid));
  } else if (access && "restaurantId" in access) {
    if (typeof access.restaurantId !== "string" || !access.restaurantId) {
      throw new Error("subscribeConversationMessages requires a string restaurantId.");
    }
    source = access.branchId
      ? query(
        messages,
        where("restaurantId", "==", access.restaurantId),
        where("branchId", "==", access.branchId),
      )
      : query(messages, where("restaurantId", "==", access.restaurantId));
  }
  return onSnapshot(
    source,
    (snap) => onChange(
      snap.docs
        .map((row) => mapConversationMessage(
          row.id,
          sessionId,
          row.data({ serverTimestamps: "estimate" }) as Record<string, unknown>,
        ))
        .filter((row) => row.visibility === "PUBLIC")
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    ),
    (error) => onError?.(error),
  );
}

export function subscribePublicConversationMessages(
  db: Firestore,
  sessionId: string,
  deviceAuthUid: string,
  onChange: (rows: ConversationMessage[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (typeof deviceAuthUid !== "string" || !deviceAuthUid) {
    throw new Error("subscribePublicConversationMessages requires deviceAuthUid.");
  }
  if (typeof onChange !== "function") {
    throw new Error("subscribePublicConversationMessages requires an onChange callback.");
  }
  return subscribeConversationMessages(db, sessionId, onChange, onError, { deviceAuthUid });
}

export function subscribeConversationAgentRuns(
  db: Firestore,
  sessionId: string,
  onChange: (rows: AgentRunDebug[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "conversationSessions", sessionId, "agentRuns"), orderBy("createdAt", "desc")),
    (snap) => onChange(snap.docs.map((row) => mapAgentRun(row.id, sessionId, row.data({ serverTimestamps: "estimate" }))).slice(0, 20)),
    (error) => onError?.(error),
  );
}

export function subscribeConversationInternalNotes(
  db: Firestore,
  sessionId: string,
  onChange: (rows: ConversationInternalNote[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(db, "conversationSessions", sessionId, "internalNotes"), orderBy("createdAt", "asc")),
    (snap) => onChange(snap.docs.map((row) => mapInternalNote(row.id, sessionId, row.data({ serverTimestamps: "estimate" })))),
    (error) => onError?.(error),
  );
}

type GuestVoiceInput = {
  provider: VoiceProviderName | TranscriptionProviderName;
  providerItemId?: string | null;
  voiceTurnId?: string | null;
  transcriptFinal?: boolean;
};

export type AppendGuestConversationMessageResult = {
  messageId: string;
  created: boolean;
};

function persistableVoiceMetadata(voice: GuestVoiceInput): VoiceMessageMetadata {
  const voiceTurnId = resolveVoiceTurnId(voice);
  return {
    provider: voice.provider,
    providerItemId: voice.providerItemId ? String(voice.providerItemId) : null,
    voiceTurnId,
    transcriptFinal: true,
  };
}

async function writeGuestConversationMessage(
  db: Firestore,
  input: {
    sessionId: string;
    deviceId: string;
    content: string;
    channel: "TEXT" | "VOICE";
    originalLanguage?: string | null;
    voice: VoiceMessageMetadata | null;
    clientMessageId: string;
  },
): Promise<AppendGuestConversationMessageResult> {
  const sessionRef = doc(db, "conversationSessions", input.sessionId);
  const messageRef = doc(db, "conversationSessions", input.sessionId, "messages", input.clientMessageId);

  try {
    await runTransaction(db, async (tx) => {
      const sessionSnap = await tx.get(sessionRef);
      if (!sessionSnap.exists()) throw new Error("Conversation no longer exists.");
      const session = sessionSnap.data();
      if (session.status !== "ACTIVE") throw new Error("Conversation is not active.");
      if (session.deviceId !== input.deviceId) throw new Error("Device does not own this conversation.");
      const mode = controlMode(session.controlMode);
      // Create-only. An existing message is an update, which rules deny — the
      // caller then reuses the existing document without overwriting it.
      tx.set(messageRef, {
        sessionId: input.sessionId,
        restaurantId: String(session.restaurantId ?? ""),
        branchId: String(session.branchId ?? ""),
        deviceAuthUid: typeof session.deviceAuthUid === "string" ? session.deviceAuthUid : null,
        role: "GUEST",
        source: "DEVICE",
        visibility: "PUBLIC",
        channel: input.channel,
        content: input.content,
        originalText: input.content,
        originalLanguage: input.originalLanguage ?? null,
        detectedLanguage: null,
        responseLanguage: null,
        staffTranslation: null,
        guestTranslation: null,
        translationStatus: "PENDING",
        translationError: null,
        voice: input.voice,
        clientMessageId: input.clientMessageId,
        actorId: input.deviceId,
        createdAt: serverTimestamp(),
      });
      tx.update(sessionRef, {
        agentStatus: mode === "AI_ACTIVE" ? "WAITING" : "NEEDS_HUMAN",
        lastMessageAt: serverTimestamp(),
        lastMessagePreview: input.content.slice(0, 180),
        lastMessageRole: "GUEST",
        lastMessageId: input.clientMessageId,
        lastGuestMessageId: input.clientMessageId,
        messageCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    });
    return { messageId: input.clientMessageId, created: true };
  } catch (error) {
    try {
      const existing = await getDoc(messageRef);
      if (existing.exists()) {
        return { messageId: input.clientMessageId, created: false };
      }
    } catch {
      // Message get rules throw on a missing document. That means this was not
      // a duplicate create, so surface the original write error.
    }
    throw error;
  }
}

export async function appendGuestConversationMessage(
  db: Firestore,
  input: {
    sessionId: string;
    deviceId: string;
    content: string;
    channel?: "TEXT" | "VOICE";
    originalLanguage?: string | null;
    voice?: GuestVoiceInput | null;
    clientMessageId?: string;
  },
): Promise<string> {
  const result = input.channel === "VOICE"
    ? await appendFinalVoiceGuestMessage(db, {
      sessionId: input.sessionId,
      deviceId: input.deviceId,
      content: input.content,
      originalLanguage: input.originalLanguage,
      voice: input.voice ?? { provider: "CUSTOM", transcriptFinal: true },
    })
    : await appendTextGuestConversationMessage(db, input);
  return result.messageId;
}

async function appendTextGuestConversationMessage(
  db: Firestore,
  input: {
    sessionId: string;
    deviceId: string;
    content: string;
    originalLanguage?: string | null;
    clientMessageId?: string;
  },
): Promise<AppendGuestConversationMessageResult> {
  const content = input.content.trim();
  if (!content) throw new Error("Message cannot be empty.");
  if (content.length > 4000) throw new Error("Message is too long.");
  return writeGuestConversationMessage(db, {
    sessionId: input.sessionId,
    deviceId: input.deviceId,
    content,
    channel: "TEXT",
    originalLanguage: input.originalLanguage,
    voice: null,
    clientMessageId: input.clientMessageId ?? crypto.randomUUID(),
  });
}

/**
 * Persist one final voice utterance as a canonical guest message.
 * Duplicate delivery of the same session+provider+voiceTurnId is a no-op.
 */
export async function appendFinalVoiceGuestMessage(
  db: Firestore,
  input: {
    sessionId: string;
    deviceId: string;
    content: string;
    originalLanguage?: string | null;
    voice: GuestVoiceInput;
  },
): Promise<AppendGuestConversationMessageResult> {
  const content = input.content.trim();
  if (!content) throw new Error("Message cannot be empty.");
  if (content.length > 4000) throw new Error("Message is too long.");
  assertFinalVoiceTranscript(input.voice);
  if (input.voice.transcriptFinal === false) {
    throw new Error("Partial voice transcripts cannot create guest messages.");
  }
  const voiceTurnId = resolveVoiceTurnId(input.voice);
  const voice = persistableVoiceMetadata(input.voice);
  const clientMessageId = await voiceMessageIdempotencyKey({
    sessionId: input.sessionId,
    provider: voice.provider,
    voiceTurnId,
  });
  const result = await writeGuestConversationMessage(db, {
    sessionId: input.sessionId,
    deviceId: input.deviceId,
    content,
    channel: "VOICE",
    originalLanguage: input.originalLanguage,
    voice,
    clientMessageId,
  });
  if (typeof console !== "undefined") {
    const eventName = result.created ? "voiceTurnAccepted" : "voiceTurnDuplicate";
    console.info(eventName, {
      sessionId: input.sessionId,
      provider: voice.provider,
      voiceTurnIdPrefix: voiceTurnId.slice(0, 8),
      messageId: result.messageId,
    });
  }
  return result;
}

export type GuestAgentTurnResult = {
  status: "COMPLETED" | "SKIPPED" | "REJECTED";
  runId: string | null;
};

/**
 * Ask the Agent Gateway to process a guest message on the same request,
 * instead of waiting for the Firestore create trigger.
 */
export async function requestGuestAgentTurn(
  functionsClient: Functions,
  input: { sessionId: string; messageId: string },
): Promise<GuestAgentTurnResult> {
  const callable = httpsCallable<{ sessionId: string; messageId: string }, GuestAgentTurnResult>(
    functionsClient,
    "processGuestAgentTurn",
  );
  const result = await callable({
    sessionId: String(input.sessionId ?? "").trim(),
    messageId: String(input.messageId ?? "").trim(),
  });
  return result.data;
}

export async function takeOverConversation(
  db: Firestore,
  input: { sessionId: string; actorId: string },
): Promise<void> {
  const sessionRef = doc(db, "conversationSessions", input.sessionId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists()) throw new Error("Conversation no longer exists.");
    if (snap.data().status !== "ACTIVE") throw new Error("Conversation is not active.");
    tx.update(sessionRef, {
      controlMode: "HUMAN_ACTIVE",
      controlRevision: increment(1),
      humanOwnerId: input.actorId,
      takenOverAt: serverTimestamp(),
      lastControlActorId: input.actorId,
      activeAgentRunId: null,
      agentStatus: "NEEDS_HUMAN",
      updatedAt: serverTimestamp(),
    });
  });
}

export async function pauseConversationAi(
  db: Firestore,
  input: { sessionId: string; actorId: string },
): Promise<void> {
  const sessionRef = doc(db, "conversationSessions", input.sessionId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists()) throw new Error("Conversation no longer exists.");
    if (snap.data().status !== "ACTIVE") throw new Error("Conversation is not active.");
    tx.update(sessionRef, {
      controlMode: "PAUSED",
      controlRevision: Math.max(0, Number(snap.data().controlRevision ?? 0)) + 1,
      humanOwnerId: null,
      lastControlActorId: input.actorId,
      activeAgentRunId: null,
      agentStatus: "NEEDS_HUMAN",
      updatedAt: serverTimestamp(),
    });
  });
}

export async function appendConversationInternalNote(
  db: Firestore,
  input: { sessionId: string; actorId: string; content: string; noteId?: string },
): Promise<string> {
  const content = input.content.trim();
  if (!content) throw new Error("Instruction cannot be empty.");
  if (content.length > 2000) throw new Error("Instruction is too long.");
  const noteId = input.noteId ?? crypto.randomUUID();
  const sessionRef = doc(db, "conversationSessions", input.sessionId);
  const noteRef = doc(db, "conversationSessions", input.sessionId, "internalNotes", noteId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists()) throw new Error("Conversation no longer exists.");
    if (snap.data().status !== "ACTIVE") throw new Error("Conversation is not active.");

    tx.set(noteRef, {
      sessionId: input.sessionId,
      content,
      actorId: input.actorId,
      createdAt: serverTimestamp(),
    });
    tx.update(sessionRef, {
      controlMode: "HUMAN_ACTIVE",
      controlRevision: increment(1),
      humanOwnerId: input.actorId,
      takenOverAt: serverTimestamp(),
      lastControlActorId: input.actorId,
      activeAgentRunId: null,
      agentStatus: "NEEDS_HUMAN",
      updatedAt: serverTimestamp(),
    });
  });
  return noteId;
}

function resumeCommand(
  sessionId: string,
  actorId: string,
  anchorMessageId: string,
  controlRevision: number,
  reason: string,
) {
  return {
    sessionId,
    type: "RESUME_AI",
    actorId,
    reason: reason.slice(0, 120),
    anchorMessageId,
    controlRevision,
    status: "REQUESTED",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function resumeConversationWithAi(
  db: Firestore,
  input: { sessionId: string; actorId: string; reason?: string },
): Promise<string | null> {
  const sessionRef = doc(db, "conversationSessions", input.sessionId);
  let createdCommandId: string | null = null;

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists()) throw new Error("Conversation no longer exists.");
    const session = snap.data();
    if (session.status !== "ACTIVE") throw new Error("Conversation is not active.");

    const nextRevision = Math.max(0, Number(session.controlRevision ?? 0)) + 1;
    const lastMessageId = typeof session.lastMessageId === "string" ? session.lastMessageId : null;
    const lastGuestMessageId = typeof session.lastGuestMessageId === "string" ? session.lastGuestMessageId : null;
    // Prefer the latest guest ask so "Continue with AI" after a staff reply
    // continues the guest request instead of treating "כן" as the turn anchor.
    const anchorMessageId = session.lastMessageRole === "GUEST"
      ? lastMessageId
      : (lastGuestMessageId ?? lastMessageId);
    const commandId = anchorMessageId ? crypto.randomUUID() : null;

    if (commandId && anchorMessageId) {
      tx.set(
        doc(db, "conversationSessions", input.sessionId, "agentCommands", commandId),
        resumeCommand(input.sessionId, input.actorId, anchorMessageId, nextRevision, input.reason ?? "MANAGER_RESUME"),
      );
      createdCommandId = commandId;
    }

    tx.update(sessionRef, {
      controlMode: "AI_ACTIVE",
      controlRevision: nextRevision,
      humanOwnerId: null,
      resumedAt: serverTimestamp(),
      lastControlActorId: input.actorId,
      activeAgentRunId: commandId,
      agentStatus: commandId ? "WAITING" : "IDLE",
      updatedAt: serverTimestamp(),
    });
  });
  return createdCommandId;
}

export async function appendConversationInternalNoteAndResume(
  db: Firestore,
  input: { sessionId: string; actorId: string; content: string; noteId?: string },
): Promise<{ noteId: string; commandId: string | null }> {
  const content = input.content.trim();
  if (!content) throw new Error("Instruction cannot be empty.");
  if (content.length > 2000) throw new Error("Instruction is too long.");
  const noteId = input.noteId ?? crypto.randomUUID();
  const sessionRef = doc(db, "conversationSessions", input.sessionId);
  const noteRef = doc(db, "conversationSessions", input.sessionId, "internalNotes", noteId);
  let createdCommandId: string | null = null;

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists()) throw new Error("Conversation no longer exists.");
    const session = snap.data();
    if (session.status !== "ACTIVE") throw new Error("Conversation is not active.");

    const nextRevision = Math.max(0, Number(session.controlRevision ?? 0)) + 1;
    const lastMessageId = typeof session.lastMessageId === "string" ? session.lastMessageId : null;
    const lastGuestMessageId = typeof session.lastGuestMessageId === "string" ? session.lastGuestMessageId : null;
    const anchorMessageId = session.lastMessageRole === "GUEST"
      ? lastMessageId
      : (lastGuestMessageId ?? lastMessageId);
    const commandId = anchorMessageId ? crypto.randomUUID() : null;

    tx.set(noteRef, {
      sessionId: input.sessionId,
      content,
      actorId: input.actorId,
      createdAt: serverTimestamp(),
    });
    if (commandId && anchorMessageId) {
      tx.set(
        doc(db, "conversationSessions", input.sessionId, "agentCommands", commandId),
        resumeCommand(input.sessionId, input.actorId, anchorMessageId, nextRevision, "INSTRUCTION_AND_RESUME"),
      );
      createdCommandId = commandId;
    }
    tx.update(sessionRef, {
      controlMode: "AI_ACTIVE",
      controlRevision: nextRevision,
      humanOwnerId: null,
      resumedAt: serverTimestamp(),
      lastControlActorId: input.actorId,
      activeAgentRunId: commandId,
      agentStatus: commandId ? "WAITING" : "IDLE",
      updatedAt: serverTimestamp(),
    });
  });
  return { noteId, commandId: createdCommandId };
}

export async function appendStaffConversationMessage(
  db: Firestore,
  input: {
    sessionId: string;
    actorId: string;
    content: string;
    clientMessageId?: string;
    returnToAi?: boolean;
  },
): Promise<string> {
  const content = input.content.trim();
  if (!content) throw new Error("Message cannot be empty.");
  if (content.length > 4000) throw new Error("Message is too long.");
  const clientMessageId = input.clientMessageId ?? crypto.randomUUID();
  const sessionRef = doc(db, "conversationSessions", input.sessionId);
  const messageRef = doc(db, "conversationSessions", input.sessionId, "messages", clientMessageId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists()) throw new Error("Conversation no longer exists.");
    const session = snap.data();
    if (session.status !== "ACTIVE") throw new Error("Conversation is not active.");

    const nextRevision = Math.max(0, Number(session.controlRevision ?? 0)) + 1;
    // Hand control back to AI without starting a turn on the staff text itself.
    // The next guest message (or an explicit Continue with AI) drives the agent.

    tx.set(messageRef, {
      sessionId: input.sessionId,
      restaurantId: String(session.restaurantId ?? ""),
      branchId: String(session.branchId ?? ""),
      deviceAuthUid: typeof session.deviceAuthUid === "string" ? session.deviceAuthUid : null,
      role: "STAFF",
      source: "MANAGER",
      visibility: "PUBLIC",
      channel: "TEXT",
      content,
      originalText: content,
      originalLanguage: String(session.staffLanguage ?? session.language ?? "he"),
      detectedLanguage: null,
      responseLanguage: String(session.currentGuestLanguage ?? session.language ?? "he"),
      staffTranslation: null,
      guestTranslation: null,
      translationStatus: "PENDING",
      translationError: null,
      voice: null,
      clientMessageId,
      actorId: input.actorId,
      createdAt: serverTimestamp(),
    });

    tx.update(sessionRef, {
      controlMode: input.returnToAi ? "AI_ACTIVE" : "HUMAN_ACTIVE",
      controlRevision: nextRevision,
      humanOwnerId: input.returnToAi ? null : input.actorId,
      ...(input.returnToAi ? { resumedAt: serverTimestamp() } : { takenOverAt: serverTimestamp() }),
      lastControlActorId: input.actorId,
      activeAgentRunId: null,
      agentStatus: input.returnToAi ? "IDLE" : "NEEDS_HUMAN",
      lastMessageAt: serverTimestamp(),
      lastMessagePreview: content.slice(0, 180),
      lastMessageRole: "STAFF",
      lastMessageId: clientMessageId,
      messageCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  });
  return clientMessageId;
}

export async function closeConversationSession(db: Firestore, sessionId: string): Promise<void> {
  const sessionRef = doc(db, "conversationSessions", sessionId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists()) throw new Error("Conversation no longer exists.");
    if (snap.data().status === "CLOSED") return;
    tx.update(sessionRef, {
      status: "CLOSED",
      activeAgentRunId: null,
      closedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
}
