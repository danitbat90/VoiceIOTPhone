#!/usr/bin/env node
/**
 * Manual wrapper around the same branch-scoped Knowledge Base sync used by Cloud Functions.
 * This script never deletes or modifies Firestore knowledge entries.
 *
 * Required env: RESTAURANT_ID, OPENAI_API_KEY
 */
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { syncRestaurantKnowledgeVectorStore } from "../functions/agent/knowledgeSync.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
function loadEnv() {
  const path = resolve(root, ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (!match) continue;
    const key = match[1].trim();
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnv();

const restaurantId = String(process.env.RESTAURANT_ID ?? "").trim();
const apiKey = String(process.env.OPENAI_API_KEY ?? "").trim();
const projectId = process.env.VITE_FIREBASE_PROJECT_ID || "voiceiotwaiter";
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST?.trim() || "";
if (!restaurantId) throw new Error("Set RESTAURANT_ID before running knowledge sync.");
if (apiKey.length < 20) throw new Error("Set OPENAI_API_KEY locally. Never commit it to the repository.");
if (
  process.env.ALLOW_OPENAI_VECTOR_WRITES !== "true"
  || process.env.CONFIRM_RESTAURANT_ID !== restaurantId
) {
  throw new Error(
    `Refusing OpenAI vector-store writes. Set ALLOW_OPENAI_VECTOR_WRITES=true and CONFIRM_RESTAURANT_ID=${restaurantId}.`
  );
}
if (emulatorHost && !/^(127\.0\.0\.1|localhost):\d+$/.test(emulatorHost)) {
  throw new Error(`Refusing non-loopback Firestore emulator host: ${emulatorHost}`);
}
if (!emulatorHost && (
  process.env.ALLOW_LIVE_FIREBASE_WRITES !== "true"
  || process.env.CONFIRM_FIREBASE_PROJECT_ID !== projectId
)) {
  throw new Error(
    `Refusing live Firestore writes to ${projectId}. Set ALLOW_LIVE_FIREBASE_WRITES=true and CONFIRM_FIREBASE_PROJECT_ID=${projectId}.`
  );
}
if (!getApps().length) {
  initializeApp(emulatorHost ? { projectId } : { credential: applicationDefault(), projectId });
}

const result = await syncRestaurantKnowledgeVectorStore(getFirestore(), restaurantId, apiKey);
console.log(JSON.stringify(result, null, 2));
