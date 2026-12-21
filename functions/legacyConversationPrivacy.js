/** Pure retention planning for legacy conversation records. No financial/order records are touched. */
const DAY_MS = 24 * 60 * 60 * 1000;
// Leave enough time for a currently processing turn and its translations to complete.
const IN_FLIGHT_GRACE_MS = 5 * 60 * 1000;

export function legacyMillis(value) {
  if (value?.toMillis) return value.toMillis();
  if (value instanceof Date) return value.getTime();
  if (Number.isFinite(value)) return value;
  if (typeof value === "string") return Date.parse(value);
  return NaN;
}

function nonempty(value) {
  if (Array.isArray(value)) return value.length > 0;
  if (value !== null && typeof value === "object") return Object.keys(value).length > 0;
  return value !== null && value !== undefined && value !== "";
}

// A current lease, not a stale session pointer, protects an active turn.
export function legacyTurnInFlight(session, run, nowMs) {
  return session?.status === "ACTIVE" && run?.status === "PROCESSING"
    && legacyMillis(run.leaseExpiresAt) > nowMs;
}

export function legacyRetentionDue(row, policy, nowMs, { session = null, run = null, createdAt = row?.createdAt } = {}) {
  if (!row) return false;
  if (legacyTurnInFlight(session, run, nowMs)) return false;
  const created = legacyMillis(createdAt);
  // Unstamped historical copies are never interpreted as freshly created.
  if (!Number.isFinite(created) || created <= 0) return true;
  if (nowMs - created < IN_FLIGHT_GRACE_MS && session?.status === "ACTIVE") return false;
  return !policy.storeTranscripts || nowMs - created >= policy.transcriptRetentionDays * DAY_MS;
}

const MESSAGE_TEXT = ["content", "originalText", "transcript", "reply", "text", "audio", "audioData", "rawAudio", "audioBase64"];
const MESSAGE_OBJECTS = ["staffTranslation", "guestTranslation", "translationError", "grounding"];
const RUN_TEXT = ["content", "originalText", "transcript", "reply", "error", "errorMessage", "failureReason", "audio", "rawAudio"];
const RUN_OBJECTS = ["staffTranslation", "guestTranslation", "toolTrace", "grounding", "arguments", "toolResults", "input", "output"];

function scrubFields(row, texts, objects) {
  const patch = {};
  for (const field of texts) if (nonempty(row[field])) patch[field] = "";
  for (const field of objects) if (nonempty(row[field])) patch[field] = Array.isArray(row[field]) ? [] : null;
  return patch;
}

export function legacyMessagePrivacyPatch(row) {
  const patch = scrubFields(row, MESSAGE_TEXT, MESSAGE_OBJECTS);
  // Channel metadata and structural IDs remain. No transcript or media blobs in legacy copies.
  if (!Object.keys(patch).length && row.privacyCleanupPending !== true) return null;
  return { ...patch, transcriptStored: false, privacyCleanupPending: false, translationStatus: "NOT_NEEDED" };
}

export function legacyRunPrivacyPatch(row) {
  const patch = scrubFields(row, RUN_TEXT, RUN_OBJECTS);
  return Object.keys(patch).length ? patch : null;
}

export function legacySessionPrivacyPatch(session, { preview = true } = {}) {
  const patch = {};
  // Removing only exact phrases leaves model paraphrases of an allergy or guest
  // message behind. Drop the derived summary/focus in full when an input expires.
  if (nonempty(session.summary)) patch.summary = null;
  if (nonempty(session.conversationFocus)) patch.conversationFocus = null;
  if (preview && nonempty(session.lastMessagePreview)) patch.lastMessagePreview = "";
  return Object.keys(patch).length ? patch : null;
}

/** A bounded cursor scan handles legacy messages/runs with no TTL metadata. */
export async function sweepLegacyChatCopies(db, { documentId, resolvePolicy, failClosedPolicy, limit = 80, nowMs = Date.now() }) {
  const counts = { messages: 0, agentRuns: 0, internalNotes: 0, conversationSessions: 0 };
  for (const kind of Object.keys(counts)) {
    const cursorRef = db.collection("privacyMaintenance").doc(`legacyChat-${kind}`);
    const lastPath = (await cursorRef.get()).data()?.lastPath;
    const source = kind === "conversationSessions" ? db.collection(kind) : db.collectionGroup(kind);
    let scan = source.orderBy(documentId).limit(limit);
    if (typeof lastPath === "string" && lastPath) scan = scan.startAfter(kind === "conversationSessions" ? lastPath.split("/").at(-1) : lastPath);
    const page = await scan.get();
    for (const candidate of page.docs) {
      // This collection-group name is used only for the exact legacy conversation path.
      const path = candidate.ref.path.split("/");
      if (path[0] !== "conversationSessions" || path.length !== (kind === "conversationSessions" ? 2 : 4)
        || (kind !== "conversationSessions" && path[2] !== kind)) continue;
      await db.runTransaction(async (tx) => {
        const sessionRef = kind === "conversationSessions" ? candidate.ref : candidate.ref.parent.parent;
        const sessionSnap = await tx.get(sessionRef);
        const session = sessionSnap.data();
        const rowSnap = kind === "conversationSessions" ? sessionSnap : await tx.get(candidate.ref);
        if (!rowSnap.exists) return;
        const row = rowSnap.data();
        const r = session?.restaurantId;
        const restaurant = typeof r === "string" && r && !r.includes("/")
          ? (await tx.get(db.collection("restaurants").doc(r))).data() : null;
        // Authoritative parent, not client-supplied fields, determines retention.
        const matches = session && (kind === "conversationSessions" || (
          (!row.restaurantId || row.restaurantId === r)
          && (!row.branchId || row.branchId === session.branchId)
          && (!row.sessionId || row.sessionId === sessionRef.id)
        ));
        const policy = matches && restaurant && restaurant.active !== false ? resolvePolicy(restaurant) : failClosedPolicy();
        const runId = session?.activeAgentRunId;
        const run = typeof runId === "string" && runId && !runId.includes("/")
          ? (await tx.get(sessionRef.collection("agentRuns").doc(runId))).data() : null;
        const createdAt = kind === "conversationSessions" ? row.lastMessageAt ?? row.createdAt : row.createdAt ?? row.startedAt ?? row.completedAt;
        if (!legacyRetentionDue(row, policy, nowMs, { session, run, createdAt })) return;
        const patch = kind === "conversationSessions"
          ? legacySessionPrivacyPatch(row) : kind === "agentRuns" ? legacyRunPrivacyPatch(row) : legacyMessagePrivacyPatch(row);
        if (!patch) return;
        tx.update(rowSnap.ref, patch);
        if (kind !== "conversationSessions" && sessionSnap.exists) {
          const sessionPatch = legacySessionPrivacyPatch(session, { preview: rowSnap.id === session.lastMessageId || !policy.storeTranscripts });
          if (sessionPatch) tx.update(sessionRef, sessionPatch);
        }
      });
    }
    counts[kind] = page.size;
    // Cursor advances only after a successful page; failed transactions are retried next scheduled run.
    await cursorRef.set({ lastPath: page.size === limit ? page.docs.at(-1).ref.path : null });
  }
  return counts;
}
