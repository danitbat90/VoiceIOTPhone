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

export function payplusEnabled(restaurantId, env = process.env) {
  return Boolean(restaurantId && env.PAYPLUS_RESTAURANT_ID === restaurantId && env.PAYPLUS_PAGE_UID
    && env.PAYPLUS_MODE === "sandbox" && (env.FUNCTIONS_EMULATOR === "true" || env.GAIA_ENVIRONMENT === "test"));
}

export function payplusClient(env = process.env, transport = fetch) {
  if (!payplusEnabled(env.PAYPLUS_RESTAURANT_ID, env) || !env.PAYPLUS_API_KEY || !env.PAYPLUS_SECRET_KEY)
    throw new TableSessionError("failed-precondition", "PayPlus sandbox is not configured.");
  async function post(endpoint, payload) {
    const result = await transport("https://restapidev.payplus.co.il/api/v1.0/PaymentPages/" + endpoint, {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(12000),
      headers: { "Content-Type": "application/json", "api-key": env.PAYPLUS_API_KEY, "secret-key": env.PAYPLUS_SECRET_KEY },
      body: JSON.stringify(payload),
    });
    if (!result.ok) throw new TableSessionError("unavailable", "Payment provider unavailable.");
    return result.json();
  }
  return {
    async generate(accountId, amount) {
      if (!Number.isSafeInteger(amount) || amount < 1) throw new TableSessionError("invalid-argument", "Invalid amount.");
      const result = await post("generateLink", {
        ...callbackUrl(env),
        payment_page_uid: env.PAYPLUS_PAGE_UID, amount: amount / 100, currency_code: "ILS", charge_method: 1,
        more_info: accountId, sendEmailApproval: false, sendEmailFailure: false, allowed_charge_methods: ["credit-card"],
      });
      const uid = result.data?.page_request_uid;
      const url = result.data?.payment_page_link;
      if (result.results?.status !== "success" || result.results?.code !== 0 || !/^[a-zA-Z0-9-]{10,80}$/.test(uid ?? "")
        || url !== "https://paymentsdev.payplus.co.il/" + uid)
        throw new TableSessionError("unavailable", "Invalid checkout response.");
      return { uid, url };
    },
    async verify(accountId, uid, amount) {
      const response = await post("ipn-full", { payment_request_uid: uid });
      const tx = response.data?.transaction ?? response.transaction;
      if (!tx || tx.status_code !== "000" || tx.payment_request_uid !== uid || tx.more_info !== accountId
        || tx.currency !== "ILS" || !/^[0-9]+(?:[.][0-9]{1,2})?$/.test(String(tx.amount))
        || Math.round(Number(tx.amount) * 100) !== amount || String(tx.charge_method) !== "1"
        || !/^[a-zA-Z0-9-]{10,80}$/.test(tx.uid ?? "")) return null;
      return { providerId: "payplus", providerReference: tx.uid, ...approvalFields(tx) };
    },
  };
}
