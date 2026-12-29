import assert from "node:assert/strict";
import test from "node:test";
import { payplusClient, payplusEnabled, payplusEnvironment, payplusRestaurantEnabled } from "./payplus.js";
const env = { PAYPLUS_RESTAURANT_ID: "r", PAYPLUS_PAGE_UID: "page", PAYPLUS_API_KEY: "fixture", PAYPLUS_SECRET_KEY: "fixture",
  GAIA_ENVIRONMENT: "test", PAYPLUS_MODE: "sandbox", PAYPLUS_WEBHOOK_URL: "https://example.org/payplusWebhook" };
const uid = "request-123456";
const url = "https://paymentsdev.payplus.co.il/" + uid;
const client = response => payplusClient(env, async () => Response.json(response));
test("sandbox never routes another tenant or production", () => {
  assert.equal(payplusEnabled("other", env), false);
  assert.equal(payplusEnabled("r", { ...env, GAIA_ENVIRONMENT: "production" }), false);
});
test("owner PayPlus flag defaults off and still requires server PayPlus", () => {
  assert.equal(payplusRestaurantEnabled("r", {}, env), false);
  assert.equal(payplusRestaurantEnabled("r", { payplusPaymentsEnabled: true }, env), true);
  assert.equal(payplusRestaurantEnabled("r", { payplusPaymentsEnabled: false }, env), false);
  assert.equal(payplusRestaurantEnabled("r", { payplusPaymentsEnabled: false }, { ...env, PAYPLUS_MODE: "" }), false);
  assert.equal(payplusRestaurantEnabled("other", {}, env), false);
  assert.equal(payplusRestaurantEnabled("r", null, env), false);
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
    assert.equal(body.create_token, false);
    assert.equal(body.expiry_datetime, "30");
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

test("live PayPlus requires explicit production activation and rejects emulator and demo projects", () => {
  const live = { ...env, PAYPLUS_MODE: "production", GAIA_ENVIRONMENT: "production", PAYPLUS_ALLOW_LIVE: "true" };
  assert.equal(payplusEnvironment(live), "production");
  assert.equal(payplusEnvironment({ ...live, FUNCTIONS_EMULATOR: "true" }), null);
  assert.equal(payplusEnvironment({ ...live, GCLOUD_PROJECT: "demo-gaia" }), null);
  assert.equal(payplusEnvironment({ ...live, PAYPLUS_ALLOW_LIVE: "false" }), null);
});

test("ambiguous creation can be looked up by server account reference, and return links are scoped", async () => {
  const accountId = "account-id";
  const tx = { uid: "transaction-12345", status_code: "000", payment_request_uid: uid, more_info: accountId, currency: "ILS", amount: 12.34, charge_method: 1 };
  const api = payplusClient({ ...env, PAYPLUS_RETURN_ORIGIN: "https://gaia.example" }, async (endpoint, init) => {
    const input = JSON.parse(init.body);
    if (endpoint.endsWith("generateLink")) {
      assert.equal(input.refURL_success, "https://gaia.example/g/test-table-token");
      assert.equal(input.refURL_cancel, input.refURL_success);
      return Response.json({ results: { status: "success", code: 0 }, data: { page_request_uid: uid, payment_page_link: url } });
    }
    assert.deepEqual(input, { more_info: accountId });
    return Response.json({ transaction: tx });
  });
  await api.generate(accountId, 1234, "/g/test-table-token");
  assert.equal((await api.verify(accountId, null, 1234)).requestUid, uid);
});
