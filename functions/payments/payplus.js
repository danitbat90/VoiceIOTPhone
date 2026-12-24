import { TableSessionError } from "../tableSession.js";

export function approvalFields(tx) {
  const value = tx?.approval_number ?? tx?.approval_num;
  const code = typeof value === "string" ? value.trim() : Number.isSafeInteger(value) ? String(value) : "";
  return /^[A-Za-z0-9-]{1,32}$/.test(code) ? { approvalNumber: code } : {};
}

function callbackUrl(env) {
  const url = env.PAYPLUS_WEBHOOK_URL || (env.GCLOUD_PROJECT && env.FUNCTIONS_EMULATOR !== "true"
    ? "https://europe-west1-" + env.GCLOUD_PROJECT + ".cloudfunctions.net/payplusWebhook" : "");
  if (!url) return {};
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash)
    throw new TableSessionError("failed-precondition", "Invalid PayPlus webhook URL.");
  return { refURL_callback: parsed.href };
}

function returnUrls(env, route) {
  if (!env.PAYPLUS_RETURN_ORIGIN || typeof route !== "string" || !/^\/g\/[A-Za-z0-9_-]{10,200}\/?$/.test(route)) return {};
  const configured = new URL(env.PAYPLUS_RETURN_ORIGIN);
  if (configured.protocol !== "https:" || configured.username || configured.password || configured.pathname !== "/" || configured.search || configured.hash)
    throw new TableSessionError("failed-precondition", "Invalid PayPlus guest return origin.");
  const url = new URL(route, configured.origin).href;
  return { refURL_success: url, refURL_failure: url, refURL_cancel: url };
}

export function payplusEnvironment(env = process.env) {
  const emulator = env.FUNCTIONS_EMULATOR === "true" || Boolean(env.FIRESTORE_EMULATOR_HOST);
  if (env.PAYPLUS_MODE === "sandbox" && (emulator || env.GAIA_ENVIRONMENT === "test")) return "sandbox";
  if (env.PAYPLUS_MODE === "production" && env.PAYPLUS_ALLOW_LIVE === "true"
    && env.GAIA_ENVIRONMENT === "production" && !emulator && !String(env.GCLOUD_PROJECT ?? "").startsWith("demo-")) return "production";
  return null;
}

export function payplusLinkOrigin(mode) {
  return mode === "production" ? "https://payments.payplus.co.il" : "https://paymentsdev.payplus.co.il";
}

export function payplusEnabled(restaurantId, env = process.env) {
  return Boolean(restaurantId && env.PAYPLUS_RESTAURANT_ID === restaurantId && env.PAYPLUS_PAGE_UID
    && payplusEnvironment(env));
}

/** New guest checkout requires both server PayPlus config and the owner flag. Missing field stays enabled. */
export function payplusRestaurantEnabled(restaurantId, restaurant, env = process.env) {
  return Boolean(restaurant) && payplusEnabled(restaurantId, env) && restaurant.payplusPaymentsEnabled !== false;
}

export function payplusClient(env = process.env, transport = fetch) {
  if (!payplusEnabled(env.PAYPLUS_RESTAURANT_ID, env) || !env.PAYPLUS_API_KEY || !env.PAYPLUS_SECRET_KEY)
    throw new TableSessionError("failed-precondition", "PayPlus is not configured.");
  const mode = payplusEnvironment(env);
  const apiOrigin = mode === "production" ? "https://restapi.payplus.co.il" : "https://restapidev.payplus.co.il";
  async function post(endpoint, payload) {
    const result = await transport(apiOrigin + "/api/v1.0/PaymentPages/" + endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", "api-key": env.PAYPLUS_API_KEY, "secret-key": env.PAYPLUS_SECRET_KEY },
      body: JSON.stringify(payload),
    });
    if (!result.ok) throw new TableSessionError("unavailable", "Payment provider unavailable.");
    return result.json();
  }
  return {
    async generate(accountId, amount, returnPath) {
      if (!Number.isSafeInteger(amount) || amount < 1) throw new TableSessionError("invalid-argument", "Invalid amount.");
      const result = await post("generateLink", {
        ...callbackUrl(env),
        ...returnUrls(env, returnPath),
        create_token: false, expiry_datetime: "30", send_failure_callback: true,
        payment_page_uid: env.PAYPLUS_PAGE_UID, amount: amount / 100, currency_code: "ILS", charge_method: 1,
        more_info: accountId, sendEmailApproval: false, sendEmailFailure: false, allowed_charge_methods: ["credit-card"],
      });
      const uid = result.data?.page_request_uid;
      const url = result.data?.payment_page_link;
      if (result.results?.status !== "success" || result.results?.code !== 0 || !/^[a-zA-Z0-9-]{10,80}$/.test(uid ?? "")
        || url !== payplusLinkOrigin(mode) + "/" + uid)
        throw new TableSessionError("unavailable", "Invalid checkout response.");
      return { uid, url };
    },
    async disable(uid) {
      if (!/^[a-zA-Z0-9-]{10,80}$/.test(uid ?? "")) throw new TableSessionError("invalid-argument", "Invalid payment link.");
      const result = await post("Disable/" + uid, {});
      if (result.results && (result.results.status !== "success" || Number(result.results.code) !== 0))
        throw new TableSessionError("unavailable", "Payment link disable request was not accepted.");
    },
    async verify(accountId, uid, amount) {
      const response = await post("ipn-full", uid ? { payment_request_uid: uid } : { more_info: accountId });
      const tx = response.data?.transaction ?? response.transaction;
      if (!tx || tx.status_code !== "000" || (uid && tx.payment_request_uid !== uid) || tx.more_info !== accountId
        || !/^[a-zA-Z0-9-]{10,80}$/.test(tx.payment_request_uid ?? "")
        || tx.currency !== "ILS" || !/^[0-9]+(?:[.][0-9]{1,2})?$/.test(String(tx.amount))
        || Math.round(Number(tx.amount) * 100) !== amount || String(tx.charge_method) !== "1"
        || !/^[a-zA-Z0-9-]{10,80}$/.test(tx.uid ?? "")) return null;
      return { providerId: "payplus", providerReference: tx.uid, requestUid: tx.payment_request_uid, mode, ...approvalFields(tx) };
    },
  };
}
