import assert from "node:assert/strict";
import test from "node:test";
import { shouldEnforceAppCheck } from "./appCheck.js";

test("production enforces App Check when no emulator signal is present", () => {
  assert.equal(shouldEnforceAppCheck({}), true);
  assert.equal(shouldEnforceAppCheck({ K_SERVICE: "joinOrCreateTableSession" }), true);
});

test("ENFORCE_APP_CHECK cannot disable App Check outside the emulator", () => {
  assert.equal(shouldEnforceAppCheck({ ENFORCE_APP_CHECK: "false" }), true);
  assert.equal(shouldEnforceAppCheck({
    K_SERVICE: "joinOrCreateTableSession",
    ENFORCE_APP_CHECK: "false",
    FUNCTIONS_EMULATOR: "false",
  }), true);
});

test("the Functions emulator skips App Check only when it is not a hosted service", () => {
  assert.equal(shouldEnforceAppCheck({ FUNCTIONS_EMULATOR: "true" }), false);
  assert.equal(shouldEnforceAppCheck({
    FUNCTIONS_EMULATOR: "true",
    ENFORCE_APP_CHECK: "false",
  }), false);
});

test("a hosted runtime keeps App Check even if FUNCTIONS_EMULATOR is also set", () => {
  assert.equal(shouldEnforceAppCheck({
    FUNCTIONS_EMULATOR: "true",
    K_SERVICE: "joinOrCreateTableSession",
    ENFORCE_APP_CHECK: "false",
  }), true);
});

test("the Functions emulator skips App Check when firebase-tools also sets K_SERVICE", () => {
  assert.equal(shouldEnforceAppCheck({
    FUNCTIONS_EMULATOR: "true",
    K_SERVICE: "getSeatingBoard",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  }), false);
  assert.equal(shouldEnforceAppCheck({
    FUNCTIONS_EMULATOR: "true",
    K_SERVICE: "getSeatingBoard",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  }), false);
});
