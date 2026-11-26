import assert from "node:assert/strict";
import test from "node:test";
import {
  browserHandoffTicketMatches,
  buildDeviceLaunchUrl,
  generateBrowserHandoffTicket,
  hashBrowserHandoffTicket,
} from "./deviceBrowserHandoff.js";

test("browser handoff tickets hash and match", () => {
  const ticket = generateBrowserHandoffTicket();
  assert.ok(ticket.length >= 32);
  const hash = hashBrowserHandoffTicket(ticket);
  assert.equal(browserHandoffTicketMatches(ticket, hash), true);
  assert.equal(browserHandoffTicketMatches("other", hash), false);
});

test("launch URL carries deviceId, handoff, and shell heartbeat ownership", () => {
  const url = buildDeviceLaunchUrl("https://voiceiotwaiter.web.app/device/", {
    deviceId: "dev-1",
    ticket: "abcTicketValueWithEnoughLength",
  });
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("deviceId"), "dev-1");
  assert.equal(parsed.searchParams.get("handoff"), "abcTicketValueWithEnoughLength");
  assert.equal(parsed.searchParams.get("heartbeat"), "shell");
});
