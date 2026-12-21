import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../../apps/manager-console/public/manager-push-sw.js", import.meta.url), "utf8");
const subscriptionId = "a".repeat(64);
const leaseId = "d".repeat(64);
const data = { subscriptionId, leaseId, eventKey: "b".repeat(64), language: "en", kind: "approval", tab: "approvals", sessionId: "visit1", tableLabel: "12" };

function worker(marker) {
  const listeners = {};
  const notices = [];
  const opened = [];
  const focused = [];
  const self = {
    location: { origin: "https://gaia.test" },
    addEventListener(name, cb) { listeners[name] = cb; },
    registration: { showNotification: async (title, options) => notices.push({ title, options }) },
    clients: { matchAll: async () => [], openWindow: async (url) => opened.push(url), claim: async () => {} },
    skipWaiting: async () => {},
  };
  let current = marker;
  vm.runInNewContext(source, { self, URL, Date, caches: { open: async () => ({ match: async () => current && ({ json: async () => current }) }) } });
  async function fire(name, args) {
    let response;
    listeners[name]({ ...args, waitUntil(promise) { response = promise; } });
    await response;
  }
  return { notices, opened, focused, self, setMarker(value) { current = value; }, fire };
}

test("worker honors local enrollment, expiration and subscription id", async () => {
  for (const marker of [null, { subscriptionId, leaseId: "e".repeat(64), expiresAtMs: Date.now()+10000 }, { subscriptionId, leaseId, expiresAtMs: Date.now() - 1 }, { subscriptionId: "c".repeat(64), leaseId, expiresAtMs: Date.now()+10000 }]) {
    const w = worker(marker);
    await w.fire("push", { data: { json: () => ({ data }) } });
    assert.equal(w.notices.length, 0);
  }
});

test("worker displays bounded context, deep links same-origin, and suppresses clicks after sign-out", async () => {
  const w = worker({ subscriptionId, leaseId, expiresAtMs: Date.now()+10000 });
  await w.fire("push", { data: { json: () => ({ data: { ...data, guestName: "private", allergyText: "private" } }) } });
  assert.equal(w.notices.length, 1);
  const item = w.notices[0];
  assert.equal(item.title, "GAIA · Manager approval required");
  assert.equal(item.options.body, "Table 12");
  assert.equal(item.options.tag, "gaia-manager-" + data.eventKey);
  assert.equal(JSON.stringify(item).includes("private"), false);
  assert.equal(item.options.data.url, "https://gaia.test/manager/?alert=approvals&session=visit1");
  const notification = { close() {}, data: item.options.data };
  await w.fire("notificationclick", { notification });
  assert.equal(w.opened.length, 1);
  await w.fire("notificationclick", { notification: { close() {}, data: { subscriptionId, leaseId, url: "https://evil.test/manager/" } } });
  assert.equal(w.opened.length, 1);
  w.setMarker(null);
  await w.fire("notificationclick", { notification });
  assert.equal(w.opened.length, 1);
});

test("worker refuses malformed event and unsupported route", async () => {
  const w = worker({ subscriptionId, leaseId, expiresAtMs: Date.now()+10000 });
  for (const payload of [{ ...data, eventKey: "invalid" }, { ...data, kind: "unknown" }, { ...data, tab: "https://evil.test" }]) {
    await w.fire("push", { data: { json: () => ({ data: payload }) } });
  }
  assert.equal(w.notices.length, 0);
});
