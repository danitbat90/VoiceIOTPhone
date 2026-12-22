import { createHmac, timingSafeEqual } from "node:crypto";
import { completeGuestCheckout } from "../phoneFloor.js";
import { approvalFields, payplusEnabled } from "./payplus.js";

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
  if (type !== "Charge" || tx.status_code !== "000") return 204;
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
  if (!page || page.state === "CREATING") return 503;
  if (page.uid !== tx.payment_request_uid || !["OPEN", "PAID"].includes(page.state)) return 409;
  await completeGuestCheckout(db, { uid: account.participantAuthUid }, {
    sessionId: account.tableSessionId, accountId, billAmountMinor: amount, idempotencyKey: "payplus_" + accountId,
  }, { providerId: "payplus", providerReference: tx.uid, requestUid: page.uid, ...approvalFields(tx) });
  return 200;
}
