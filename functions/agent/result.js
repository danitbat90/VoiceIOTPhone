import { FieldValue } from "firebase-admin/firestore";
import { resolveAgentActionsInTransaction } from "./actions.js";
import { isTurnAnchorCurrent } from "./turnOwnership.js";
import { deriveConversationFocus, mapConversationFocus } from "./conversationReference.js";

const VALID_INTENTS = new Set([
  "GREETING", "MENU_QUESTION", "RECOMMENDATION", "ADD_ITEM", "CHANGE_ITEM", "REMOVE_ITEM",
  "ORDER_REVIEW", "CONFIRM_ORDER", "SERVICE_REQUEST", "HUMAN_HELP", "OTHER",
]);
const VALID_ACTIONS = new Set(["ADD_ITEM", "REMOVE_ITEM", "UPDATE_QUANTITY", "SET_GUEST_NOTES", "REQUEST_ORDER_CONFIRMATION", "CONFIRM_ORDER", "REQUEST_HUMAN", "NOOP"]);
const VALID_GROUNDING = new Set(["GROUNDED", "NEEDS_CLARIFICATION", "NEEDS_HUMAN"]);
const MUTATING_ACTIONS = new Set(["ADD_ITEM", "REMOVE_ITEM", "UPDATE_QUANTITY", "SET_GUEST_NOTES", "CONFIRM_ORDER"]);

function asArray(value) { return Array.isArray(value) ? value : []; }

export function validateAgentTurnResult(_context, result) {
  const errors = [];
  if (!result || typeof result !== "object") return ["Agent result must be an object."];
  if (typeof result.reply !== "string" || !result.reply.trim() || result.reply.length > 4000) errors.push("Agent reply must contain 1-4000 characters.");
  if (!VALID_INTENTS.has(result.intent)) errors.push("Agent intent is invalid.");
  if (typeof result.requiresClarification !== "boolean") errors.push("requiresClarification must be boolean.");
  if (typeof result.requiresHumanReview !== "boolean") errors.push("requiresHumanReview must be boolean.");
  if (!VALID_GROUNDING.has(result.groundingStatus)) errors.push("groundingStatus is invalid.");
  if (!Array.isArray(result.evidenceIds) || result.evidenceIds.length > 20 || result.evidenceIds.some((id) => typeof id !== "string" || id.length > 200)) {
    errors.push("evidenceIds must be a list of at most 20 evidence IDs.");
  }
  if (!Array.isArray(result.actions) || result.actions.length > 12) errors.push("Agent actions must be a list of at most 12 actions.");

  if (result.summaryPatch !== undefined) {
    const patch = result.summaryPatch;
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
      errors.push("summaryPatch must be an object.");
    } else {
      if (patch.guestCount !== undefined && patch.guestCount !== null
        && (!Number.isInteger(patch.guestCount) || patch.guestCount < 1 || patch.guestCount > 50)) errors.push("summaryPatch.guestCount is invalid.");
      if (patch.budgetPerGuest !== undefined && patch.budgetPerGuest !== null
        && (typeof patch.budgetPerGuest !== "number" || patch.budgetPerGuest < 0 || patch.budgetPerGuest > 100000)) errors.push("summaryPatch.budgetPerGuest is invalid.");
      for (const key of ["preferences", "allergies", "dietaryRequirements", "specialRequests"]) {
        if (patch[key] !== undefined && (!Array.isArray(patch[key]) || patch[key].length > 30
          || patch[key].some((value) => typeof value !== "string" || value.length > 200))) errors.push(`summaryPatch.${key} is invalid.`);
      }
      if (patch.summaryText !== undefined && (typeof patch.summaryText !== "string" || patch.summaryText.length > 2000)) errors.push("summaryPatch.summaryText is invalid.");
      if (patch.requiresHumanReview !== undefined && typeof patch.requiresHumanReview !== "boolean") errors.push("summaryPatch.requiresHumanReview is invalid.");
    }
  }
  const statusActions = asArray(result.actions).filter((action) => action?.type === "REQUEST_ORDER_CONFIRMATION" || action?.type === "CONFIRM_ORDER");
  const orderContentMutations = asArray(result.actions).filter((action) => ["ADD_ITEM", "REMOVE_ITEM", "UPDATE_QUANTITY", "SET_GUEST_NOTES"].includes(action?.type));
  const stageThenConfirm = statusActions.length === 2
    && statusActions[0]?.type === "REQUEST_ORDER_CONFIRMATION"
    && statusActions[1]?.type === "CONFIRM_ORDER";
  if (statusActions.length > 1 && !stageThenConfirm) {
    errors.push("Only one order confirmation action is allowed per turn.");
  }
  if (statusActions.length && orderContentMutations.length) errors.push("Order content and confirmation state cannot change in the same agent turn.");
  if (errors.length) return errors;

  for (const action of result.actions) {
    if (!action || !VALID_ACTIONS.has(action.type)) {
      errors.push("Agent action type is invalid.");
      continue;
    }
    if (MUTATING_ACTIONS.has(action.type) && (typeof action.authorizationMessageId !== "string" || !action.authorizationMessageId)) {
      errors.push(`${action.type} requires an authorizationMessageId.`);
    }
    if (action.type === "ADD_ITEM") {
      if (typeof action.menuItemId !== "string" || !action.menuItemId) errors.push("ADD_ITEM requires a menuItemId.");
      if (!Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > 20) errors.push("ADD_ITEM quantity must be an integer between 1 and 20.");
      if (!Array.isArray(action.modifierOptionIds) || action.modifierOptionIds.length > 30 || action.modifierOptionIds.some((id) => typeof id !== "string" || !id)) {
        errors.push("ADD_ITEM modifierOptionIds are invalid.");
      }
      if (typeof action.specialInstructions !== "string" || action.specialInstructions.length > 500) errors.push("ADD_ITEM special instructions are invalid.");
    }
    if (["REMOVE_ITEM", "UPDATE_QUANTITY"].includes(action.type) && (typeof action.lineId !== "string" || !action.lineId)) {
      errors.push(`${action.type} requires a lineId.`);
    }
    if (action.type === "UPDATE_QUANTITY" && (!Number.isInteger(action.quantity) || action.quantity < 1 || action.quantity > 20)) {
      errors.push("UPDATE_QUANTITY quantity must be an integer between 1 and 20.");
    }
    if (action.type === "SET_GUEST_NOTES" && (typeof action.notes !== "string" || action.notes.length > 1000)) errors.push("Guest notes must contain at most 1000 characters.");
    if (action.type === "REQUEST_HUMAN" && (typeof action.reason !== "string" || !action.reason.trim() || action.reason.length > 500)) errors.push("Human-review reason is invalid.");
  }
  return errors;
}

function mergeUniqueStrings(current, patch) {
  const values = [...asArray(current), ...asArray(patch)].map((value) => String(value).trim()).filter(Boolean);
  return [...new Set(values)].slice(0, 30);
}

function mergeSummary(current, patch) {
  const base = current && typeof current === "object" ? current : {};
  const next = {
    guestCount: Number.isInteger(base.guestCount) ? base.guestCount : null,
    preferences: asArray(base.preferences).map(String),
    allergies: asArray(base.allergies).map(String),
    dietaryRequirements: asArray(base.dietaryRequirements).map(String),
    budgetPerGuest: typeof base.budgetPerGuest === "number" ? base.budgetPerGuest : null,
    specialRequests: asArray(base.specialRequests).map(String),
    summaryText: String(base.summaryText ?? ""),
    requiresHumanReview: base.requiresHumanReview === true,
  };
  if (!patch) return next;
  if (Number.isInteger(patch.guestCount)) next.guestCount = patch.guestCount;
  if (typeof patch.budgetPerGuest === "number") next.budgetPerGuest = patch.budgetPerGuest;
  if (typeof patch.summaryText === "string" && patch.summaryText.trim()) next.summaryText = patch.summaryText.trim();
  if (typeof patch.requiresHumanReview === "boolean") next.requiresHumanReview = patch.requiresHumanReview;
  for (const key of ["preferences", "allergies", "dietaryRequirements", "specialRequests"]) {
    if (Array.isArray(patch[key])) next[key] = mergeUniqueStrings(next[key], patch[key]);
  }
  return next;
}

function publicGrounding(result) {
  return asArray(result._grounding).slice(0, 20).map((entry) => ({
    evidenceId: String(entry.evidenceId ?? ""),
    trust: ["CANONICAL", "ADVISORY", "SESSION"].includes(entry.trust) ? entry.trust : "ADVISORY",
    source: ["FIRESTORE", "FIRESTORE_KB", "OPENAI_VECTOR", "SESSION"].includes(entry.source) ? entry.source : "FIRESTORE_KB",
    sourceId: String(entry.sourceId ?? "").slice(0, 500),
    label: String(entry.label ?? "Source").slice(0, 200),
    fieldPaths: asArray(entry.fieldPaths).map(String).slice(0, 30),
  })).filter((entry) => entry.evidenceId);
}

function providerMeta(result) {
  const meta = result._providerMeta && typeof result._providerMeta === "object" ? result._providerMeta : {};
  return {
    model: String(meta.model ?? "").slice(0, 100),
    responseId: String(meta.responseId ?? "").slice(0, 200),
    toolRounds: Number.isFinite(meta.toolRounds) ? Number(meta.toolRounds) : 0,
    toolTrace: asArray(meta.toolTrace).slice(0, 30).map((entry) => ({
      name: String(entry?.name ?? "").slice(0, 100),
      evidenceIds: asArray(entry?.evidenceIds).map(String).slice(0, 20),
    })).filter((entry) => entry.name),
    temperature: Number.isFinite(meta.temperature) ? Number(meta.temperature) : null,
    safetyIntervention: meta.safetyIntervention ? String(meta.safetyIntervention).slice(0, 100) : null,
    providerCallCount: Number.isFinite(meta.providerCallCount) ? Math.max(0, Number(meta.providerCallCount)) : 0,
    providerLatencyMs: Number.isFinite(meta.providerLatencyMs) ? Math.max(0, Number(meta.providerLatencyMs)) : 0,
    recoveryAttempts: Number.isFinite(meta.recoveryAttempts) ? Math.max(0, Number(meta.recoveryAttempts)) : 0,
    combinedStructuredOutput: meta.combinedStructuredOutput === true,
    combinedCompatibilityFallbacks: Number.isFinite(meta.combinedCompatibilityFallbacks)
      ? Math.max(0, Number(meta.combinedCompatibilityFallbacks))
      : 0,
    modelFallbackCount: Number.isFinite(meta.modelFallbackCount) ? Math.max(0, Number(meta.modelFallbackCount)) : 0,
    modelCooldownSkips: Number.isFinite(meta.modelCooldownSkips) ? Math.max(0, Number(meta.modelCooldownSkips)) : 0,
    menuCatalogCacheStatus: ["UNUSED", "HIT", "MISS", "REFRESH", "WAITED_FOR_REFRESH"].includes(String(meta.menuCatalogCacheStatus))
      ? String(meta.menuCatalogCacheStatus)
      : "UNUSED",
    menuCatalogCacheAgeMs: Number.isFinite(meta.menuCatalogCacheAgeMs) ? Math.max(0, Number(meta.menuCatalogCacheAgeMs)) : 0,
  };
}

export async function applyAgentTurnResult(db, context, triggerId, result, providerName = "AI", options = {}) {
  const runId = options.runId ?? triggerId;
  const triggerType = options.triggerType === "MANAGER_RESUME" ? "MANAGER_RESUME" : "GUEST_MESSAGE";
  const expectedControlRevision = Number.isFinite(options.expectedControlRevision)
    ? Number(options.expectedControlRevision)
    : Number(context.session.controlRevision ?? 0);
  const expectedAnchorMessageId = typeof options.expectedAnchorMessageId === "string" ? options.expectedAnchorMessageId : null;
  const errors = validateAgentTurnResult(context, result);
  if (errors.length) throw new Error(`Agent result rejected: ${errors.join(" ")}`);

  const sessionRef = db.collection("conversationSessions").doc(context.session.id);
  const runRef = sessionRef.collection("agentRuns").doc(runId);
  const assistantMessageId = `assistant_${runId}`;
  const assistantRef = sessionRef.collection("messages").doc(assistantMessageId);
  const existingOrderRef = context.orderDraft?.id ? db.collection("orderDrafts").doc(context.orderDraft.id) : null;
  const now = FieldValue.serverTimestamp();
  const grounding = publicGrounding(result);
  const meta = providerMeta(result);

  return db.runTransaction(async (tx) => {
    const [liveSessionSnap, liveRunSnap, liveOrderSnap] = await Promise.all([
      tx.get(sessionRef),
      tx.get(runRef),
      existingOrderRef ? tx.get(existingOrderRef) : Promise.resolve(null),
    ]);
    if (!liveSessionSnap.exists) throw new Error("Conversation disappeared before agent completion.");
    const liveSession = liveSessionSnap.data();
    if (liveSession.status !== "ACTIVE") throw new Error("Conversation is no longer active.");
    if (liveRunSnap.exists && liveRunSnap.data().status === "COMPLETED") return "COMPLETED";

    const liveMode = liveSession.controlMode ?? "AI_ACTIVE";
    const liveRevision = Number(liveSession.controlRevision ?? 0);
    const runStillOwnsConversation = (liveSession.activeAgentRunId ?? null) === runId;
    const anchorMessageId = expectedAnchorMessageId ?? (triggerType === "GUEST_MESSAGE" ? triggerId : null);
    const turnStillAnchored = isTurnAnchorCurrent(liveSession, { triggerType, anchorMessageId });

    if (liveMode !== "AI_ACTIVE" || liveRevision !== expectedControlRevision || !runStillOwnsConversation || !turnStillAnchored) {
      let supersededReason = "NEWER_PUBLIC_TURN";
      if (liveMode !== "AI_ACTIVE") supersededReason = "HUMAN_CONTROL";
      else if (liveRevision !== expectedControlRevision) supersededReason = "CONTROL_REVISION_CHANGED";
      else if (!runStillOwnsConversation) supersededReason = "NEWER_AGENT_RUN";
      tx.set(runRef, { status: "SUPERSEDED", supersededReason, completedAt: now, updatedAt: now }, { merge: true });
      return "SUPERSEDED";
    }

    if ((liveSession.orderDraftId ?? null) !== (context.orderDraft?.id ?? null)) throw new Error("Conversation order linkage changed while the agent turn was processing.");
    if (existingOrderRef && (!liveOrderSnap?.exists || !["DRAFT", "PENDING_CONFIRMATION"].includes(String(liveOrderSnap.data().status ?? "")))) {
      throw new Error("The linked order is no longer editable by the conversational agent.");
    }

    const state = await resolveAgentActionsInTransaction(tx, db, context, result.actions, liveOrderSnap);
    const cancelledEmptyOrder = state.orderTransition?.toStatus === "CANCELLED" && state.items.length === 0;

    let orderDraftId = liveSession.orderDraftId ?? null;
    if (state.orderTransition && !existingOrderRef) throw new Error("Order confirmation state requires an existing order draft.");
    if (existingOrderRef) {
      const orderPatch = {};
      if (state.orderTouched) Object.assign(orderPatch, { items: state.items, subtotal: state.subtotal, guestNotes: state.guestNotes, updatedAt: now });
      if (state.orderTransition) {
        const historyRef = existingOrderRef.collection("history").doc();
        Object.assign(orderPatch, {
          status: state.orderTransition.toStatus,
          guestConfirmed: state.orderTransition.guestConfirmed,
          confirmedAt: state.orderTransition.toStatus === "CONFIRMED" ? now : null,
          statusUpdatedAt: now,
          lastTransitionId: historyRef.id,
          updatedAt: now,
        });
        tx.set(historyRef, {
          restaurantId: context.restaurant.id,
          branchId: context.branch.id,
          fromStatus: state.orderTransition.fromStatus,
          toStatus: state.orderTransition.toStatus,
          actorType: "AI",
          actorId: providerName,
          createdAt: now,
        });
      }
      if (Object.keys(orderPatch).length) tx.update(existingOrderRef, orderPatch);
      orderDraftId = cancelledEmptyOrder ? null : existingOrderRef.id;
    } else if (state.orderTouched && state.items.length > 0) {
      const newOrderRef = db.collection("orderDrafts").doc();
      const historyRef = newOrderRef.collection("history").doc();
      tx.set(newOrderRef, {
        restaurantId: context.restaurant.id,
        branchId: context.branch.id,
        tableId: context.table.id,
        tableLabel: context.table.label,
        conversationSessionId: context.session.id,
        status: "DRAFT",
        currency: state.canonicalCurrency,
        items: state.items,
        subtotal: state.subtotal,
        guestNotes: state.guestNotes,
        guestConfirmed: false,
        confirmedAt: null,
        statusUpdatedAt: now,
        lastTransitionId: historyRef.id,
        createdAt: now,
        updatedAt: now,
        externalMappings: { tabitOrderId: null },
      });
      tx.set(historyRef, {
        restaurantId: context.restaurant.id,
        branchId: context.branch.id,
        fromStatus: null,
        toStatus: "DRAFT",
        actorType: "AI",
        actorId: providerName,
        createdAt: now,
      });
      orderDraftId = newOrderRef.id;
    }

    const anchorMessage = Array.isArray(context.recentMessages)
      ? context.recentMessages.find((message) => message.id === anchorMessageId)
      : null;
    const responseChannel = anchorMessage?.channel === "VOICE" ? "VOICE" : (context.session.channel === "VOICE" ? "VOICE" : "TEXT");

    tx.set(assistantRef, {
      sessionId: context.session.id,
      restaurantId: context.restaurant.id,
      branchId: context.branch.id,
      deviceAuthUid: context.session.deviceAuthUid || null,
      role: "ASSISTANT",
      source: "AI",
      visibility: "PUBLIC",
      channel: responseChannel,
      content: result.reply.trim(),
      originalText: result.reply.trim(),
      originalLanguage: context.session.currentGuestLanguage || context.session.language || "he",
      detectedLanguage: context.session.currentGuestLanguage || context.session.language || "he",
      responseLanguage: context.session.currentGuestLanguage || context.session.language || "he",
      staffTranslation: null,
      guestTranslation: null,
      translationStatus: "PENDING",
      translationError: null,
      voice: null,
      clientMessageId: assistantMessageId,
      actorId: providerName,
      groundingStatus: result.groundingStatus,
      grounding,
      createdAt: now,
    }, { merge: false });

    const summary = mergeSummary(liveSession.summary, result.summaryPatch);
    const conversationFocus = deriveConversationFocus(result, assistantMessageId)
      ?? mapConversationFocus(context.session?.conversationFocus);
    const needsHuman = state.requiresHuman || result.requiresHumanReview || result.groundingStatus === "NEEDS_HUMAN";
    const clearedSummary = !needsHuman && summary.requiresHumanReview
      ? { ...summary, requiresHumanReview: false }
      : summary;
    tx.update(sessionRef, {
      agentStatus: needsHuman ? "NEEDS_HUMAN" : "IDLE",
      controlMode: needsHuman ? "PAUSED" : "AI_ACTIVE",
      humanOwnerId: null,
      activeAgentRunId: null,
      lastMessageAt: now,
      lastMessagePreview: result.reply.trim().slice(0, 180),
      lastMessageRole: "ASSISTANT",
      lastMessageId: assistantMessageId,
      messageCount: FieldValue.increment(1),
      orderDraftId,
      summary: clearedSummary,
      conversationFocus: conversationFocus ? { ...conversationFocus, updatedAt: now } : null,
      updatedAt: now,
    });

    tx.set(runRef, {
      sessionId: context.session.id,
      triggerType,
      triggerId,
      runId,
      controlRevision: expectedControlRevision,
      anchorMessageId,
      status: "COMPLETED",
      leaseExpiresAt: null,
      provider: providerName,
      model: meta.model,
      providerResponseId: meta.responseId,
      toolRounds: meta.toolRounds,
      toolTrace: meta.toolTrace,
      temperature: meta.temperature,
      safetyIntervention: meta.safetyIntervention,
      providerCallCount: meta.providerCallCount,
      providerLatencyMs: meta.providerLatencyMs,
      recoveryAttempts: meta.recoveryAttempts,
      combinedStructuredOutput: meta.combinedStructuredOutput,
      combinedCompatibilityFallbacks: meta.combinedCompatibilityFallbacks,
      modelFallbackCount: meta.modelFallbackCount,
      modelCooldownSkips: meta.modelCooldownSkips,
      menuCatalogCacheStatus: meta.menuCatalogCacheStatus,
      menuCatalogCacheAgeMs: meta.menuCatalogCacheAgeMs,
      groundingStatus: result.groundingStatus,
      evidenceIds: asArray(result.evidenceIds).map(String),
      grounding,
      assistantMessageId,
      actionCount: result.actions.length,
      completedAt: now,
      updatedAt: now,
    }, { merge: true });
    return "COMPLETED";
  });
}
