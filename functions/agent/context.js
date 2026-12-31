import { mapConversationFocus } from "./conversationReference.js";

function asArray(value) { return Array.isArray(value) ? value : []; }
function finiteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function clampNumber(value, min, max, fallback) {
  const parsed = finiteNumber(value, fallback);
  return Math.min(max, Math.max(min, parsed));
}

export function mapAiConfig(restaurantId, data = {}) {
  const knowledgeMode = ["FIRESTORE", "OPENAI_VECTOR", "HYBRID"].includes(String(data.knowledgeMode))
    ? String(data.knowledgeMode)
    : "FIRESTORE";
  return {
    restaurantId,
    enabled: data.enabled === true,
    provider: ["OPENAI", "GEMINI", "ANTHROPIC", "CUSTOM"].includes(String(data.provider)) ? String(data.provider) : "OPENAI",
    model: String(data.model ?? "gpt-4.1-mini").trim() || "gpt-4.1-mini",
    temperature: clampNumber(data.temperature, 0, 0.3, 0.1),
    voiceProvider: ["OPENAI", "ELEVENLABS", "DEEPGRAM", "GEMINI", "CUSTOM"].includes(String(data.voiceProvider)) ? String(data.voiceProvider) : "OPENAI",
    realtimeModel: String(data.realtimeModel ?? "gpt-realtime").trim() || "gpt-realtime",
    realtimeVoice: String(data.realtimeVoice ?? "marin").trim() || "marin",
    transcriptionProvider: ["OPENAI", "DEEPGRAM", "GEMINI", "CUSTOM"].includes(String(data.transcriptionProvider)) ? String(data.transcriptionProvider) : "OPENAI",
    transcriptionModel: String(data.transcriptionModel ?? "gpt-4o-transcribe").trim() || "gpt-4o-transcribe",
    ttsProvider: ["OPENAI", "ELEVENLABS", "DEEPGRAM", "GEMINI", "CUSTOM"].includes(String(data.ttsProvider)) ? String(data.ttsProvider) : "OPENAI",
    translationProvider: ["OPENAI", "GEMINI", "CUSTOM", "NONE"].includes(String(data.translationProvider)) ? String(data.translationProvider) : "OPENAI",
    translationModel: String(data.translationModel ?? "gpt-5-mini").trim() || "gpt-5-mini",
    staffLanguage: String(data.staffLanguage ?? "he").trim() || "he",
    autoDetectLanguage: data.autoDetectLanguage !== false,
    autoTranslateForStaff: data.autoTranslateForStaff !== false,
    knowledgeMode,
    vectorStoreId: data.vectorStoreId ? String(data.vectorStoreId) : null,
    vectorFileId: data.vectorFileId ? String(data.vectorFileId) : null,
    vectorFileIds: data.vectorFileIds && typeof data.vectorFileIds === "object" ? data.vectorFileIds : {},
    knowledgeSyncStatus: ["NOT_CONFIGURED", "PENDING", "READY", "ERROR"].includes(String(data.knowledgeSyncStatus))
      ? String(data.knowledgeSyncStatus)
      : "NOT_CONFIGURED",
    maxToolRounds: Math.round(clampNumber(data.maxToolRounds, 1, 8, 4)),
  };
}

/**
 * Load agent turn context.
 *
 * Live Voice grounding tools only need restaurant/branch/table/order/aiConfig +
 * the canonical menu catalog. Pass includeHistory:false to skip the messages and
 * internal-notes queries that dominate Text Mode context load cost.
 */
export async function loadAgentTurnContext(db, sessionId, { includeHistory = true } = {}) {
  const sessionRef = db.collection("conversationSessions").doc(sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) throw new Error(`Conversation ${sessionId} does not exist.`);
  const rawSession = sessionSnap.data();
  const rawSummary = rawSession.summary && typeof rawSession.summary === "object" ? rawSession.summary : {};
  const session = {
    id: sessionSnap.id,
    restaurantId: String(rawSession.restaurantId ?? ""),
    branchId: String(rawSession.branchId ?? ""),
    tableId: String(rawSession.tableId ?? ""),
    deviceId: rawSession.deviceId ? String(rawSession.deviceId) : null,
    deviceAuthUid: rawSession.deviceAuthUid ? String(rawSession.deviceAuthUid) : null,
    channel: rawSession.channel === "VOICE" ? "VOICE" : "TEXT",
    status: String(rawSession.status ?? ""),
    language: String(rawSession.language ?? "he"),
    languageMode: rawSession.languageMode === "LOCKED" ? "LOCKED" : "AUTO",
    currentGuestLanguage: String(rawSession.currentGuestLanguage ?? rawSession.language ?? "he"),
    lastDetectedLanguage: rawSession.lastDetectedLanguage ? String(rawSession.lastDetectedLanguage) : null,
    staffLanguage: String(rawSession.staffLanguage ?? rawSession.language ?? "he"),
    summary: {
      guestCount: Number.isInteger(rawSummary.guestCount) ? rawSummary.guestCount : null,
      preferences: asArray(rawSummary.preferences).map(String),
      allergies: asArray(rawSummary.allergies).map(String),
      dietaryRequirements: asArray(rawSummary.dietaryRequirements).map(String),
      budgetPerGuest: typeof rawSummary.budgetPerGuest === "number" ? rawSummary.budgetPerGuest : null,
      specialRequests: asArray(rawSummary.specialRequests).map(String),
      summaryText: String(rawSummary.summaryText ?? ""),
      requiresHumanReview: rawSummary.requiresHumanReview === true,
    },
    conversationFocus: mapConversationFocus(rawSession.conversationFocus),
    orderDraftId: rawSession.orderDraftId ? String(rawSession.orderDraftId) : null,
    agentStatus: String(rawSession.agentStatus ?? "IDLE"),
    controlMode: ["AI_ACTIVE", "HUMAN_ACTIVE", "PAUSED"].includes(rawSession.controlMode) ? rawSession.controlMode : "AI_ACTIVE",
    controlRevision: Math.max(0, finiteNumber(rawSession.controlRevision, 0)),
    humanOwnerId: rawSession.humanOwnerId ? String(rawSession.humanOwnerId) : null,
    takenOverAt: rawSession.takenOverAt ?? null,
    resumedAt: rawSession.resumedAt ?? null,
    lastControlActorId: rawSession.lastControlActorId ? String(rawSession.lastControlActorId) : null,
    activeAgentRunId: rawSession.activeAgentRunId ? String(rawSession.activeAgentRunId) : null,
    lastMessageId: rawSession.lastMessageId ? String(rawSession.lastMessageId) : null,
    lastGuestMessageId: rawSession.lastGuestMessageId ? String(rawSession.lastGuestMessageId) : null,
    lastMessageRole: rawSession.lastMessageRole ? String(rawSession.lastMessageRole) : null,
    messageCount: Math.max(0, finiteNumber(rawSession.messageCount, 0)),
    createdAt: rawSession.createdAt ?? null,
    updatedAt: rawSession.updatedAt ?? null,
  };
  if (session.status !== "ACTIVE") throw new Error(`Conversation ${sessionId} is not active.`);

  const emptySnap = { docs: [] };
  const [restaurantSnap, branchSnap, tableSnap, messagesSnap, notesSnap, aiConfigSnap, orderSnap] = await Promise.all([
    db.collection("restaurants").doc(session.restaurantId).get(),
    db.collection("branches").doc(session.branchId).get(),
    db.collection("tables").doc(session.tableId).get(),
    includeHistory
      ? sessionRef.collection("messages").orderBy("createdAt", "desc").limit(24).get()
      : Promise.resolve(emptySnap),
    includeHistory
      ? sessionRef.collection("internalNotes").orderBy("createdAt", "desc").limit(20).get()
      : Promise.resolve(emptySnap),
    db.collection("restaurantAiConfigs").doc(session.restaurantId).get(),
    session.orderDraftId ? db.collection("orderDrafts").doc(session.orderDraftId).get() : Promise.resolve(null),
  ]);

  if (!restaurantSnap.exists || !branchSnap.exists || !tableSnap.exists) {
    throw new Error("Conversation restaurant/branch/table context is incomplete.");
  }
  const restaurant = { id: restaurantSnap.id, ...restaurantSnap.data() };
  const branch = { id: branchSnap.id, ...branchSnap.data() };
  const table = { id: tableSnap.id, ...tableSnap.data() };
  if (branch.restaurantId !== restaurant.id || table.restaurantId !== restaurant.id || table.branchId !== branch.id) {
    throw new Error("Conversation tenant identity chain is invalid.");
  }

  let orderDraft = null;
  if (orderSnap?.exists) {
    const rawOrder = orderSnap.data();
    if (rawOrder.restaurantId !== restaurant.id || rawOrder.branchId !== branch.id || rawOrder.tableId !== table.id
      || rawOrder.conversationSessionId !== session.id) {
      throw new Error("Conversation order draft tenant/linkage is invalid.");
    }
    orderDraft = { id: orderSnap.id, ...rawOrder };
  }

  return {
    restaurant: {
      id: restaurant.id,
      name: String(restaurant.name ?? ""),
      conceptDescription: String(restaurant.conceptDescription ?? ""),
      cuisineTypes: asArray(restaurant.cuisineTypes).map(String),
      serviceStyle: String(restaurant.serviceStyle ?? ""),
      priceLevel: clampNumber(restaurant.priceLevel, 1, 4, 2),
      targetAudience: String(restaurant.targetAudience ?? ""),
      atmosphereTags: asArray(restaurant.atmosphereTags).map(String),
      restaurantInfo: restaurant.restaurantInfo,
      defaultLanguage: String(restaurant.defaultLanguage ?? "he"),
      supportedLanguages: asArray(restaurant.supportedLanguages).map(String),
      currency: String(restaurant.currency ?? "ILS"),
      active: restaurant.active !== false,
      orderingEnabled: restaurant.orderingEnabled !== false,
      operatingMode: String(restaurant.operatingMode ?? "PILOT"),
      voiceEnabled: restaurant.voiceEnabled !== false,
    },
    branch: {
      id: branch.id,
      name: String(branch.name ?? ""),
      active: branch.active !== false,
      timezone: String(branch.timezone ?? restaurant.timezone ?? "Asia/Jerusalem"),
      kitchenStatus: String(branch.kitchenStatus ?? "OPEN"),
      estimatedWaitMinutes: Math.max(0, finiteNumber(branch.estimatedWaitMinutes, 0)),
      orderingEnabled: branch.orderingEnabled !== false,
      weeklyHours: branch.weeklyHours && typeof branch.weeklyHours === "object" ? branch.weeklyHours : {},
    },
    table: { id: table.id, label: String(table.label ?? ""), active: table.active !== false },
    session,
    recentMessages: messagesSnap.docs.reverse().map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        role: String(data.role ?? "SYSTEM"),
        source: String(data.source ?? "SYSTEM"),
        visibility: String(data.visibility ?? "PUBLIC"),
        channel: data.channel === "VOICE" ? "VOICE" : "TEXT",
        content: String(data.content ?? ""),
        originalText: String(data.originalText ?? data.content ?? ""),
        originalLanguage: data.originalLanguage ? String(data.originalLanguage) : null,
        detectedLanguage: data.detectedLanguage ? String(data.detectedLanguage) : null,
        responseLanguage: data.responseLanguage ? String(data.responseLanguage) : null,
        clientMessageId: String(data.clientMessageId ?? doc.id),
        actorId: data.actorId ? String(data.actorId) : null,
        createdAt: data.createdAt ?? null,
      };
    }).filter((message) => message.visibility === "PUBLIC"),
    internalNotes: notesSnap.docs.reverse().map((doc) => {
      const data = doc.data();
      return { id: doc.id, sessionId, content: String(data.content ?? ""), actorId: String(data.actorId ?? ""), createdAt: data.createdAt ?? null };
    }),
    orderDraft: orderDraft ? {
      id: orderDraft.id,
      restaurantId: String(orderDraft.restaurantId ?? ""),
      branchId: String(orderDraft.branchId ?? ""),
      tableId: String(orderDraft.tableId ?? ""),
      tableLabel: String(orderDraft.tableLabel ?? table.label ?? ""),
      conversationSessionId: orderDraft.conversationSessionId ? String(orderDraft.conversationSessionId) : null,
      status: String(orderDraft.status ?? "DRAFT"),
      currency: String(orderDraft.currency ?? restaurant.currency ?? "ILS"),
      items: asArray(orderDraft.items).map((line) => ({
        ...line,
        quantity: Math.max(0, finiteNumber(line?.quantity, 0)),
        unitPrice: Math.max(0, finiteNumber(line?.unitPrice, 0)),
        lineTotal: Math.max(0, finiteNumber(line?.lineTotal, 0)),
        modifiers: asArray(line?.modifiers).map((modifier) => ({
          ...modifier,
          priceDelta: finiteNumber(modifier?.priceDelta, 0),
        })),
      })),
      subtotal: Math.max(0, finiteNumber(orderDraft.subtotal, 0)),
      guestNotes: String(orderDraft.guestNotes ?? ""),
      guestConfirmed: orderDraft.guestConfirmed === true,
    } : null,
    aiConfig: mapAiConfig(restaurant.id, aiConfigSnap.exists ? aiConfigSnap.data() : {}),
  };
}

/** Slim context for Live Voice read-only tools (no message/note history). */
export async function loadLiveVoiceToolContext(db, sessionId) {
  return loadAgentTurnContext(db, sessionId, { includeHistory: false });
}
