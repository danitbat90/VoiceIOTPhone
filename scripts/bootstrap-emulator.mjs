#!/usr/bin/env node
/**
 * Waits for the Firestore emulator, then seeds demo data when the DB is empty.
 * Safe to run on every dev start — seed-firestore.mjs is merge/idempotent.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { assertLocalEmulatorAdmin, forceLocalEmulatorProject, LOCAL_EMULATOR_PROJECT_ID } from "./local-emulator-admin.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function loadEnv() {
  const path = resolve(root, ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (!match) continue;
    const key = match[1].trim();
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnv();
forceLocalEmulatorProject();
const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST?.trim() || "127.0.0.1:8080";
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim() || "127.0.0.1:9099";
const projectId = LOCAL_EMULATOR_PROJECT_ID;
assertLocalEmulatorAdmin({
  firestoreHost: firestoreEmulatorHost,
  authHost: authEmulatorHost,
});

function parseLoopbackEndpoint(value, label) {
  const match = value.match(/^(?:\[([^\]]+)\]|([^:\]]+)):(\d+)$/);
  const endpointHost = match?.[1] || match?.[2] || "";
  const port = Number(match?.[3]);
  if (!["127.0.0.1", "localhost", "::1"].includes(endpointHost.toLowerCase()) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${label} must be a loopback host and valid port, received ${value}`);
  }
  return { host: endpointHost, port };
}

const firestore = parseLoopbackEndpoint(firestoreEmulatorHost, "FIRESTORE_EMULATOR_HOST");
const auth = parseLoopbackEndpoint(authEmulatorHost, "FIREBASE_AUTH_EMULATOR_HOST");
process.env.FIRESTORE_EMULATOR_HOST = firestoreEmulatorHost;
process.env.FIREBASE_AUTH_EMULATOR_HOST = authEmulatorHost;
process.env.GCLOUD_PROJECT = projectId;

async function waitForEmulator(name, endpoint, maxAttempts = 120) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await fetch(`http://${endpoint.host}:${endpoint.port}/`);
      return;
    } catch {
      // emulator still starting
    }
    await new Promise((resolveDelay) => setTimeout(resolveDelay, 500));
  }
  throw new Error(`${name} emulator did not become ready at ${endpoint.host}:${endpoint.port} within ${maxAttempts * 0.5}s`);
}

async function bootstrapDocExists() {
  if (getApps().length === 0) {
    initializeApp({ projectId });
  }
  const snapshot = await getFirestore().doc("meta/bootstrap").get();
  return snapshot.exists;
}

async function bootstrapAuthExists() {
  const emails = [
    process.env.SEED_PLATFORM_ADMIN_EMAIL,
    process.env.SEED_OWNER_EMAIL,
    process.env.SEED_MANAGER_EMAIL,
  ].filter(Boolean);
  if (emails.length !== 3) return false;
  try {
    await Promise.all(emails.map((email) => getAuth().getUserByEmail(String(email).trim().toLowerCase())));
    return true;
  } catch (error) {
    if (error?.code === "auth/user-not-found") return false;
    throw error;
  }
}

function runScript(relativePath) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [relativePath], {
      cwd: root,
      env: {
        ...process.env,
        FIRESTORE_EMULATOR_HOST: firestoreEmulatorHost,
        FIREBASE_AUTH_EMULATOR_HOST: authEmulatorHost,
      },
      stdio: "inherit",
    });
    child.on("error", rejectRun);
    child.on("exit", (code) => {
      if (code === 0) resolveRun();
      else rejectRun(new Error(`${relativePath} exited with code ${code}`));
    });
  });
}

async function main() {
  console.log(`[bootstrap-emulator] Waiting for Firestore at ${firestoreEmulatorHost} and Auth at ${authEmulatorHost}...`);
  await Promise.all([
    waitForEmulator("Firestore", firestore),
    waitForEmulator("Auth", auth),
  ]);
  const [firestoreReady, authReady] = await Promise.all([
    bootstrapDocExists(),
    bootstrapAuthExists(),
  ]);
  if (firestoreReady && authReady) {
    console.log("[bootstrap-emulator] Demo data already present — skipping seed.");
  } else {
    console.log("[bootstrap-emulator] Missing or mismatched emulator bootstrap state — running seed:firestore...");
    await runScript("scripts/seed-firestore.mjs");
    console.log("[bootstrap-emulator] Seed complete.");
  }
  await runScript("scripts/ensure-steak-doneness.mjs");
}

main().catch((error) => {
  console.error(`[bootstrap-emulator] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
