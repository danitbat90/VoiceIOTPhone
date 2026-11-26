import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { GUEST_RUN_LEASE_MS } from "./guestTurn.js";

export const DEFAULT_TRANSCRIPT_RETENTION_DAYS = 30;
export const MIN_TRANSCRIPT_RETENTION_DAYS = 1;
export const MAX_TRANSCRIPT_RETENTION_DAYS = 365;
export const MS_PER_RETENTION_DAY = 24 * 60 * 60 * 1000;
export const TRANSCRIPT_PRIVACY_CLEANUP_LIMIT = 40;
const ABANDONED_TURN_GRACE_MS = GUEST_RUN_LEASE_MS + 60_000;

const AGENT_RUN_TRANSCRIPT_KEYS = [
  "content", "originalText", "staffTranslation", "guestTranslation", "transcript", "reply",
];

export function normalizeTranscriptRetentionDays(value) {
  const days = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(days) || !Number.isInteger(days)) return DEFAULT_TRANSCRIPT_RETENTION_DAYS;
  if (days < MIN_TRANSCRIPT_RETENTION_DAYS) return DEFAULT_TRANSCRIPT_RETENTION_DAYS;
  if (days > MAX_TRANSCRIPT_RETENTION_DAYS) return MAX_TRANSCRIPT_RETENTION_DAYS;
  return days;
}

export function resolveRestaurantTranscriptPrivacy(restaurant) {
  return {
    storeTranscripts: restaurant?.storeTranscripts !== false,
    transcriptRetentionDays: normalizeTranscriptRetentionDays(restaurant?.transcriptRetentionDays),
  };
}

export function computeTranscriptExpiresAt(createdAt, retentionDays, nowMs = Date.now()) {
  const days = normalizeTranscriptRetentionDays(retentionDays);
  let base = nowMs;
  if (createdAt instanceof Date) base = createdAt.getTime();
  else if (createdAt && typeof createdAt.toDate === "function") base = createdAt.toDate().getTime();
  else if (typeof createdAt === "number") base = createdAt;
  else if (typeof createdAt === "string") {
    const parsed = Date.parse(createdAt);
    if (Number.isFinite(parsed)) base = parsed;
  }
  return new Date(base + days * MS_PER_RETENTION_DAY);
}

export function isVoiceTranscriptMessage(message) {
  return String(message?.channel ?? "") === "VOICE";
}

export function voiceTranscriptTextCopies(message) {
  const texts = [
    message?.content,
    message?.originalText,
    message?.staffTranslation?.text,
    message?.guestTranslation?.text,
    message?.translationError,
  ];
  return texts.map((value) => String(value ?? "").trim()).filter(Boolean);
}

export function hasReadableVoiceTranscript(message) {
  return voiceTranscriptTextCopies(message).length > 0;
}

export function shouldScrubVoiceTranscriptNow({
  storeTranscripts,
  channel,
  status,
  skipReason,
  attemptsExhausted,
}) {
  if (storeTranscripts) return false;
  if (String(channel ?? "") !== "VOICE") return false;
  if (skipReason === "PROCESSING") return false;
  if (status === "FAILED" && attemptsExhausted !== true) return false;
  return true;
}

export function voiceTranscriptPrivacyStamp(policy, createdAt, nowMs = Date.now()) {
  if (policy.storeTranscripts) {
    return {
      transcriptStored: true,
      storeTranscriptsApplied: true,
      transcriptRetentionDaysApplied: policy.transcriptRetentionDays,
      expiresAt: Timestamp.fromDate(computeTranscriptExpiresAt(createdAt, policy.transcriptRetentionDays, nowMs)),
      privacyCleanupPending: false,
      privacyScrubEligibleAt: null,
    };
  }
  return {
    transcriptStored: false,
    storeTranscriptsApplied: false,
    transcriptRetentionDaysApplied: null,
    expiresAt: null,
    privacyCleanupPending: true,
    privacyScrubEligibleAt: null,
  };
}

export function scrubbedVoiceTranscriptPatch(now = FieldValue.serverTimestamp()) {
  return {
    content: "",
    originalText: "",
    staffTranslation: null,
    guestTranslation: null,
    translationError: null,
    translationStatus: "NOT_NEEDED",
    transcriptStored: false,
    privacyScrubbedAt: now,
    privacyCleanupPending: false,
    privacyScrubEligibleAt: now,
  };
}

export function sanitizeConversationSummary(summary, guestTexts) {
  const needles = (Array.isArray(guestTexts) ? guestTexts : [])
    .map((value) => String(value ?? "").trim())
    .filter((value) => value.length >= 4);
  const current = summary && typeof summary === "object" ? summary : {};
  if (!needles.length) {
    return {
      guestCount: current.guestCount ?? null,
      preferences: Array.isArray(current.preferences) ? current.preferences : [],
      allergies: Array.isArray(current.allergies) ? current.allergies : [],
      dietaryRequirements: Array.isArray(current.dietaryRequirements) ? current.dietaryRequirements : [],
      budgetPerGuest: current.budgetPerGuest ?? null,
      specialRequests: Array.isArray(current.specialRequests) ? current.specialRequests : [],
      summaryText: String(current.summaryText ?? ""),
      requiresHumanReview: current.requiresHumanReview === true,
    };
  }
  const strip = (value) => needles.reduce((text, needle) => text.split(needle).join(" "), String(value ?? ""))
    .replace(/\s+/g, " ")
    .trim();
  const filterList = (values) => (Array.isArray(values) ? values : []).filter((entry) => (
    !needles.some((needle) => String(entry).trim() === needle || String(entry).includes(needle))
  ));
  return {
    guestCount: current.guestCount ?? null,
    preferences: filterList(current.preferences),
    allergies: filterList(current.allergies),
    dietaryRequirements: filterList(current.dietaryRequirements),
    budgetPerGuest: current.budgetPerGuest ?? null,
    specialRequests: filterList(current.specialRequests),
    summaryText: strip(current.summaryText),
    requiresHumanReview: current.requiresHumanReview === true,
  };
}

export function agentRunOmitsTranscriptFields(run) {
  if (!run || typeof run !== "object") return true;
  return AGENT_RUN_TRANSCRIPT_KEYS.every((key) => run[key] === undefined);
}

function millis(value, fallback = 0) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function isVoiceTranscriptEligibleForCleanup(message, session, run, nowMs = Date.now()) {
  if (!isVoiceTranscriptMessage(message)) return false;
  if (message.privacyScrubbedAt) return false;
  if (!hasReadableVoiceTranscript(message) && message.privacyCleanupPending !== true) return false;

  const expiresAtMs = millis(message.expiresAt, 0);
  if (message.transcriptStored === true && expiresAtMs > 0 && expiresAtMs <= nowMs) return true;

  if (message.privacyCleanupPending !== true && message.storeTranscriptsApplied !== false) return false;

  if (message.privacyScrubEligibleAt) return true;

  if ((session?.activeAgentRunId ?? null) === (message.id ?? message.clientMessageId)) return false;
  if (String(run?.status ?? "") === "PROCESSING" && millis(run?.leaseExpiresAt, 0) > nowMs) return false;

  const createdAtMs = millis(message.createdAt, nowMs);
  return nowMs - createdAtMs >= ABANDONED_TURN_GRACE_MS;
}

export function failClosedTranscriptPrivacy() {
  return {
    storeTranscripts: false,
    transcriptRetentionDays: DEFAULT_TRANSCRIPT_RETENTION_DAYS,
  };
}

export async function loadRestaurantTranscriptPrivacy(db, restaurantId) {
  const normalizedRestaurantId = String(restaurantId ?? "").trim();
  if (!normalizedRestaurantId) return failClosedTranscriptPrivacy();
  const snap = await db.collection("restaurants").doc(normalizedRestaurantId).get();
  if (!snap.exists) return failClosedTranscriptPrivacy();
  return resolveRestaurantTranscriptPrivacy(snap.data());
}

/**
 * Resolve voice privacy from the authoritative parent conversation session,
 * never from tenant ids supplied on the guest message itself. Missing session
 * or restaurant configuration fails closed so malformed/rejected voice writes
 * are still eligible for transcript scrubbing.
 */
export async function loadVoiceSessionTranscriptPrivacy(db, sessionId) {
  const normalizedSessionId = String(sessionId ?? "").trim();
  if (!normalizedSessionId) {
    return { sessionExists: false, restaurantId: null, policy: failClosedTranscriptPrivacy() };
  }
  const sessionSnap = await db.collection("conversationSessions").doc(normalizedSessionId).get();
  if (!sessionSnap.exists) {
    return { sessionExists: false, restaurantId: null, policy: failClosedTranscriptPrivacy() };
  }
  const restaurantId = String(sessionSnap.data()?.restaurantId ?? "").trim();
  if (!restaurantId) {
    return { sessionExists: true, restaurantId: null, policy: failClosedTranscriptPrivacy() };
  }
  const policy = await loadRestaurantTranscriptPrivacy(db, restaurantId);
  return { sessionExists: true, restaurantId, policy };
}

export async function stampVoiceTranscriptPrivacy(db, sessionId, messageId, policy) {
  const messageRef = db.collection("conversationSessions").doc(sessionId).collection("messages").doc(messageId);
  const snap = await messageRef.get();
  if (!snap.exists) return { stamped: false };
  const message = snap.data();
  if (!isVoiceTranscriptMessage(message)) return { stamped: false };
  if (message.privacyScrubbedAt) return { stamped: false, alreadyScrubbed: true };
  if (message.storeTranscriptsApplied !== undefined && message.privacyCleanupPending !== undefined) {
    return { stamped: false, alreadyStamped: true };
  }
  const stamp = voiceTranscriptPrivacyStamp(policy, message.createdAt ?? new Date());
  await messageRef.set(stamp, { merge: true });
  return { stamped: true, stamp };
}

export async function markVoiceTranscriptScrubEligible(db, sessionId, messageId) {
  const messageRef = db.collection("conversationSessions").doc(sessionId).collection("messages").doc(messageId);
  await messageRef.set({
    privacyCleanupPending: true,
    privacyScrubEligibleAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}

export async function scrubVoiceTranscriptMessage(db, sessionId, messageId) {
  const sessionRef = db.collection("conversationSessions").doc(sessionId);
  const messageRef = sessionRef.collection("messages").doc(messageId);
  let result = { scrubbed: false, alreadyScrubbed: false };

  await db.runTransaction(async (tx) => {
    const [messageSnap, sessionSnap] = await Promise.all([tx.get(messageRef), tx.get(sessionRef)]);
    if (!messageSnap.exists) {
      result = { scrubbed: false, alreadyScrubbed: false, missing: true };
      return;
    }
    const message = { id: messageSnap.id, ...messageSnap.data() };
    if (!isVoiceTranscriptMessage(message)) {
      result = { scrubbed: false, alreadyScrubbed: false, notVoice: true };
      return;
    }
    const guestTexts = voiceTranscriptTextCopies(message);
    const alreadyClean = !guestTexts.length && message.privacyScrubbedAt;
    if (alreadyClean) {
      result = { scrubbed: false, alreadyScrubbed: true };
      return;
    }
    tx.set(messageRef, scrubbedVoiceTranscriptPatch(), { merge: true });
    if (sessionSnap.exists) {
      const session = sessionSnap.data();
      const preview = String(session.lastMessagePreview ?? "");
      const sessionPatch = { updatedAt: FieldValue.serverTimestamp() };
      if (guestTexts.some((text) => preview && (preview === text || text.startsWith(preview) || preview.startsWith(text.slice(0, 180))))) {
        if (session.lastMessageId === messageId || session.lastGuestMessageId === messageId) {
          sessionPatch.lastMessagePreview = "";
        }
      }
      if (session.summary) {
        sessionPatch.summary = sanitizeConversationSummary(session.summary, guestTexts);
      }
      tx.set(sessionRef, sessionPatch, { merge: true });
    }
    result = { scrubbed: true, alreadyScrubbed: false };
  });
  return result;
}

export async function maybeScrubVoiceTranscriptAfterTurn(db, input) {
  const policy = input.policy ?? { storeTranscripts: true };
  const message = input.message ?? {};
  if (!shouldScrubVoiceTranscriptNow({
    storeTranscripts: policy.storeTranscripts,
    channel: message.channel,
    status: input.status,
    skipReason: input.skipReason,
    attemptsExhausted: input.attemptsExhausted,
  })) {
    if (isVoiceTranscriptMessage(message) && policy.storeTranscripts) {
      await stampVoiceTranscriptPrivacy(db, input.sessionId, input.messageId, policy);
    }
    return { scrubbed: false, deferred: true };
  }
  await markVoiceTranscriptScrubEligible(db, input.sessionId, input.messageId);
  try {
    return await scrubVoiceTranscriptMessage(db, input.sessionId, input.messageId);
  } catch (error) {
    return { scrubbed: false, pending: true, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function runTranscriptPrivacyCleanup(db, { limit = TRANSCRIPT_PRIVACY_CLEANUP_LIMIT } = {}) {
  const now = Timestamp.now();
  const pendingSnap = await db.collectionGroup("messages")
    .where("privacyCleanupPending", "==", true)
    .limit(limit)
    .get();
  const expiredSnap = await db.collectionGroup("messages")
    .where("transcriptStored", "==", true)
    .where("expiresAt", "<=", now)
    .limit(limit)
    .get();

  const seen = new Set();
  const targets = [];
  for (const snap of [...pendingSnap.docs, ...expiredSnap.docs]) {
    if (seen.has(snap.ref.path)) continue;
    seen.add(snap.ref.path);
    targets.push(snap);
  }

  const outcomes = [];
  for (const snap of targets) {
    const sessionId = String(snap.get("sessionId") ?? snap.ref.parent.parent?.id ?? "");
    const messageId = snap.id;
    if (!sessionId) continue;
    const sessionSnap = await db.collection("conversationSessions").doc(sessionId).get();
    const runSnap = await db.collection("conversationSessions").doc(sessionId).collection("agentRuns").doc(messageId).get();
    const message = { id: messageId, ...snap.data() };
    if (!isVoiceTranscriptEligibleForCleanup(message, sessionSnap.exists ? sessionSnap.data() : null, runSnap.exists ? runSnap.data() : null)) {
      outcomes.push({ sessionId, messageId, skipped: true });
      continue;
    }
    outcomes.push({ sessionId, messageId, ...(await scrubVoiceTranscriptMessage(db, sessionId, messageId)) });
  }
  return { examined: targets.length, outcomes };
}

export async function enqueueRestaurantVoiceTranscriptScrub(db, restaurantId) {
  await db.collection("transcriptPrivacyJobs").add({
    restaurantId: String(restaurantId),
    action: "SCRUB_RETAINED_VOICE",
    status: "REQUESTED",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
}

export async function processTranscriptPrivacyJobs(db, { limit = 10, restaurantLimit = TRANSCRIPT_PRIVACY_CLEANUP_LIMIT } = {}) {
  const jobs = await db.collection("transcriptPrivacyJobs")
    .where("status", "==", "REQUESTED")
    .limit(limit)
    .get();
  const outcomes = [];
  for (const job of jobs.docs) {
    const restaurantId = String(job.get("restaurantId") ?? "");
    const policy = await loadRestaurantTranscriptPrivacy(db, restaurantId);
    if (policy.storeTranscripts) {
      await job.ref.set({ status: "COMPLETED", updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      outcomes.push({ jobId: job.id, restaurantId, skipped: true });
      continue;
    }
    const retained = await db.collectionGroup("messages")
      .where("restaurantId", "==", restaurantId)
      .where("channel", "==", "VOICE")
      .where("transcriptStored", "==", true)
      .limit(restaurantLimit)
      .get();
    let scrubbed = 0;
    for (const snap of retained.docs) {
      const sessionId = String(snap.get("sessionId") ?? snap.ref.parent.parent?.id ?? "");
      if (!sessionId) continue;
      const result = await scrubVoiceTranscriptMessage(db, sessionId, snap.id);
      if (result.scrubbed || result.alreadyScrubbed) scrubbed += 1;
    }
    const done = retained.size < restaurantLimit;
    await job.ref.set({
      status: done ? "COMPLETED" : "REQUESTED",
      updatedAt: FieldValue.serverTimestamp(),
      lastBatchScrubbed: scrubbed,
    }, { merge: true });
    outcomes.push({ jobId: job.id, restaurantId, scrubbed, done });
  }
  return outcomes;
}
