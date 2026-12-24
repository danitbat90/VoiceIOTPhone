import { FieldValue } from "firebase-admin/firestore";
import { incidentRef, writeOpenPaymentFailure } from "../paymentFailureAlerts.js";
import { createHmac, timingSafeEqual } from "node:crypto";
import { completeGuestCheckout } from "../phoneFloor.js";
import { approvalFields, payplusEnabled, payplusEnvironment } from "./payplus.js";

function authentic(req, secret) {
  const hash = req.headers?.hash;
  if (!secret || req.headers?.["user-agent"] !== "PayPlus" || typeof hash !== "string"
    || !/^[a-zA-Z0-9+/]{43}=$/.test(hash)) return false;
  const expected = Buffer.from(hash, "base64");
  const matches = message => timingSafeEqual(createHmac("sha256", secret).update(message).digest(), expected);
  return (Buffer.isBuffer(req.rawBody) && matches(req.rawBody)) || matches(JSON.stringify(req.body));
}

export async function receivePayplus(db, req) {
  if (!["GET", "POST"].includes(req.method)) return 405;
  if (!payplusEnabled(process.env.PAYPLUS_RESTAURANT_ID)) return 503;
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body) || req.rawBody?.length > 65536) return 400;
  if (!authentic(req, process.env.PAYPLUS_SECRET_KEY)) return 401;
  const { transaction_type: type, transaction: tx } = req.body;
  if (!tx) return 400;
  // Refunds, authorizations and failed charges must never settle a bill.
  if (type !== "Charge") return 204;
  const accountId = tx.more_info;
  const validId = value => typeof value === "string" && /^[A-Za-z0-9_-]{10,100}$/.test(value);
  if (!validId(accountId) || !validId(tx.uid) || !validId(tx.payment_request_uid)
    || tx.currency !== "ILS" || !["number", "string"].includes(typeof tx.amount)
    || !/^[0-9]+(?:[.][0-9]{1,2})?$/.test(String(tx.amount))) return 400;
  const amount = Math.round(Number(tx.amount) * 100);
  if (!Number.isSafeInteger(amount) || amount <= 0) return 400;
  const [accountSnap, pageSnap] = await db.getAll(db.collection("itemPaymentAccounts").doc(accountId),
    db.collection("payplusPages").doc(accountId));
  const account = accountSnap.data();
  const page = pageSnap.data();
  if (!account || !payplusEnabled(account.restaurantId) || account.providerId !== "payplus"
    || account.billAmountMinor !== amount || !["RESERVED", "PAID"].includes(account.status)) return 409;
  if ((account.payplusMode ?? "sandbox") !== payplusEnvironment()) return 409;
  if (!page) return 503;
  if (tx.status_code !== "000") {
    if (typeof tx.status_code !== "string" || !/^[0-9]{3}$/.test(tx.status_code)) return 204;
    if (page.state !== "OPEN" || page.uid !== tx.payment_request_uid || account.status !== "RESERVED") return 204;
    const pageRef = db.collection("payplusPages").doc(accountId);
    const accountRef = db.collection("itemPaymentAccounts").doc(accountId);
    const sessionRef = db.collection("tableSessions").doc(account.tableSessionId);
    const failureRef = incidentRef(db, account.tableSessionId, account.participantAuthUid);
    await db.runTransaction(async transaction => {
      const [state, reservation, session, failure, participant] = await Promise.all([
        transaction.get(pageRef), transaction.get(accountRef), transaction.get(sessionRef),
        transaction.get(failureRef), transaction.get(sessionRef.collection("participants").doc(account.participantAuthUid))
      ]);
      if (state.data()?.state !== "OPEN" || reservation.data()?.status !== "RESERVED" || session.data()?.status !== "OPEN"
        || state.data()?.lastFailureReference === tx.uid) return;
      writeOpenPaymentFailure(transaction, db, failure.data(), {
        restaurantId: account.restaurantId, branchId: account.branchId,
        tableSessionId: account.tableSessionId, tableLabel: session.data().tableLabel,
        participantAuthUid: account.participantAuthUid, guestName: participant.data()?.displayName,
        accountId, billAmountMinor: amount, outstandingMinor: session.data().outstandingMinor,
        reason: "PAYPLUS_DECLINED",
      });
      transaction.update(pageRef, { lastFailureReference: tx.uid, lastFailureAt: FieldValue.serverTimestamp() });
    });
    return 204;
  }
  if (page.state === "CREATING") {
    const txDataRequestUid = tx.payment_request_uid;
    const bound = await db.runTransaction(async tx => {
      const ref = db.collection("payplusPages").doc(accountId);
      const current = (await tx.get(ref)).data();
      if (current?.state === "CREATING") {
        tx.update(ref, { state: "OPEN", uid: txDataRequestUid });
        return true;
      }
      return current?.uid === txDataRequestUid;
    });
    if (!bound) return 409;
    page.state = "OPEN";
    page.uid = tx.payment_request_uid;
  }
  if (page.uid !== tx.payment_request_uid || !["OPEN", "PAID"].includes(page.state)) return 409;
  await completeGuestCheckout(db, { uid: account.participantAuthUid }, {
    sessionId: account.tableSessionId, accountId, billAmountMinor: amount, idempotencyKey: "payplus_" + accountId,
  }, { providerId: "payplus", providerReference: tx.uid, requestUid: page.uid, mode: payplusEnvironment(), ...approvalFields(tx) });
  return 200;
}
