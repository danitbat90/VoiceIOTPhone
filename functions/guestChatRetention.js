import { selectRetainedGuestChatRows } from "./guestChatRows.js";
import { sweepLegacyChatCopies } from "./legacyConversationPrivacy.js";
import { FieldPath, Timestamp } from "firebase-admin/firestore";
import { MS_PER_RETENTION_DAY, resolveRestaurantTranscriptPrivacy, failClosedTranscriptPrivacy } from "./agent/transcriptPrivacy.js";

export function retainedGuestChatRows(snap, restaurant, nowMs = Date.now()) {
  return selectRetainedGuestChatRows(snap, resolveRestaurantTranscriptPrivacy(restaurant), nowMs);
}

/** An ordered sweep also covers legacy rows with no expiry and policy changes on idle visits. */
export async function cleanGuestChatThreads(db, { limit = 160, nowMs = Date.now() } = {}) {
  const cursorRef = db.collection("privacyMaintenance").doc("guestChatSweep");
  const cursor = (await cursorRef.get()).data()?.lastPath;
  let scan = db.collectionGroup("guestMenuThreads").orderBy(FieldPath.documentId()).limit(limit);
  if (cursor) scan = scan.startAfter(cursor);
  const page = await scan.get();
  for (const candidate of page.docs) {
    await db.runTransaction(async (tx) => {
      const thread = await tx.get(candidate.ref);
      if (!thread.exists) return;
      const session = thread.ref.parent.parent;
      if (!session || session.parent.id !== "tableSessions" || session.path.split("/").length !== 2) return;
      const visit = (await tx.get(session)).data();
      const restaurantId = visit?.restaurantId;
      const restaurant = typeof restaurantId === "string" && restaurantId && !restaurantId.includes("/")
        ? (await tx.get(db.collection("restaurants").doc(restaurantId))).data() : null;
      if (!restaurant || restaurant.active === false || thread.data().restaurantId !== restaurantId
        || thread.data().branchId !== visit.branchId || thread.data().tableSessionId !== session.id
        || thread.data().authUid !== thread.id) {
        tx.delete(thread.ref);
        return;
      }
      const messages = retainedGuestChatRows(thread, restaurant, nowMs);
      if (!messages.length) {
        tx.delete(thread.ref);
        return;
      }
      const policy = resolveRestaurantTranscriptPrivacy(restaurant);
      const expiry = Math.max(...messages.map((row) => row.createdAtMs)) + policy.transcriptRetentionDays * MS_PER_RETENTION_DAY;
      const previous = thread.data();
      if (previous.expiresAt?.toMillis?.() !== expiry || previous.messages.length !== messages.length
        || JSON.stringify(previous.messages) !== JSON.stringify(messages)) {
        tx.update(thread.ref, { messages, expiresAt: Timestamp.fromMillis(expiry) });
      }
    });
  }
  await cursorRef.set({ lastPath: page.size === limit ? page.docs.at(-1).ref.path : null });
  const legacyExamined = await sweepLegacyChatCopies(db, {
    documentId: FieldPath.documentId(),
    resolvePolicy: resolveRestaurantTranscriptPrivacy,
    failClosedPolicy: failClosedTranscriptPrivacy,
    nowMs,
    limit: Math.min(80, limit),
  });
  return { examined: page.size, legacyExamined };
}
