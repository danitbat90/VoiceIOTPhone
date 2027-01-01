import { operatingAvailable } from "./orderingAvailability.js";
import { recordManualStockOut } from "./branchStock.js";
import { handleStationNoteChange } from "./stationNoteTranslations.js";
import { cleanGuestChatThreads } from "./guestChatRetention.js";
import { manageTable } from "./tableManagement.js";
import { dispatchManagerPush, managerPushStatus, registerManagerPush, unregisterManagerPush } from "./managerPush.js";
import { getMessaging } from "firebase-admin/messaging";
import * as stationDevices from "./stationDevices.js";
import * as staffAccounts from "./staffAccounts.js";
import { getAuth } from "firebase-admin/auth";
import { notifyGuestUpdates } from "./guestUpdates.js";
import { initializeApp } from "firebase-admin/app";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions";
import { defineSecret } from "firebase-functions/params";
import { onDocumentCreated, onDocumentWritten } from "firebase-functions/v2/firestore";
import { demoCheckoutEnabled } from "./payments/providers.js";
import { payplusEnabled } from "./payments/payplus.js";
import { receivePayplus } from "./payments/webhook.js";
import { HttpsError, onCall, onRequest } from "firebase-functions/v2/https";
import { loadAgentTurnContext } from "./agent/context.js";
import { createAgentToolRuntime } from "./agent/tools.js";
import { applyAgentTurnResult } from "./agent/result.js";
import { localizedFailClosedResult, localizedStayActiveResult, localizedTransientFailureResult, isRecoverableApplyError } from "./agent/safety.js";
import { resolveConversationalFallback } from "./agent/evidenceRecovery.js";
import { syncRestaurantKnowledgeVectorStore } from "./agent/knowledgeSync.js";
import { currentConversationMode, isAgentRunCurrent } from "./agent/turnOwnership.js";
import { AgentProviderNotConfiguredError, isAgentProviderConfigured, runConfiguredAgentProvider } from "./providers/registry.js";
import { detectLanguageFromScript, sameBaseLanguage, translateText } from "./providers/translation/index.js";
import { handleMenuCatalogDocumentChange } from "./agent/menuCatalogCache.js";
import { cacheMenuCatalogTranslations as writeMenuCatalogTranslations, serveCachedGuestMenu } from "./menuTranslations.js";
import { shouldEnforceAppCheck } from "./appCheck.js";
import { createTurnLatencyTracker } from "./agent/latency.js";
import {
  GUEST_RUN_LEASE_MS,
  claimedGuestIdentityMatches,
  guestRunClaimDecision,
  prepareGuestTurn,
} from "./agent/guestTurn.js";
import { inspectVoiceGuestMessage, logVoiceTurnEvent } from "./agent/voiceTurn.js";
import {
  loadRestaurantTranscriptPrivacy,
  loadVoiceSessionTranscriptPrivacy,
  maybeScrubVoiceTranscriptAfterTurn,
  processTranscriptPrivacyJobs,
  resolveRestaurantTranscriptPrivacy,
  runTranscriptPrivacyCleanup,
  stampVoiceTranscriptPrivacy,
  enqueueRestaurantVoiceTranscriptScrub,
} from "./agent/transcriptPrivacy.js";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { callerCanOperate, canonicalizeOrderLine, canonicalOrderSubtotal } from "./agent/canonicalOrder.js";
import { TableSessionError, performGuestJoin, performGuestTablePreview, performIssueTableEntryToken, performOpenTableSession } from "./tableSession.js";
import {
  performAddWaitlistEntry,
  performClearTable,
  performGetSeatingBoard,
  performRemoveWaitlistEntry,
  performSaveFloorPlan,
  performSeatWaitlistParty,
  performUpdateGuestLimit,
} from "./seating.js";
import {
  getGuestTableBill as readGuestTableBill,
  listPreparationStations as readPreparationStations,
  saveGuestDraftCart as writeGuestDraftCart,
  setMenuItemPreparationStation as assignMenuItemStation,
  setPreparationStationStatus as writePreparationStationStatus,
  submitGuestOrder as commitGuestOrder,
  submitStaffOrder as commitStaffOrder,
  upsertPreparationStation as writePreparationStation,
} from "./phoneOrdering.js";
import {
  getGuestTableView as readGuestTableView,
  setSharedDishAllocation as writeSharedDishAllocation,
} from "./guestTableView.js";
import {
  addGuestOrderLine as commitGuestOrderLine,
  askGuestMenuAssistant as answerGuestMenuAssistant,
  createGuestLiveVoiceSecret as mintGuestLiveVoiceSecret,
  speakGuestMenuReply as readGuestMenuReply,
  executeGuestLiveVoiceTool as runGuestLiveVoiceTool,
  loadGuestBranchMenu,
  staffGuestMenuThreads,
  loadStaffOrderEntry,
  loadGuestTableOrder,
  removeGuestOrderLine as commitGuestOrderRemoval,
  sendGuestServiceRequest,
  cancelGuestServiceRequest,
  updateGuestOrderQuantity as commitGuestOrderQuantity,
  saveGuestLanguage,
} from "./guestExperience.js";
import {
  advancePreparationTask as movePreparationTask,
  approveGuestOrderLine,
  cancelItemPaymentAccount as releaseItemPaymentAccount,
  closeItemPaymentAccount as finishItemPaymentAccount,
  closeTableSession as finishTableSession,
  hostedCheckout,
  reconcilePayplus,
  completeGuestCheckout as settleGuestCheckout,
  getStationServiceQueue,
  completeGuestServiceRequest,
  recallGuestServiceRequest,
  createGuestPaymentRequest as askGuestPayment,
  cancelGuestPaymentRequest as releaseGuestPaymentRequest,
  getBranchFloor as readBranchFloor,
  getBranchApprovalHistory as readBranchApprovalHistory,
  getTableFloor as readTableFloor,
  listKitchenStations as readKitchenStations,
  recordStaffPayment as writeStaffPayment,
  releaseGuestMains,
  releaseStaffMains,
  adjustSubmittedOrderLine as writeSubmittedOrderLine,
  closeUnpaidSeat as writeUnpaidSeatClose,
  priceRemake as writeRemakePrice,
  requestGuestComplaint as writeGuestComplaint,
  acknowledgeGuestComplaint,
  requestRemake as writeRemakeRequest,
} from "./phoneFloor.js";
import { readBranchIncidents } from "./branchIncidents.js";
import { getEndOfDayReport as readEndOfDayReport, recordEndOfDayCashCount as writeEndOfDayCashCount } from "./endOfDayReport.js";

initializeApp();
const db = getFirestore();
const openAiApiKey = defineSecret("OPENAI_API_KEY");
const geminiApiKey = defineSecret("GEMINI_API_KEY");
// Production and any hosted Cloud Run service always enforce App Check.
// Only the local Functions emulator, which cannot mint attestations, skips it.
const enforceAppCheck = shouldEnforceAppCheck();
function leaseExpiry(nowMs = Date.now()) {
  return Timestamp.fromMillis(nowMs + GUEST_RUN_LEASE_MS);
}

async function localizationContext(sessionId) {
  const sessionRef = db.collection("conversationSessions").doc(sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) throw new Error("Conversation does not exist.");
  const session = sessionSnap.data();
  const [restaurantSnap, configSnap] = await Promise.all([
    db.collection("restaurants").doc(String(session.restaurantId ?? "")).get(),
    db.collection("restaurantAiConfigs").doc(String(session.restaurantId ?? "")).get(),
  ]);
  if (!restaurantSnap.exists) throw new Error("Conversation restaurant does not exist.");
  const restaurant = restaurantSnap.data();
  const config = configSnap.exists ? configSnap.data() : {};
  return {
    sessionRef, session, restaurant,
    config: {
      translationProvider: String(config.translationProvider ?? "OPENAI"),
      translationModel: String(config.translationModel ?? "gpt-5-mini"),
      staffLanguage: String(config.staffLanguage ?? restaurant.defaultLanguage ?? "he"),
      autoDetectLanguage: config.autoDetectLanguage !== false,
      autoTranslateForStaff: config.autoTranslateForStaff !== false,
      voiceProvider: String(config.voiceProvider ?? "OPENAI"),
      realtimeModel: String(config.realtimeModel ?? "gpt-realtime"),
      realtimeVoice: String(config.realtimeVoice ?? "marin"),
      transcriptionProvider: String(config.transcriptionProvider ?? "OPENAI"),
      transcriptionModel: String(config.transcriptionModel ?? "gpt-4o-transcribe"),
      ttsProvider: String(config.ttsProvider ?? "OPENAI"),
    },
  };
}

const LANGUAGE_ALIASES = {
  he: "he", heb: "he", hebrew: "he", ivrit: "he",
  en: "en", eng: "en", english: "en", anglais: "en",
  fr: "fr", fra: "fr", fre: "fr", french: "fr", francais: "fr", français: "fr",
  ru: "ru", rus: "ru", russian: "ru", russe: "ru",
  ar: "ar", ara: "ar", arabic: "ar", arabe: "ar",
  es: "es", spa: "es", spanish: "es", espanol: "es", español: "es",
  de: "de", deu: "de", ger: "de", german: "de", deutsch: "de",
};

function preferredLanguage(value, fallback = "he") {
  const candidate = String(value ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (!candidate) return String(fallback || "he");
  const aliased = LANGUAGE_ALIASES[candidate] || LANGUAGE_ALIASES[candidate.split("-")[0]];
  if (aliased) return aliased;
  return /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(candidate) ? candidate : String(fallback || "he");
}

/** Live opening language: sticky after guest switch; otherwise restaurant voice start. */
function resolveLiveStartLanguage(session, restaurant) {
  const voiceStart = preferredLanguage(
    restaurant?.voiceStartLanguage ?? restaurant?.defaultLanguage,
    "he",
  );
  const sessionLanguage = preferredLanguage(session?.language, voiceStart);
  const stickyLanguage = preferredLanguage(
    session?.currentGuestLanguage ?? session?.language,
    sessionLanguage,
  );
  if (String(session?.languageMode ?? "").toUpperCase() === "LOCKED") {
    return sessionLanguage;
  }
  // Guest moved away from the session base language — keep sticky spoken language.
  if (stickyLanguage !== sessionLanguage) return stickyLanguage;
  // Undiverged sessions follow the configured Live Voice start language.
  return voiceStart;
}

async function localizeGuestMessage(sessionId, messageId, initialMessage) {
  const sessionRef = db.collection("conversationSessions").doc(sessionId);
  const messageRef = sessionRef.collection("messages").doc(messageId);
  const [currentSnap, localization] = await Promise.all([messageRef.get(), localizationContext(sessionId)]);
  if (!currentSnap.exists) return initialMessage;
  const current = currentSnap.data();
  if (["READY", "NOT_NEEDED"].includes(String(current.translationStatus ?? "")) && current.detectedLanguage) return current;

  const { session, restaurant, config } = localization;
  const originalText = String(current.originalText ?? current.content ?? "").trim();
  const scriptLanguage = detectLanguageFromScript(originalText);
  const sourceHint = current.originalLanguage ? preferredLanguage(current.originalLanguage, "und") : null;
  const knownSourceLanguage = sourceHint && sourceHint !== "und" ? sourceHint : scriptLanguage;
  const fallbackLanguage = preferredLanguage(session.currentGuestLanguage ?? session.language, "he");
  // AUTO + autoDetect: follow the guest message. LOCKED / autoDetect off: keep session language.
  const detectedLanguage = (session.languageMode === "LOCKED" || config.autoDetectLanguage === false)
    ? fallbackLanguage
    : (knownSourceLanguage || fallbackLanguage);
  const responseLanguage = session.languageMode === "LOCKED"
    ? preferredLanguage(session.language, fallbackLanguage)
    : detectedLanguage;
  const staffHint = preferredLanguage(config.staffLanguage || restaurant.defaultLanguage, "he");
  const translationStatus = staffHint && sameBaseLanguage(detectedLanguage, staffHint) ? "NOT_NEEDED" : "PENDING";

  const batch = db.batch();
  batch.set(messageRef, {
    originalText, detectedLanguage, responseLanguage,
    staffTranslation: current.staffTranslation ?? null,
    guestTranslation: current.guestTranslation ?? null,
    translationStatus,
    translationError: null,
  }, { merge: true });
  batch.set(sessionRef, {
    ...(session.languageMode === "LOCKED" ? {} : { currentGuestLanguage: responseLanguage }),
    lastDetectedLanguage: detectedLanguage,
    staffLanguage: staffHint,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  await batch.commit();
  return { ...current, detectedLanguage, responseLanguage, translationStatus, translationError: null };
}

async function translateGuestMessageForStaff(sessionId, messageId) {
  const messageRef = db.collection("conversationSessions").doc(sessionId).collection("messages").doc(messageId);
  const currentSnap = await messageRef.get();
  if (!currentSnap.exists) return;
  const current = currentSnap.data();
  if (["READY", "NOT_NEEDED"].includes(String(current.translationStatus ?? ""))) return;
  const originalText = String(current.originalText ?? current.content ?? "").trim();
  if (!originalText) {
    await messageRef.set({ translationStatus: "NOT_NEEDED", translationError: null }, { merge: true });
    return;
  }

  const { restaurant, config } = await localizationContext(sessionId);
  const privacy = resolveRestaurantTranscriptPrivacy(restaurant);
  const storeVoiceTranscript = current.storeTranscriptsApplied === false
    ? false
    : current.storeTranscriptsApplied === true
      ? true
      : privacy.storeTranscripts;
  if (current.channel === "VOICE" && !storeVoiceTranscript) {
    await messageRef.set({ translationStatus: "NOT_NEEDED", translationError: null, staffTranslation: null }, { merge: true });
    return;
  }
  const staffLanguage = preferredLanguage(config.staffLanguage || restaurant.defaultLanguage, "he");
  const sourceLanguage = preferredLanguage(current.detectedLanguage ?? current.originalLanguage, "und");
  if (!config.autoTranslateForStaff || config.translationProvider === "NONE" || sameBaseLanguage(sourceLanguage, staffLanguage)) {
    await messageRef.set({ translationStatus: "NOT_NEEDED", translationError: null, staffTranslation: null }, { merge: true });
    return;
  }
  try {
    const result = await translateText(config, {
      openAiApiKey: String(process.env.OPENAI_API_KEY ?? "").trim(),
      geminiApiKey: String(process.env.GEMINI_API_KEY ?? "").trim(),
    }, { text: originalText, sourceLanguage, targetLanguage: staffLanguage });
    await messageRef.set({
      translationStatus: result.translationNeeded ? "READY" : "NOT_NEEDED",
      translationError: null,
      staffTranslation: result.translationNeeded
        ? { text: result.translatedText, language: staffLanguage, provider: result.provider }
        : null,
      ...(result.detectedLanguage ? { detectedLanguage: preferredLanguage(result.detectedLanguage, sourceLanguage) } : {}),
    }, { merge: true });
  } catch (error) {
    await messageRef.set({
      translationStatus: "ERROR",
      translationError: String(error instanceof Error ? error.message : error).slice(0, 500),
    }, { merge: true });
    logger.warn("Guest staff translation failed after the agent turn started.", {
      sessionId, messageId, error: String(error instanceof Error ? error.message : error).slice(0, 500),
    });
  }
}

async function localizeStaffOrAssistantMessage(sessionId, messageId, message) {
  if ((message.visibility ?? "PUBLIC") !== "PUBLIC" || !["STAFF", "ASSISTANT"].includes(String(message.role))) return;
  const { session, restaurant, config } = await localizationContext(sessionId);
  const messageRef = db.collection("conversationSessions").doc(sessionId).collection("messages").doc(messageId);
  if (config.translationProvider === "NONE") {
    await messageRef.set({ translationStatus: "NOT_NEEDED", translationError: null }, { merge: true });
    return;
  }
  const translationSecrets = { openAiApiKey: String(process.env.OPENAI_API_KEY ?? "").trim(), geminiApiKey: String(process.env.GEMINI_API_KEY ?? "").trim() };
  const selectedSecret = String(config.translationProvider).toUpperCase() === "GEMINI" ? translationSecrets.geminiApiKey : translationSecrets.openAiApiKey;
  if (!selectedSecret) {
    await messageRef.set({ translationStatus: "ERROR", translationError: "Translation provider secret is not configured." }, { merge: true });
    return;
  }
  const text = String(message.originalText ?? message.content ?? "").trim();
  if (!text) return;
  const isStaff = message.role === "STAFF";
  const targetLanguage = isStaff
    ? preferredLanguage(session.currentGuestLanguage ?? session.language, restaurant.defaultLanguage)
    : preferredLanguage(config.staffLanguage || restaurant.defaultLanguage, "he");
  const sourceLanguage = isStaff
    ? preferredLanguage(message.originalLanguage ?? session.staffLanguage ?? config.staffLanguage, targetLanguage)
    : preferredLanguage(message.responseLanguage ?? session.currentGuestLanguage ?? session.language, targetLanguage);
  if (sameBaseLanguage(sourceLanguage, targetLanguage)) {
    await messageRef.set({
      detectedLanguage: sourceLanguage,
      responseLanguage: isStaff ? targetLanguage : sourceLanguage,
      translationStatus: "NOT_NEEDED",
      translationError: null,
      ...(isStaff ? { guestTranslation: null } : { staffTranslation: null }),
    }, { merge: true });
    return;
  }
  try {
    const result = await translateText(config, translationSecrets, { text, sourceLanguage, targetLanguage });
    const patch = {
      detectedLanguage: preferredLanguage(result.detectedLanguage, sourceLanguage),
      responseLanguage: isStaff ? targetLanguage : sourceLanguage,
      translationStatus: result.translationNeeded ? "READY" : "NOT_NEEDED", translationError: null,
      ...(isStaff
        ? { guestTranslation: result.translationNeeded ? { text: result.translatedText, language: targetLanguage, provider: result.provider } : null }
        : { staffTranslation: result.translationNeeded ? { text: result.translatedText, language: targetLanguage, provider: result.provider } : null }),
    };
    await messageRef.set(patch, { merge: true });
  } catch (error) {
    await messageRef.set({ translationStatus: "ERROR", translationError: String(error instanceof Error ? error.message : error).slice(0, 500) }, { merge: true });
  }
}

async function claimGuestAgentRun(sessionId, messageId) {
  const sessionRef = db.collection("conversationSessions").doc(sessionId);
  const runRef = sessionRef.collection("agentRuns").doc(messageId);
  return db.runTransaction(async (tx) => {
    const [sessionSnap, runSnap] = await Promise.all([tx.get(sessionRef), tx.get(runRef)]);
    if (!sessionSnap.exists || sessionSnap.data().status !== "ACTIVE") return null;
    const claimDecision = guestRunClaimDecision(runSnap.exists ? runSnap.data() : null);
    if (!claimDecision.claim) {
      if (claimDecision.reason === "ATTEMPTS_EXHAUSTED") {
        const now = FieldValue.serverTimestamp();
        tx.set(runRef, { status: "FAILED", error: "Maximum turn attempts exhausted.", completedAt: now, updatedAt: now }, { merge: true });
        if (sessionSnap.data().activeAgentRunId === messageId) {
          tx.update(sessionRef, { activeAgentRunId: null, agentStatus: "ERROR", updatedAt: now });
        }
      }
      return {
        skipReason: claimDecision.reason === "LEASE_ACTIVE" ? "PROCESSING"
          : claimDecision.reason === "ATTEMPTS_EXHAUSTED" ? "FAILED" : "SKIPPED",
      };
    }

    const session = sessionSnap.data();
    const now = FieldValue.serverTimestamp();
    const mode = currentConversationMode(session);
    const revision = Math.max(0, Number(session.controlRevision ?? 0));
    const guestTurnReady = session.lastMessageId === messageId && session.lastMessageRole === "GUEST";
    const autoResumeFromPause = mode === "PAUSED"
      && !session.humanOwnerId
      && guestTurnReady;

    if (autoResumeFromPause) {
      const nextRevision = revision + 1;
      tx.set(runRef, {
        sessionId,
        triggerType: "GUEST_MESSAGE",
        triggerId: messageId,
        anchorMessageId: messageId,
        status: "PROCESSING",
        attemptCount: claimDecision.attempt,
        leaseExpiresAt: leaseExpiry(),
        provider: "UNCONFIGURED",
        controlRevision: nextRevision,
        error: null,
        createdAt: runSnap.exists ? runSnap.data().createdAt ?? now : now,
        startedAt: now,
        updatedAt: now,
      }, { merge: true });
      tx.update(sessionRef, {
        controlMode: "AI_ACTIVE",
        controlRevision: nextRevision,
        agentStatus: "RESPONDING",
        activeAgentRunId: messageId,
        humanOwnerId: null,
        updatedAt: now,
      });
      return {
        runId: messageId,
        triggerId: messageId,
        anchorMessageId: messageId,
        triggerType: "GUEST_MESSAGE",
        controlRevision: nextRevision,
        expectedDeviceId: session.deviceId ? String(session.deviceId) : null,
      };
    }

    if (mode !== "AI_ACTIVE" || !guestTurnReady) {
      tx.set(runRef, {
        sessionId,
        triggerType: "GUEST_MESSAGE",
        triggerId: messageId,
        anchorMessageId: messageId,
        status: "SUPERSEDED",
        supersededReason: mode !== "AI_ACTIVE" ? "HUMAN_CONTROL" : "NEWER_PUBLIC_TURN",
        provider: "UNCONFIGURED",
        controlRevision: revision,
        createdAt: runSnap.exists ? runSnap.data().createdAt ?? now : now,
        completedAt: now,
        updatedAt: now,
      }, { merge: true });
      return null;
    }

    tx.set(runRef, {
      sessionId,
      triggerType: "GUEST_MESSAGE",
      triggerId: messageId,
      anchorMessageId: messageId,
      status: "PROCESSING",
      attemptCount: claimDecision.attempt,
      leaseExpiresAt: leaseExpiry(),
      provider: "UNCONFIGURED",
      controlRevision: revision,
      error: null,
      createdAt: runSnap.exists ? runSnap.data().createdAt ?? now : now,
      startedAt: now,
      updatedAt: now,
    }, { merge: true });
    tx.update(sessionRef, {
      activeAgentRunId: messageId,
      agentStatus: "RESPONDING",
      updatedAt: now,
    });
    return {
      runId: messageId,
      triggerId: messageId,
      anchorMessageId: messageId,
      triggerType: "GUEST_MESSAGE",
      controlRevision: revision,
      expectedDeviceId: session.deviceId ? String(session.deviceId) : null,
    };
  });
}

async function claimResumeAgentRun(sessionId, commandId, command) {
  const sessionRef = db.collection("conversationSessions").doc(sessionId);
  const commandRef = sessionRef.collection("agentCommands").doc(commandId);
  const runRef = sessionRef.collection("agentRuns").doc(commandId);
  return db.runTransaction(async (tx) => {
    const [sessionSnap, runSnap] = await Promise.all([tx.get(sessionRef), tx.get(runRef)]);
    if (!sessionSnap.exists || sessionSnap.data().status !== "ACTIVE") return null;
    const claimDecision = guestRunClaimDecision(runSnap.exists ? runSnap.data() : null);
    if (!claimDecision.claim) {
      if (claimDecision.reason === "ATTEMPTS_EXHAUSTED") {
        const now = FieldValue.serverTimestamp();
        tx.set(runRef, { status: "FAILED", error: "Maximum manager-resume attempts exhausted.", completedAt: now, updatedAt: now }, { merge: true });
        tx.set(commandRef, { status: "FAILED", error: "Maximum manager-resume attempts exhausted.", completedAt: now, updatedAt: now }, { merge: true });
        if (sessionSnap.data().activeAgentRunId === commandId) {
          tx.update(sessionRef, { activeAgentRunId: null, agentStatus: "ERROR", updatedAt: now });
        }
      }
      return {
        skipReason: claimDecision.reason === "LEASE_ACTIVE" ? "PROCESSING"
          : claimDecision.reason === "ATTEMPTS_EXHAUSTED" ? "FAILED" : "SKIPPED",
      };
    }

    const session = sessionSnap.data();
    const now = FieldValue.serverTimestamp();
    const revision = Math.max(0, Number(session.controlRevision ?? 0));
    const commandRevision = Number(command.controlRevision);
    const anchorMessageId = typeof command.anchorMessageId === "string" ? command.anchorMessageId : null;
    const lastGuestMessageId = typeof session.lastGuestMessageId === "string" ? session.lastGuestMessageId : null;
    const anchorMatchesLatest = session.lastMessageId === anchorMessageId;
    const anchorMatchesLastGuest = lastGuestMessageId !== null && lastGuestMessageId === anchorMessageId;
    const valid = command.type === "RESUME_AI"
      && command.status === "REQUESTED"
      && command.sessionId === sessionId
      && Number.isInteger(commandRevision)
      && commandRevision >= 0
      && anchorMessageId !== null
      && currentConversationMode(session) === "AI_ACTIVE"
      && revision === commandRevision
      && (anchorMatchesLatest || anchorMatchesLastGuest)
      && session.activeAgentRunId === commandId;

    if (!valid) {
      tx.set(runRef, {
        sessionId,
        triggerType: "MANAGER_RESUME",
        triggerId: commandId,
        anchorMessageId,
        status: "SUPERSEDED",
        supersededReason: "CONTROL_REVISION_CHANGED",
        provider: "UNCONFIGURED",
        controlRevision: commandRevision,
        createdAt: now,
        completedAt: now,
        updatedAt: now,
      }, { merge: true });
      tx.set(commandRef, { status: "SUPERSEDED", updatedAt: now }, { merge: true });
      return null;
    }

    tx.set(runRef, {
      sessionId,
      triggerType: "MANAGER_RESUME",
      triggerId: commandId,
      anchorMessageId,
      status: "PROCESSING",
      attemptCount: claimDecision.attempt,
      leaseExpiresAt: leaseExpiry(),
      provider: "UNCONFIGURED",
      controlRevision: commandRevision,
      requestedBy: command.actorId ?? null,
      error: null,
      createdAt: now,
      startedAt: now,
      updatedAt: now,
    }, { merge: true });
    tx.set(commandRef, { status: "PROCESSING", updatedAt: now }, { merge: true });
    tx.update(sessionRef, { agentStatus: "RESPONDING", updatedAt: now });
    return { runId: commandId, triggerId: commandId, anchorMessageId, triggerType: "MANAGER_RESUME", controlRevision: commandRevision };
  });
}

async function markAgentFailure(sessionId, run, error) {
  const sessionRef = db.collection("conversationSessions").doc(sessionId);
  const runRef = sessionRef.collection("agentRuns").doc(run.runId);
  const commandRef = run.triggerType === "MANAGER_RESUME"
    ? sessionRef.collection("agentCommands").doc(run.triggerId)
    : null;
  const message = error instanceof Error ? error.message : String(error);
  return db.runTransaction(async (tx) => {
    const sessionSnap = await tx.get(sessionRef);
    const now = FieldValue.serverTimestamp();
    if (sessionSnap.exists && !isAgentRunCurrent(sessionSnap.data(), run)) {
      tx.set(runRef, {
        status: "SUPERSEDED",
        supersededReason: "CONTROL_OR_TURN_CHANGED",
        completedAt: now,
        leaseExpiresAt: null,
        updatedAt: now,
      }, { merge: true });
      if (commandRef) tx.set(commandRef, { status: "SUPERSEDED", updatedAt: now }, { merge: true });
      return "SUPERSEDED";
    }

    tx.set(runRef, {
      status: "FAILED",
      error: message.slice(0, 1000),
      updatedAt: now,
      completedAt: now,
      leaseExpiresAt: null,
    }, { merge: true });
    if (commandRef) tx.set(commandRef, { status: "FAILED", updatedAt: now }, { merge: true });
    if (!sessionSnap.exists) return "FAILED";
    tx.update(sessionRef, {
      activeAgentRunId: null,
      agentStatus: "ERROR",
      updatedAt: now,
    });
    return "FAILED";
  });
}

async function finishCommandIfNeeded(sessionId, run, status) {
  if (run.triggerType !== "MANAGER_RESUME") return;
  if (!["COMPLETED", "SUPERSEDED"].includes(status)) return;
  await db.collection("conversationSessions").doc(sessionId)
    .collection("agentCommands").doc(run.triggerId)
    .set({
      status,
      ...(status === "COMPLETED" ? { completedAt: FieldValue.serverTimestamp() } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
}

async function processAgentTurn(sessionId, run, latencyTracker = createTurnLatencyTracker()) {
  let providerContext = null;
  try {
    const context = await latencyTracker.measure("contextLoadMs", () => loadAgentTurnContext(db, sessionId));
    providerContext = {
      ...context,
      turn: {
        triggerType: run.triggerType,
        triggerId: run.triggerId,
        anchorMessageId: run.anchorMessageId,
        controlRevision: run.controlRevision,
      },
    };
    if (!isAgentProviderConfigured(context)) {
      throw new AgentProviderNotConfiguredError("The configured agent provider is unavailable.");
    }
    if (!isAgentRunCurrent(context.session, run)) {
      const runRef = db.collection("conversationSessions").doc(sessionId).collection("agentRuns").doc(run.runId);
      await runRef.set({
        status: "SUPERSEDED",
        supersededReason: "CONTROL_OR_TURN_CHANGED",
        completedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      await finishCommandIfNeeded(sessionId, run, "SUPERSEDED");
      return "SUPERSEDED";
    }
    const result = await latencyTracker.measure("providerMs", () => runConfiguredAgentProvider(providerContext, { db, latencyTracker }));
    const providerName = String(providerContext.aiConfig?.provider ?? "OPENAI");
    const applyStatus = await latencyTracker.measure("applyMs", () => applyAgentTurnResult(db, providerContext, run.triggerId, result, providerName, {
      runId: run.runId,
      triggerType: run.triggerType,
      anchorMessageId: run.anchorMessageId,
      expectedControlRevision: run.controlRevision,
      expectedAnchorMessageId: run.anchorMessageId ?? null,
    }));
    await finishCommandIfNeeded(sessionId, run, applyStatus);
    return applyStatus;
  } catch (error) {
    logger.error("Agent turn failed; returning a recoverable AI clarification instead of automatic human takeover.", {
      sessionId,
      runId: run.runId,
      error: error instanceof Error ? error.message : String(error),
    });
    if (providerContext && isRecoverableApplyError(error)) {
      try {
        const fallback = {
          ...localizedFailClosedResult(providerContext, { human: false, clarification: true, reason: error.message }),
          _providerMeta: { provider: String(providerContext.aiConfig?.provider ?? "OPENAI"), model: providerContext.aiConfig?.model ?? "", safetyIntervention: "ORDER_APPLY_CLARIFICATION" },
        };
        const applyStatus = await latencyTracker.measure("applyMs", () => applyAgentTurnResult(db, providerContext, run.triggerId, fallback, "SYSTEM_CLARIFICATION", {
          runId: run.runId,
          triggerType: run.triggerType,
          anchorMessageId: run.anchorMessageId,
          expectedControlRevision: run.controlRevision,
          expectedAnchorMessageId: run.anchorMessageId ?? null,
        }));
        await finishCommandIfNeeded(sessionId, run, applyStatus);
        return applyStatus;
      } catch (fallbackError) {
        logger.error("Clarification response could not be applied.", {
          sessionId,
          runId: run.runId,
          fallbackError: fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
        });
      }
    }
    if (providerContext) {
      try {
        const failureReason = error instanceof Error ? error.message : String(error);
        const providerUnavailable = /timed out|high demand|try again later|unavailable|quota|resource exhausted/i.test(failureReason);
        const conversational = resolveConversationalFallback(providerContext, failureReason);
        const fallbackBody = conversational
          ?? (providerUnavailable
            ? localizedStayActiveResult(providerContext, failureReason)
            : localizedTransientFailureResult(providerContext, failureReason));
        const fallback = {
          ...fallbackBody,
          _providerMeta: {
            provider: String(providerContext.aiConfig?.provider ?? "OPENAI"),
            model: providerContext.aiConfig?.model ?? "",
            safetyIntervention: conversational?._safetyIntervention
              ?? (providerUnavailable ? "BACKEND_PROVIDER_UNAVAILABLE_STAY_ACTIVE" : "BACKEND_TRANSIENT_FAILURE"),
          },
        };
        const applyStatus = await latencyTracker.measure("applyMs", () => applyAgentTurnResult(db, providerContext, run.triggerId, fallback, "SYSTEM_RECOVERY", {
          runId: run.runId,
          triggerType: run.triggerType,
          anchorMessageId: run.anchorMessageId,
          expectedControlRevision: run.controlRevision,
          expectedAnchorMessageId: run.anchorMessageId ?? null,
        }));
        await finishCommandIfNeeded(sessionId, run, applyStatus);
        return applyStatus;
      } catch (fallbackError) {
        logger.error("Recoverable failure response could not be applied.", {
          sessionId,
          runId: run.runId,
          fallbackError: fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
        });
      }
    }
    return await markAgentFailure(sessionId, run, error);
  } finally {
    try {
      await db.collection("conversationSessions").doc(sessionId)
        .collection("agentRuns").doc(run.runId)
        .set({ latency: latencyTracker.snapshot(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    } catch (metricsError) {
      logger.warn("Unable to persist agent turn latency metrics.", {
        sessionId,
        runId: run.runId,
        error: metricsError instanceof Error ? metricsError.message : String(metricsError),
      });
    }
  }
}

function guestUpdateTrigger(collection) {
  return onDocumentWritten({ document: collection + "/{id}", region: "europe-west1", retry: true }, async event => {
    if (!event.data) return;
    const record = snapshot => snapshot.exists ? { ...snapshot.data(), id: snapshot.id } : null;
    await notifyGuestUpdates(db, collection, record(event.data.before), record(event.data.after));
  });
}

export const onGuestMenuStockChanged = guestUpdateTrigger("menuItems");
export const onGuestBranchStockChanged = guestUpdateTrigger("menuItemBranchSettings");
export const onGuestPaymentSettingsChanged = guestUpdateTrigger("restaurants");
export const onGuestOrderChanged = guestUpdateTrigger("orders");
export const onGuestTaskChanged = guestUpdateTrigger("preparationTasks");
export const onGuestAccountChanged = guestUpdateTrigger("itemPaymentAccounts");
export const onGuestPaymentIntentChanged = guestUpdateTrigger("paymentIntents");
export const onGuestPaymentChanged = guestUpdateTrigger("payments");

function menuCatalogInvalidationTrigger(collectionName, document) {
  return onDocumentWritten(
    { document, region: "europe-west1", retry: true },
    async (event) => {
      if (!event.data) return;
      try {
        if (collectionName === "menuItems" || collectionName === "menuItemBranchSettings") {
          await recordManualStockOut(db, event.data.before, event.data.after);
        }
        await handleMenuCatalogDocumentChange(db, collectionName, event.data.before, event.data.after);
      } catch (error) {
        logger.error("Menu catalog cache invalidation failed.", {
          collectionName,
          documentId: Object.values(event.params ?? {}).join("/"),
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
  );
}

// Menu catalog reads are cached across guest turns. These write triggers bump tiny version
// documents so warm Functions instances refresh only when the manager actually changes menu
// data or branch availability/settings. The 4-hour cache TTL remains a safety net.
export const onMenuChangedInvalidateAgentCatalog = menuCatalogInvalidationTrigger("menus", "menus/{menuId}");
export const onMenuCategoryChangedInvalidateAgentCatalog = menuCatalogInvalidationTrigger("menuCategories", "menuCategories/{categoryId}");
export const onMenuItemChangedInvalidateAgentCatalog = menuCatalogInvalidationTrigger("menuItems", "menuItems/{menuItemId}");
export const onModifierGroupChangedInvalidateAgentCatalog = menuCatalogInvalidationTrigger("modifierGroups", "modifierGroups/{modifierGroupId}");
export const onMenuItemBranchSettingChangedInvalidateAgentCatalog = menuCatalogInvalidationTrigger(
  "menuItemBranchSettings",
  "menuItemBranchSettings/{settingId}",
);

async function applyVoiceTranscriptPrivacyAfterTurn(sessionId, messageId, message, privacy, outcome) {
  if (String(message?.channel ?? "") !== "VOICE") return;
  const cleanup = await maybeScrubVoiceTranscriptAfterTurn(db, {
    sessionId,
    messageId,
    message,
    policy: privacy,
    status: outcome.status,
    skipReason: outcome.skipReason ?? null,
    attemptsExhausted: outcome.attemptsExhausted,
  });
  if (cleanup.pending) {
    logger.warn("Voice transcript privacy cleanup is pending retry.", {
      sessionId,
      messageId,
      reason: cleanup.error ?? "cleanup_failed",
    });
  }
}

async function persistRejectedTurnLatency(sessionId, runId, latencyTracker) {
  try {
    await db.collection("conversationSessions").doc(sessionId)
      .collection("agentRuns").doc(runId)
      .set({ latency: latencyTracker.snapshot(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  } catch (metricsError) {
    logger.warn("Unable to persist rejected guest turn latency metrics.", { sessionId, runId, error: metricsError });
  }
}

async function executeGuestAgentTurn(sessionId, messageId, message) {
  const isVoice = String(message?.channel ?? "") === "VOICE";
  let privacy = null;
  let authoritativeVoiceRestaurantId = null;

  // Privacy is applied before ANY voice-message identity rejection. A malformed
  // or forged voice write must not escape the restaurant's retention policy
  // merely because it is rejected before entering the agent pipeline. Resolve
  // tenant identity from the parent session, never from message.restaurantId.
  if (isVoice) {
    const resolved = await loadVoiceSessionTranscriptPrivacy(db, sessionId);
    privacy = resolved.policy;
    authoritativeVoiceRestaurantId = resolved.restaurantId;
    await stampVoiceTranscriptPrivacy(db, sessionId, messageId, privacy);
  }

  if (message.sessionId !== sessionId || message.clientMessageId !== messageId) {
    logger.warn("Ignoring guest message with invalid identity metadata.", { sessionId, messageId });
    if (isVoice) {
      await applyVoiceTranscriptPrivacyAfterTurn(sessionId, messageId, message, privacy, { status: "REJECTED" });
    }
    return { status: "REJECTED", runId: null };
  }

  const voiceInspection = inspectVoiceGuestMessage(sessionId, messageId, message);
  if (voiceInspection.action === "ignore_partial") {
    logVoiceTurnEvent("voiceTurnPartialIgnored", {
      sessionId,
      messageId,
      provider: message?.voice?.provider ?? null,
      reason: voiceInspection.reason,
    });
    await applyVoiceTranscriptPrivacyAfterTurn(sessionId, messageId, message, privacy, {
      status: "SKIPPED",
      skipReason: "PARTIAL",
    });
    return { status: "SKIPPED", runId: null };
  }
  if (voiceInspection.action === "reject") {
    logger.warn("Ignoring guest voice message with invalid turn identity.", {
      sessionId,
      messageId,
      reason: voiceInspection.reason,
    });
    await applyVoiceTranscriptPrivacyAfterTurn(sessionId, messageId, message, privacy, { status: "REJECTED" });
    return { status: "REJECTED", runId: null };
  }

  let restaurantId = isVoice ? String(authoritativeVoiceRestaurantId ?? "") : String(message.restaurantId ?? "");
  if (!restaurantId) {
    const sessionSnap = await db.collection("conversationSessions").doc(sessionId).get();
    restaurantId = String(sessionSnap.data()?.restaurantId ?? "");
  }
  if (!privacy) {
    privacy = restaurantId
      ? await loadRestaurantTranscriptPrivacy(db, restaurantId)
      : { storeTranscripts: true, transcriptRetentionDays: 30 };
  }

  const latencyTracker = createTurnLatencyTracker();
  const prepared = await prepareGuestTurn({
    sessionId,
    messageId,
    message,
    latencyTracker,
    localize: localizeGuestMessage,
    claim: claimGuestAgentRun,
  });
  message = prepared.message;
  const run = prepared.run;
  if (!run) {
    await applyVoiceTranscriptPrivacyAfterTurn(sessionId, messageId, message, privacy, {
      status: "SKIPPED",
      skipReason: "SKIPPED",
    });
    return { status: "SKIPPED", runId: null };
  }
  if (run.skipReason) {
    if (voiceInspection.action === "accept") {
      logVoiceTurnEvent("voiceTurnDuplicate", {
        sessionId,
        provider: voiceInspection.provider,
        voiceTurnId: voiceInspection.voiceTurnId,
        messageId,
        reason: run.skipReason,
      });
    }
    await applyVoiceTranscriptPrivacyAfterTurn(sessionId, messageId, message, privacy, {
      status: run.skipReason,
      skipReason: run.skipReason,
      attemptsExhausted: run.skipReason === "FAILED",
    });
    return { status: run.skipReason, runId: null };
  }
  if (voiceInspection.action === "accept") {
    logVoiceTurnEvent("voiceTurnAccepted", {
      sessionId,
      provider: voiceInspection.provider,
      voiceTurnId: voiceInspection.voiceTurnId,
      messageId,
    });
  }

  // The claim transaction already loaded the session. Check identity before another read.
  if (!claimedGuestIdentityMatches(message, run)) {
    await markAgentFailure(sessionId, run, new Error("Guest message identity does not match its conversation session."));
    await persistRejectedTurnLatency(sessionId, run.runId, latencyTracker);
    await applyVoiceTranscriptPrivacyAfterTurn(sessionId, messageId, message, privacy, { status: "REJECTED" });
    return { status: "REJECTED", runId: run.runId };
  }
  if (message.translationStatus === "PENDING") {
    void translateGuestMessageForStaff(sessionId, messageId).catch((error) => {
      logger.warn("Deferred guest staff translation failed.", { sessionId, messageId, error });
    });
  }
  const status = await processAgentTurn(sessionId, run, latencyTracker);
  await applyVoiceTranscriptPrivacyAfterTurn(sessionId, messageId, message, privacy, {
    status,
    attemptsExhausted: false,
  });
  return { status, runId: run.runId };
}

export const mutateCanonicalOrderDraft = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Staff authentication is required.");
    const operation = String(request.data?.operation ?? "").toUpperCase();
    const rawItems = Array.isArray(request.data?.items) ? request.data.items : [];
    const guestNotes = String(request.data?.guestNotes ?? "").trim();
    if (!["CREATE", "UPDATE"].includes(operation)) throw new HttpsError("invalid-argument", "operation must be CREATE or UPDATE.");
    if (!rawItems.length || rawItems.length > 20) throw new HttpsError("invalid-argument", "An order must contain 1-20 lines.");
    if (guestNotes.length > 1000) throw new HttpsError("invalid-argument", "Guest notes are too long.");

    try {
      return await db.runTransaction(async (tx) => {
        const orderRef = operation === "UPDATE"
          ? db.collection("orderDrafts").doc(String(request.data?.orderId ?? ""))
          : db.collection("orderDrafts").doc();
        const [profileSnap, existingOrderSnap] = await Promise.all([
          tx.get(db.collection("users").doc(request.auth.uid)),
          operation === "UPDATE" ? tx.get(orderRef) : Promise.resolve(null),
        ]);
        if (!profileSnap.exists) throw new HttpsError("permission-denied", "Active staff profile is required.");
        if (operation === "UPDATE" && !existingOrderSnap?.exists) throw new HttpsError("not-found", "Order draft does not exist.");
        const existingOrder = existingOrderSnap?.data() ?? null;
        if (existingOrder && existingOrder.status !== "DRAFT") throw new HttpsError("failed-precondition", "Only DRAFT orders can be edited.");
        const restaurantId = existingOrder?.restaurantId ?? String(request.data?.restaurantId ?? "");
        const branchId = existingOrder?.branchId ?? String(request.data?.branchId ?? "");
        const tableId = existingOrder?.tableId ?? String(request.data?.tableId ?? "");
        if (!restaurantId || !branchId || !tableId) throw new HttpsError("invalid-argument", "restaurantId, branchId, and tableId are required.");
        if (!callerCanOperate(profileSnap.data(), restaurantId, branchId)) throw new HttpsError("permission-denied", "Caller cannot operate this branch.");

        const [restaurantSnap, branchSnap, tableSnap] = await Promise.all([
          tx.get(db.collection("restaurants").doc(restaurantId)),
          tx.get(db.collection("branches").doc(branchId)),
          tx.get(db.collection("tables").doc(tableId)),
        ]);
        if (!restaurantSnap.exists || !branchSnap.exists || !tableSnap.exists) throw new HttpsError("failed-precondition", "Restaurant, branch, or table is missing.");
        const restaurant = restaurantSnap.data();
        const branch = branchSnap.data();
        const table = tableSnap.data();
        if (branch.restaurantId !== restaurantId || table.restaurantId !== restaurantId || table.branchId !== branchId) {
          throw new HttpsError("failed-precondition", "Order tenant linkage is invalid.");
        }
        if (!operatingAvailable(restaurant, branch, table)) {
          throw new HttpsError("failed-precondition", "Ordering is not currently available.");
        }
        const conversationSessionId = existingOrder?.conversationSessionId
          ?? (request.data?.conversationSessionId ? String(request.data.conversationSessionId) : null);
        if (conversationSessionId) {
          const sessionSnap = await tx.get(db.collection("conversationSessions").doc(conversationSessionId));
          const session = sessionSnap.exists ? sessionSnap.data() : null;
          if (!session || session.restaurantId !== restaurantId || session.branchId !== branchId || session.tableId !== tableId) {
            throw new HttpsError("failed-precondition", "Conversation/order linkage is invalid.");
          }
        }

        const canonicalInputs = [];
        for (const rawLine of rawItems) {
          const menuItemId = String(rawLine?.menuItemId ?? "");
          if (!menuItemId) throw new HttpsError("invalid-argument", "Every line requires menuItemId.");
          const itemSnap = await tx.get(db.collection("menuItems").doc(menuItemId));
          if (!itemSnap.exists || itemSnap.data().restaurantId !== restaurantId) throw new HttpsError("failed-precondition", "Menu item is missing or belongs to another restaurant.");
          const item = { id: itemSnap.id, ...itemSnap.data() };
          const [menuSnap, categorySnap, settingSnap, modifierSnap] = await Promise.all([
            tx.get(db.collection("menus").doc(String(item.menuId ?? ""))),
            tx.get(db.collection("menuCategories").doc(String(item.categoryId ?? ""))),
            tx.get(db.collection("menuItemBranchSettings").doc(`${branchId}_${menuItemId}`)),
            tx.get(db.collection("modifierGroups").where("menuItemId", "==", menuItemId)),
          ]);
          const menu = menuSnap.exists ? menuSnap.data() : null;
          const category = categorySnap.exists ? categorySnap.data() : null;
          const menuBranches = Array.isArray(menu?.branchIds) ? menu.branchIds.map(String) : [];
          if (!menu || !category || menu.restaurantId !== restaurantId || category.restaurantId !== restaurantId
            || category.menuId !== item.menuId || menu.active === false || category.active === false || item.available === false
            || settingSnap.data()?.available === false || (menuBranches.length && !menuBranches.includes(branchId))) {
            throw new HttpsError("failed-precondition", `${item.name || "Menu item"} is unavailable.`);
          }
          canonicalInputs.push({
            rawLine,
            item,
            groups: modifierSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() }))
              .filter((group) => group.restaurantId === restaurantId && group.menuItemId === menuItemId),
          });
        }
        const items = canonicalInputs.map(({ rawLine, item, groups }) => canonicalizeOrderLine(rawLine, item, groups));
        if (new Set(items.map((line) => line.lineId)).size !== items.length) {
          throw new HttpsError("invalid-argument", "Order line IDs must be unique.");
        }
        const now = FieldValue.serverTimestamp();
        const patch = { items, subtotal: canonicalOrderSubtotal(items), guestNotes, updatedAt: now };
        if (operation === "UPDATE") {
          tx.update(orderRef, patch);
        } else {
          const historyRef = orderRef.collection("history").doc();
          tx.set(orderRef, {
            restaurantId, branchId, tableId, tableLabel: String(table.label ?? tableId),
            conversationSessionId,
            status: "DRAFT", currency: String(restaurant.currency ?? "ILS"), ...patch,
            guestConfirmed: false, confirmedAt: null, statusUpdatedAt: now,
            lastTransitionId: historyRef.id, createdAt: now,
          });
          tx.set(historyRef, {
            restaurantId, branchId, fromStatus: null, toStatus: "DRAFT",
            actorType: "STAFF", actorId: request.auth.uid, createdAt: now,
          });
        }
        return { orderId: orderRef.id };
      });
    } catch (error) {
      if (error instanceof HttpsError) throw error;
      logger.error("Canonical order mutation failed.", { operation, uid: request.auth.uid, error });
      throw new HttpsError("failed-precondition", error instanceof Error ? error.message : "Order mutation failed.");
    }
  },
);

export const onGuestConversationMessage = onDocumentCreated(
  {
    document: "conversationSessions/{sessionId}/messages/{messageId}",
    region: "europe-west1",
    retry: true,
    secrets: [openAiApiKey, geminiApiKey],
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const message = snapshot.data();
    if (message.role !== "GUEST" || message.source !== "DEVICE" || (message.visibility ?? "PUBLIC") !== "PUBLIC") return;
    const { sessionId, messageId } = event.params;
    const outcome = await executeGuestAgentTurn(sessionId, messageId, message);
    // Callable is the primary path. An active lease means that path already owns
    // the turn — exit quietly. Throwing here only produces emulator "killed"
    // noise and useless retries while the callable is still working.
    if (outcome.status === "PROCESSING") {
      logger.debug("Guest trigger skipped; another worker holds the active lease.", { sessionId, messageId });
      return;
    }
  },
);

export const onStaffOrAssistantConversationMessage = onDocumentCreated(
  { document: "conversationSessions/{sessionId}/messages/{messageId}", region: "europe-west1", retry: true, secrets: [openAiApiKey, geminiApiKey] },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const message = snapshot.data();
    if (!["STAFF", "ASSISTANT"].includes(String(message.role))) return;
    await localizeStaffOrAssistantMessage(event.params.sessionId, event.params.messageId, message);
  },
);

export const onManagerAgentCommand = onDocumentCreated(
  {
    document: "conversationSessions/{sessionId}/agentCommands/{commandId}",
    region: "europe-west1",
    retry: true,
    secrets: [openAiApiKey, geminiApiKey],
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const command = snapshot.data();
    if (command.type !== "RESUME_AI") return;
    const { sessionId, commandId } = event.params;
    const run = await claimResumeAgentRun(sessionId, commandId, command);
    if (!run) return;
    // Same dual-path rule: an active lease means another worker already owns the resume.
    if (run.skipReason === "PROCESSING") {
      logger.debug("Manager-resume trigger skipped; another worker holds the active lease.", { sessionId, commandId });
      return;
    }
    if (run.skipReason) return;
    await processAgentTurn(sessionId, run);
  },
);

export const onKnowledgeSyncRequested = onDocumentCreated(
  {
    document: "knowledgeSyncRequests/{requestId}",
    region: "europe-west1",
    retry: false,
    timeoutSeconds: 540,
    secrets: [openAiApiKey],
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const input = snapshot.data();
    const requestRef = snapshot.ref;
    if (input.status !== "REQUESTED" || typeof input.restaurantId !== "string" || !input.restaurantId) return;
    const apiKey = String(process.env.OPENAI_API_KEY ?? "").trim();
    if (apiKey.length < 20) {
      await requestRef.set({ status: "FAILED", error: "OPENAI_API_KEY is not configured.", completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return;
    }
    await requestRef.set({ status: "PROCESSING", startedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    try {
      const result = await syncRestaurantKnowledgeVectorStore(db, input.restaurantId, apiKey, { log: logger });
      await requestRef.set({
        status: "COMPLETED",
        vectorStoreId: result.vectorStoreId,
        branchCount: result.branchCount,
        entryCount: result.entryCount,
        error: null,
        completedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    } catch (error) {
      logger.error("Knowledge vector sync failed.", { requestId: event.params.requestId, restaurantId: input.restaurantId, error });
      await requestRef.set({
        status: "FAILED",
        error: String(error instanceof Error ? error.message : error).slice(0, 1500),
        completedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
  },
);

export const onRestaurantTranscriptPrivacyChanged = onDocumentWritten(
  { document: "restaurants/{restaurantId}", region: "europe-west1" },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!after) return;
    const wasStored = before ? before.storeTranscripts !== false : true;
    const nowStored = after.storeTranscripts !== false;
    if (wasStored && !nowStored) {
      await enqueueRestaurantVoiceTranscriptScrub(db, event.params.restaurantId);
    }
  },
);

export const cleanupVoiceTranscriptPrivacy = onSchedule(
  { schedule: "every 15 minutes", region: "europe-west1", timeoutSeconds: 300 },
  async () => {
    const [expired, jobs, chat] = await Promise.all([
      runTranscriptPrivacyCleanup(db),
      processTranscriptPrivacyJobs(db),
      cleanGuestChatThreads(db),
    ]);
    logger.info("voiceTranscriptPrivacyCleanup", {
      examined: expired.examined,
      jobCount: jobs.length,
      examinedChatThreads: chat.examined,
    });
  },
);

export const getStaffGuestMenuThreads = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await staffGuestMenuThreads(db, request.auth, request.data); }
  catch (error) { mapTableSessionError(error); }
});

// Station translation is advisory; the original operational note remains available.
export const onPreparationNoteChanged = onDocumentWritten(
  { document: "preparationTasks/{taskId}", region: "europe-west1", secrets: [openAiApiKey, geminiApiKey] },
  async event => handleStationNoteChange(db, event.data?.before, event.data?.after, "notes"),
);
export const onServiceNoteChanged = onDocumentWritten(
  { document: "tableSessions/{sessionId}/serviceRequests/{requestId}", region: "europe-west1", secrets: [openAiApiKey, geminiApiKey] },
  async event => handleStationNoteChange(db, event.data?.before, event.data?.after, "note"),
);

export const getManagerPushStatus = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await managerPushStatus(db, request.auth, request.data); }
  catch (error) { mapTableSessionError(error); }
});

export const enableManagerPush = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await registerManagerPush(db, request.auth, request.data); }
  catch (error) { mapTableSessionError(error); }
});

export const disableManagerPush = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await unregisterManagerPush(db, request.auth, request.data); }
  catch (error) { mapTableSessionError(error); }
});

// Firestore changes trigger immediate delivery; the scheduler handles timers, retries and outages.
function managerIncidentTrigger(document) {
  return onDocumentWritten({ document, region: "europe-west1" }, async event => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    const scope = after ?? before;
    if (!scope?.restaurantId || !scope?.branchId) return;
    await dispatchManagerPush(db, payload => getMessaging().send(payload), {
      scope: { restaurantId: scope.restaurantId, branchId: scope.branchId },
    });
  });
}
export const pushOnPreparationChange = managerIncidentTrigger("preparationTasks/{id}");
export const pushOnServiceChange = managerIncidentTrigger("tableSessions/{sessionId}/serviceRequests/{id}");
export const pushOnPaymentFailure = managerIncidentTrigger("paymentFailureIncidents/{id}");
export const pushOnPaymentRequest = managerIncidentTrigger("paymentIntents/{id}");

export const deliverManagerPush = onSchedule(
  { schedule: "* * * * *", region: "europe-west1", timeoutSeconds: 180, maxInstances: 1 },
  async () => {
    // Disabled unless explicitly configured, and never sends from the emulator.
    const result = await dispatchManagerPush(db, (payload) => getMessaging().send(payload));
    logger.info("managerPushDelivery", result);
  },
);

function mapCodedError(error, fallback) {
  const code = String(error?.code ?? "");
  const message = error instanceof Error ? error.message : fallback;
  if (code === "unauthenticated") throw new HttpsError("unauthenticated", message);
  if (code === "invalid-argument") throw new HttpsError("invalid-argument", message);
  if (code === "not-found") throw new HttpsError("not-found", message);
  if (code === "permission-denied") throw new HttpsError("permission-denied", message);
  if (code === "failed-precondition") throw new HttpsError("failed-precondition", message);
  if (code === "resource-exhausted") throw new HttpsError("resource-exhausted", message);
  if (code === "already-exists") throw new HttpsError("already-exists", message);
  return null;
}

function mapTableSessionError(error) {
  if (mapCodedError(error, "Table entry failed.")) return;
  const code = String(error?.code ?? "unknown");
  const message = error instanceof Error ? error.message : "";
  if (code === "internal" && message.startsWith("Multiple OPEN sessions")) {
    logger.error("Table session callable failed.", { code, message });
  } else {
    logger.error("Table session callable failed.", { code });
  }
  throw new HttpsError("internal", "Table entry failed.");
}

function managedTableCallable(action) {
  return onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
    try { return await manageTable(db, request.auth?.uid, action, request.data); }
    catch (error) { mapTableSessionError(error); }
  });
}
export const createManagedTable = managedTableCallable("create");
export const updateManagedTable = managedTableCallable("update");
export const deleteManagedTable = managedTableCallable("delete");

export const getGuestTablePreview = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performGuestTablePreview(db, request.auth, request.data);
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous guest: join the OPEN visit for a valid table token. Staff must open the table first. */
export const setGuestLanguage = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try { return await saveGuestLanguage(db, request.auth, request.data); }
    catch (error) { mapTableSessionError(error); }
  },
);

export const joinOrCreateTableSession = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      const result = await performGuestJoin(db, request.auth, request.data ?? {});
      let menu = null;
      try {
        menu = await loadGuestBranchMenu(db, request.auth, { sessionId: result.session.id, language: result.participant.language });
      } catch (error) {
        logger.warn("Guest menu was not included in the table join.", {
          sessionId: result.session.id,
          code: String(error?.code ?? "unknown"),
        });
      }
      logger.info("joinOrCreateTableSession", {
        sessionId: result.session.id,
        tableId: result.session.tableId,
        sessionCreated: result.sessionCreated,
        participantCreated: result.participantCreated,
        menuIncluded: menu !== null,
      });
      return menu ? { ...result, menu } : result;
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: table service call for the joined OPEN session. */
export const requestGuestService = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await sendGuestServiceRequest(db, request.auth, request.data);
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const cancelGuestService = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await cancelGuestServiceRequest(db, request.auth, request.data);
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const startGuestMains = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await releaseGuestMains(db, request.auth, request.data); }
  catch (error) { mapTableSessionError(error); }
});

export const approveTableOrderLine = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await approveGuestOrderLine(db, request.auth?.uid, request.data); }
  catch (error) { mapTableSessionError(error); }
});

/** Floor staff: mark a pending guest service request completed. */
export const stationServiceQueue = onCall({ region: "europe-west1", enforceAppCheck }, async request => {
  try {
    return await getStationServiceQueue(db, request.auth?.uid, request.data ?? {});
  } catch (error) {
    mapTableSessionError(error);
  }
});

export const completeTableServiceRequest = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await completeGuestServiceRequest(db, request.auth?.uid, request.data);
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const recallTableServiceRequest = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await recallGuestServiceRequest(db, request.auth?.uid, request.data);
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: branch menu for the session joined by this uid. Client branch ids are ignored. */
export const getGuestBranchMenu = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      const menu = await loadGuestBranchMenu(db, request.auth, request.data ?? {});
      return await serveCachedGuestMenu(db, request.auth, request.data ?? {}, menu);
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const cacheMenuCatalogTranslations = onCall(
  {
    region: "europe-west1",
    secrets: [openAiApiKey, geminiApiKey],
    enforceAppCheck,
    timeoutSeconds: 120,
  },
  async (request) => {
    try {
      return await writeMenuCatalogTranslations(db, request.auth?.uid, request.data ?? {}, {
        secrets: {
          openAiApiKey: openAiApiKey.value(),
          geminiApiKey: geminiApiKey.value(),
        },
      });
    } catch (error) {
      if (mapCodedError(error, "Menu translation failed.")) return;
      throw new HttpsError("internal", "Menu translation failed.");
    }
  },
);

/** Anonymous participant: Gemini TTS for the latest stored Gaia reply. The API key stays here. */
export const speakGuestMenuReply = onCall(
  {
    region: "europe-west1",
    secrets: [geminiApiKey],
    enforceAppCheck,
    timeoutSeconds: 30,
  },
  async (request) => {
    try {
      return await readGuestMenuReply(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: one grounded menu-assistant turn. Order actions are not applied. */
export const askGuestMenuAssistant = onCall(
  {
    region: "europe-west1",
    secrets: [openAiApiKey, geminiApiKey],
    enforceAppCheck,
    timeoutSeconds: 120,
  },
  async (request) => {
    try {
      const result = await answerGuestMenuAssistant(db, request.auth, request.data ?? {});
      logger.info("askGuestMenuAssistant", {
        groundingStatus: result.groundingStatus,
        menuInformationUnavailable: result.menuInformationUnavailable,
        assistantUnavailable: result.assistantUnavailable,
        orderingUnavailable: result.orderingUnavailable,
      });
      return result;
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: add one canonical line to this table session's draft. */
export const addGuestOrderLine = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await commitGuestOrderLine(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const removeGuestOrderLine = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await commitGuestOrderRemoval(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const updateGuestOrderQuantity = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await commitGuestOrderQuantity(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: unsent cart. Prices stay on the server at submit. */
export const saveGuestDraftCart = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeGuestDraftCart(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: submit the cart onto the open table bill and the kitchen. */
export const submitGuestOrder = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await commitGuestOrder(db, request.auth, request.data ?? {});
    } catch (error) {
      if (error instanceof TableSessionError && error.orderFailure) {
        throw new HttpsError("failed-precondition", error.message, error.orderFailure);
      }
      mapTableSessionError(error);
    }
  },
);

export const getStaffOrderEntry = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await loadStaffOrderEntry(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const startStaffMains = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await releaseStaffMains(db, request.auth, request.data); }
  catch (error) { mapTableSessionError(error); }
});

export const submitStaffOrder = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await commitStaffOrder(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

function stationDeviceCallable(handler) {
  return onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
    try { return await handler(db, request.auth, request.data); }
    catch (error) { mapTableSessionError(error); }
  });
}

function staffAccountCallable(handler) {
  return onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
    try { return await handler(db, request.auth, request.data ?? {}); }
    catch (error) { mapTableSessionError(error); }
  });
}

export const createStaffInvite = staffAccountCallable(staffAccounts.createStaffInvite);
export const listRestaurantStaff = staffAccountCallable(staffAccounts.listRestaurantStaff);
export const listStaffInvites = staffAccountCallable(staffAccounts.listStaffInvites);
export const resendStaffInvite = staffAccountCallable(staffAccounts.resendStaffInvite);
export const cancelStaffInvite = staffAccountCallable(staffAccounts.cancelStaffInvite);
export const changeStaffRole = staffAccountCallable(staffAccounts.changeStaffRole);
export const setStaffActive = staffAccountCallable(staffAccounts.setStaffActive);
export const previewStaffInvite = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await staffAccounts.previewStaffInvite(db, request.data ?? {}); }
  catch (error) { mapTableSessionError(error); }
});
export const redeemStaffInvite = onCall({ region: "europe-west1", enforceAppCheck }, async (request) => {
  try { return await staffAccounts.redeemStaffInvite(db, getAuth(), request.data ?? {}); }
  catch (error) { mapTableSessionError(error); }
});

export const createStationInvite = stationDeviceCallable(stationDevices.createStationInvite);
export const redeemStationInvite = stationDeviceCallable(stationDevices.redeemStationInvite);
export const listStationDevices = stationDeviceCallable(stationDevices.listStationDevices);
export const revokeStationDevice = stationDeviceCallable(stationDevices.revokeStationDevice);
export const getStationAppearance = stationDeviceCallable(stationDevices.getStationAppearance);

export const getPaymentCapabilities = onCall({ region: "europe-west1", enforceAppCheck }, (request) => {
  if (!request.auth?.uid || request.auth.token?.firebase?.sign_in_provider === "anonymous") {
    throw new HttpsError("permission-denied", "Staff authentication is required.");
  }
  const restaurantId = String(request.data?.restaurantId ?? "").trim();
  return { demoCheckout: demoCheckoutEnabled(), payplusCheckout: Boolean(restaurantId) && payplusEnabled(restaurantId) };
});

/** Anonymous participant: every submitted ticket on this visit, plus the shared bill. */
export const getGuestTableBill = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await readGuestTableBill(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: shared table view for the joined visit. */
export const getGuestTableView = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await readGuestTableView(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: change who shares a table dish, until any share is paid. */
export const setSharedDishAllocation = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeSharedDishAllocation(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const upsertPreparationStation = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writePreparationStation(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const setPreparationStationStatus = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writePreparationStationStatus(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

import { configureBranchServiceRoutes } from "./serviceRouting.js";
export const branchServiceRoutes = onCall({ region: "europe-west1", enforceAppCheck }, async request => {
  try { return await configureBranchServiceRoutes(db, request.auth?.uid, request.data ?? {}); }
  catch (error) { mapTableSessionError(error); }
});

export const listPreparationStations = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await readPreparationStations(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const setMenuItemPreparationStation = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await assignMenuItemStation(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Anonymous participant: current server order for the joined table session. */
export const getGuestTableOrder = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await loadGuestTableOrder(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/**
 * Anonymous participant: ephemeral Gemini Live token. The API key stays here.
 * Tool calls go to executeGuestLiveVoiceTool, not the paired-device voice path.
 */
export const createGuestLiveVoiceSecret = onCall(
  { region: "europe-west1", secrets: [geminiApiKey], enforceAppCheck, timeoutSeconds: 30 },
  async (request) => {
    try {
      return await mintGuestLiveVoiceSecret(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const executeGuestLiveVoiceTool = onCall(
  { region: "europe-west1", secrets: [openAiApiKey, geminiApiKey], enforceAppCheck, timeoutSeconds: 60 },
  async (request) => {
    try {
      return await runGuestLiveVoiceTool(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Authorized seating staff: open one table visit and set its guest limit. */
export const openTableSession = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      const result = await performOpenTableSession(db, request.auth?.uid, request.data ?? {});
      logger.info("openTableSession", {
        sessionId: result.sessionId,
        tableId: result.session.tableId,
        sessionCreated: result.sessionCreated,
      });
      return result;
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const updateTableGuestLimit = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performUpdateGuestLimit(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const clearTable = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performClearTable(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Owner or platform admin: save area and normalized floor coordinates for one branch. */
export const saveFloorPlan = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performSaveFloorPlan(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const getSeatingBoard = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performGetSeatingBoard(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const addWaitlistEntry = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performAddWaitlistEntry(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const removeWaitlistEntry = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performRemoveWaitlistEntry(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const seatWaitlistParty = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performSeatWaitlistParty(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

/** Owner, shift manager, or platform admin: issue, disable, enable, or revoke a table-entry token. */
export const issueTableEntryToken = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await performIssueTableEntryToken(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const listKitchenStations = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await readKitchenStations(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const advancePreparationTask = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await movePreparationTask(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const getEndOfDayReport = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await readEndOfDayReport(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const recordEndOfDayCashCount = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeEndOfDayCashCount(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const getBranchApprovalHistory = onCall(
  { region: "europe-west1", enforceAppCheck },
  async request => {
    try {
      return await readBranchApprovalHistory(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const getBranchFloor = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await readBranchFloor(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const getBranchIncidents = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await readBranchIncidents(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const getTableFloor = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await readTableFloor(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const cancelGuestPaymentRequest = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      const guest = request.auth?.token?.firebase?.sign_in_provider === "anonymous";
      return await releaseGuestPaymentRequest(db, guest ? { auth: request.auth } : { uid: request.auth?.uid }, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const createGuestPaymentRequest = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await askGuestPayment(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const recordStaffPayment = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeStaffPayment(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

const payplusSecrets = [defineSecret("PAYPLUS_API_KEY"), defineSecret("PAYPLUS_SECRET_KEY")];
export const payplusWebhook = onRequest(
  { region: "europe-west1", invoker: "public", maxInstances: 5, secrets: [payplusSecrets[1]] },
  async (req, res) => {
    try {
      const status = await receivePayplus(db, req);
      res.status(status).end();
    } catch {
      logger.warn("PayPlus callback deferred for reconciliation");
      res.status(503).end();
    }
  },
);

export const reconcilePayplusSandbox = onSchedule(
  { region: "europe-west1", schedule: "every 5 minutes", maxInstances: 1, secrets: payplusSecrets },
  async () => reconcilePayplus(db),
);

export const payplusCheckout = onCall(
  { region: "europe-west1", enforceAppCheck, secrets: payplusSecrets },
  async request => {
    try { return await hostedCheckout(db, request.auth, request.data ?? {}); }
    catch (error) { mapTableSessionError(error); }
  },
);

export const completeGuestCheckout = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await settleGuestCheckout(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const cancelItemPaymentAccount = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      const guest = request.auth?.token?.firebase?.sign_in_provider === "anonymous";
      return await releaseItemPaymentAccount(db, guest ? { auth: request.auth } : { uid: request.auth?.uid }, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const closeItemPaymentAccount = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await finishItemPaymentAccount(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const closeTableSession = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await finishTableSession(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const adjustSubmittedOrderLine = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeSubmittedOrderLine(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const acknowledgeComplaint = onCall({ region: "europe-west1", enforceAppCheck }, async request => {
  try { return await acknowledgeGuestComplaint(db, request.auth?.uid, request.data ?? {}); }
  catch (error) { mapTableSessionError(error); }
});

export const requestGuestComplaint = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeGuestComplaint(db, request.auth, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const requestRemake = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeRemakeRequest(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const priceRemake = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeRemakePrice(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

export const closeUnpaidSeat = onCall(
  { region: "europe-west1", enforceAppCheck },
  async (request) => {
    try {
      return await writeUnpaidSeatClose(db, request.auth?.uid, request.data ?? {});
    } catch (error) {
      mapTableSessionError(error);
    }
  },
);

