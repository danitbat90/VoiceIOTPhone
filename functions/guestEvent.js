import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { TableSessionError } from "./tableSession.js";

function digest(values) {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

/** A retry is scoped to a visit, participant and channel, never to the phrase alone. */
export function guestEvent(db, scope, channel, key, payload) {
  if (key == null) return null;
  if (typeof key !== "string" || !key.trim() || key.length > 256) {
    throw new TableSessionError("invalid-argument", "Invalid guest event identifier.");
  }
  const id = digest([scope.authUid, channel, key]);
  const ref = db.collection("tableSessions").doc(scope.sessionId).collection("guestEvents").doc(id);
  const fingerprint = digest(payload);
  return {
    ref,
    async read(tx) {
      const snap = tx ? await tx.get(ref) : await ref.get();
      if (!snap.exists) return null;
      const row = snap.data();
      if (row.fingerprint !== fingerprint || row.authUid !== scope.authUid || row.restaurantId !== scope.restaurant.id
        || row.branchId !== scope.branch.id || row.tableSessionId !== scope.sessionId) {
        throw new TableSessionError("failed-precondition", "This event was already used for another request.");
      }
      return row;
    },
    save(tx, fields) {
      tx.set(ref, {
        restaurantId: scope.restaurant.id, branchId: scope.branch.id, tableSessionId: scope.sessionId,
        authUid: scope.authUid, channel, fingerprint, createdAt: FieldValue.serverTimestamp(), ...fields,
      });
    },
  };
}

export class RepeatedGuestEvent extends Error {
  constructor(receipt) {
    super("This guest event has already been applied.");
    this.receipt = receipt;
  }
}

/**
 * The cart and order writers each open one mutation transaction followed by
 * projection reads. Bind the receipt to that commit, not to the later reply.
 * No transcript, draft contents or guest allergy text is copied into receipts.
 */
export function guestMutationDb(db, event, action, expectedCart) {
  if (!event && !expectedCart) return db;
  let committed = false;
  return {
    collection: db.collection.bind(db),
    async runTransaction(write) {
      if (committed) return db.runTransaction(write);
      const result = await db.runTransaction(async (tx) => {
        const prior = await event?.read(tx);
        if (prior) throw new RepeatedGuestEvent(prior);
        if (expectedCart) {
          const current = await tx.get(expectedCart.ref);
          if (current.exists !== expectedCart.exists || (current.exists && !current.updateTime.isEqual(expectedCart.updateTime))) {
            throw new TableSessionError("failed-precondition", "The cart changed. Review it before continuing.");
          }
        }
        const value = await write(tx);
        event?.save(tx, {
          action,
          ...(value?.orderId ? { orderId: value.orderId, grossTotalMinor: value.grossTotalMinor } : {}),
        });
        return value;
      });
      committed = true;
      return result;
    },
  };
}
