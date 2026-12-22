import assert from "node:assert/strict";
import test from "node:test";
import { payplusClient, payplusEnabled } from "./payplus.js";
const env = { PAYPLUS_RESTAURANT_ID: "r", PAYPLUS_PAGE_UID: "page", PAYPLUS_API_KEY: "fixture", PAYPLUS_SECRET_KEY: "fixture",
  GAIA_ENVIRONMENT: "test", PAYPLUS_MODE: "sandbox", PAYPLUS_WEBHOOK_URL: "https://example.org/payplusWebhook" };
const uid = "request-123456";
const url = "https://paymentsdev.payplus.co.il/" + uid;
const client = response => payplusClient(env, async () => Response.json(response));
test("sandbox never routes another tenant or production", () => {
  assert.equal(payplusEnabled("other", env), false);
  assert.equal(payplusEnabled("r", { ...env, GAIA_ENVIRONMENT: "production" }), false);
});
test("PayPlus link uses server agorot, ILS and only the hosted sandbox", async () => {
  const response = { results: { status: "success", code: 0 }, data: { page_request_uid: uid, payment_page_link: url } };
  const api = payplusClient(env, async (endpoint, init) => {
    assert.match(endpoint, /PaymentPages\/generateLink$/);
    const body = JSON.parse(init.body);
    assert.equal(body.refURL_callback, env.PAYPLUS_WEBHOOK_URL);
    assert.equal(body.amount, 12.34);
    assert.equal(body.currency_code, "ILS");
    assert.equal(body.more_info, "account");
    return Response.json(response);
  });
  assert.deepEqual(await api.generate("account", 1234), { uid, url });
  response.data.payment_page_link = "https://example.org/" + uid;
  await assert.rejects(client(response).generate("account", 1234));
});
test("settlement requires matching server evidence", async () => {
  const tx = { status_code: "000", payment_request_uid: uid, more_info: "account", amount: 12.34, currency: "ILS", charge_method: 1, uid: "transaction-12345" };
  const verify = patch => client({ data: { transaction: { ...tx, ...patch } } }).verify("account", uid, 1234);
  assert.equal((await verify({})).providerReference, tx.uid);
  assert.equal((await verify({ approval_number: "002341" })).approvalNumber, "002341");
  assert.equal((await verify({})).approvalNumber, undefined);
  for (const patch of [{ amount: 11 }, { currency: "USD" }, { payment_request_uid: "other" }, { more_info: "other" },
    { status_code: "001" }, { charge_method: 4 }, { uid: null }]) assert.equal(await verify(patch), null);
});
