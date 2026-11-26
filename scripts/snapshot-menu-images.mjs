#!/usr/bin/env node
/**
 * Copy dish image links out of the local Firestore emulator before a restart.
 * A stopped emulator is left alone so a later seed can restore the last snapshot.
 */
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { assertLocalEmulatorAdmin, forceLocalEmulatorProject, LOCAL_EMULATOR_PROJECT_ID } from "./local-emulator-admin.mjs";
import { imageOverridesFromMenuDocs, writeMenuImageOverrides } from "./menuImageOverrides.mjs";

if (!process.env.FIRESTORE_EMULATOR_HOST) process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
if (!process.env.FIREBASE_AUTH_EMULATOR_HOST) process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
forceLocalEmulatorProject();

function emulatorUnavailable(error) {
  const message = String(error?.message ?? error ?? "");
  return error?.code === 14
    || /ECONNREFUSED|ECONNRESET|ENOTFOUND|UNAVAILABLE|connect/i.test(message);
}

async function main() {
  assertLocalEmulatorAdmin({
    firestoreHost: process.env.FIRESTORE_EMULATOR_HOST,
    authHost: process.env.FIREBASE_AUTH_EMULATOR_HOST,
  });
  if (!getApps().length) initializeApp({ projectId: LOCAL_EMULATOR_PROJECT_ID });
  const db = getFirestore();
  let snap;
  try {
    snap = await db.collection("menuItems").select("imageUrl").get();
  } catch (error) {
    if (emulatorUnavailable(error)) {
      console.log("Firestore emulator is not running. Keeping the saved dish images.");
      return;
    }
    throw error;
  }
  if (snap.empty) {
    const bootstrap = await db.doc("meta/bootstrap").get();
    if (!bootstrap.exists) {
      console.log("No demo menu in the emulator. Keeping the saved dish images.");
      return;
    }
  }
  const overrides = imageOverridesFromMenuDocs(snap.docs.map((doc) => ({
    id: doc.id,
    imageUrl: doc.get("imageUrl"),
  })));
  writeMenuImageOverrides(overrides);
  console.log(`Saved ${Object.keys(overrides).length} dish image link(s) for the next restart.`);
}

main().catch((error) => {
  if (emulatorUnavailable(error)) {
    console.log("Firestore emulator is not running. Keeping the saved dish images.");
    return;
  }
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
