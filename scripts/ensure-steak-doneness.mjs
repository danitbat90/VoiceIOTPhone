#!/usr/bin/env node
/**
 * Ensure every steak menu item has a required doneness modifier group.
 * Version-gated and idempotent. Runs only against the local demo-voice-iot-waiter emulators.
 */
import { getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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

const projectId = LOCAL_EMULATOR_PROJECT_ID;
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST?.trim() || "";
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST?.trim() || "";
try {
  assertLocalEmulatorAdmin({
    firestoreHost: emulatorHost,
    authHost: authEmulatorHost,
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

if (getApps().length === 0) initializeApp({ projectId });
const db = getFirestore();
const now = FieldValue.serverTimestamp();
const MIGRATION_VERSION = 1;
const migrationRef = db.doc("meta/ensure-steak-doneness");

const DONENESS_OPTIONS = [
  { id: "medium-rare", name: "מדיום-רייר", priceDelta: 0, available: true, externalMappings: { tabitOptionId: null } },
  { id: "medium", name: "מדיום", priceDelta: 0, available: true, externalMappings: { tabitOptionId: null } },
  { id: "medium-well", name: "מדיום-וול", priceDelta: 0, available: true, externalMappings: { tabitOptionId: null } },
  { id: "well-done", name: "וול דאן", priceDelta: 0, available: true, externalMappings: { tabitOptionId: null } },
];

function looksLikeSteak(item) {
  const haystack = [item.name, ...(Array.isArray(item.aliases) ? item.aliases : [])].join(" ").toLowerCase();
  return haystack.includes("סטייק") || haystack.includes("steak");
}

function looksLikeDonenessGroup(group) {
  const name = String(group.name ?? "").toLowerCase();
  return name.includes("עשייה") || name.includes("doneness") || name.includes("degree") || name.includes("מידת");
}

async function main() {
  const migration = await migrationRef.get();
  if (Number(migration.data()?.version ?? 0) >= MIGRATION_VERSION) {
    console.log(`[ensure-steak-doneness] Migration v${MIGRATION_VERSION} already applied — skipping.`);
    return;
  }

  const itemsSnap = await db.collection("menuItems").get();
  const steaks = itemsSnap.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((item) => item.available !== false && looksLikeSteak(item));
  if (!steaks.length) {
    console.log("[ensure-steak-doneness] No steak items found.");
    await migrationRef.set({ version: MIGRATION_VERSION, appliedAt: now }, { merge: true });
    return;
  }

  const groupsSnap = await db.collection("modifierGroups").get();
  const groupsByItem = new Map();
  for (const doc of groupsSnap.docs) {
    const data = doc.data();
    const menuItemId = String(data.menuItemId ?? "");
    if (!groupsByItem.has(menuItemId)) groupsByItem.set(menuItemId, []);
    groupsByItem.get(menuItemId).push({ id: doc.id, ...data });
  }

  const batch = db.batch();
  let writes = 0;
  for (const steak of steaks) {
    const existing = (groupsByItem.get(steak.id) ?? []).find(looksLikeDonenessGroup);
    const payload = {
      restaurantId: steak.restaurantId,
      menuItemId: steak.id,
      name: "מידת עשייה",
      required: true,
      minSelections: 1,
      maxSelections: 1,
      options: DONENESS_OPTIONS,
      updatedAt: now,
    };
    if (existing) {
      batch.set(db.doc(`modifierGroups/${existing.id}`), payload, { merge: true });
    } else {
      batch.set(db.doc(`modifierGroups/steak-doneness-${steak.id}`), { ...payload, createdAt: now });
    }
    writes += 1;
    console.log(`[ensure-steak-doneness] ${existing ? "updated" : "created"} doneness for ${steak.name} (${steak.id})`);
  }
  batch.set(migrationRef, { version: MIGRATION_VERSION, appliedAt: now }, { merge: true });
  if (writes) await batch.commit();
  console.log(`[ensure-steak-doneness] Applied migration v${MIGRATION_VERSION}; wrote ${writes} modifier group(s).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
