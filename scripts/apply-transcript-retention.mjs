#!/usr/bin/env node
/**
 * Bounded voice-transcript retention/scrub pass.
 *
 * Does not print transcript text. Defaults to dry-run.
 *
 *   node scripts/apply-transcript-retention.mjs --dry-run --restaurant restaurant-a
 *   node scripts/apply-transcript-retention.mjs --apply --restaurant restaurant-a --limit 40
 */
import { applicationDefault, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, Timestamp, getFirestore } from "firebase-admin/firestore";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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

function arg(name, fallback = "") {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return process.argv[index + 1] && !process.argv[index + 1].startsWith("--")
    ? process.argv[index + 1]
    : "true";
}

loadEnv();

const dryRun = arg("apply") !== "true";
const restaurantId = String(arg("restaurant", "")).trim();
const limit = Math.min(200, Math.max(1, Number(arg("limit", "40")) || 40));

if (!restaurantId) {
  console.error("Usage: node scripts/apply-transcript-retention.mjs --restaurant <id> [--dry-run|--apply] [--limit 40]");
  process.exit(1);
}

if (!getApps().length) {
  initializeApp({
    credential: applicationDefault(),
    projectId: process.env.VITE_FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT,
  });
}

const db = getFirestore();

function hasText(message) {
  return Boolean(String(message.content ?? "").trim()
    || String(message.originalText ?? "").trim()
    || message.staffTranslation?.text
    || message.guestTranslation?.text);
}

const restaurantSnap = await db.collection("restaurants").doc(restaurantId).get();
if (!restaurantSnap.exists) {
  console.error("restaurant_not_found", { restaurantId });
  process.exit(1);
}
const storeTranscripts = restaurantSnap.get("storeTranscripts") !== false;
console.info("transcript_retention_start", { restaurantId, storeTranscripts, dryRun, limit });

const now = Timestamp.now();
const pending = await db.collectionGroup("messages")
  .where("restaurantId", "==", restaurantId)
  .where("channel", "==", "VOICE")
  .limit(limit)
  .get();

let examined = 0;
let eligible = 0;
let written = 0;
for (const snap of pending.docs) {
  examined += 1;
  const message = snap.data();
  const expired = message.transcriptStored === true && message.expiresAt && message.expiresAt.toMillis() <= now.toMillis();
  const mustScrub = !storeTranscripts || expired || message.privacyCleanupPending === true;
  if (!mustScrub || !hasText(message)) continue;
  eligible += 1;
  if (dryRun) {
    console.info("would_scrub", { sessionId: message.sessionId, messageId: snap.id, expired, pending: message.privacyCleanupPending === true });
    continue;
  }
  await snap.ref.set({
    content: "",
    originalText: "",
    staffTranslation: null,
    guestTranslation: null,
    translationError: null,
    translationStatus: "NOT_NEEDED",
    transcriptStored: false,
    privacyScrubbedAt: FieldValue.serverTimestamp(),
    privacyCleanupPending: false,
    privacyScrubEligibleAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  written += 1;
  console.info("scrubbed", { sessionId: message.sessionId, messageId: snap.id });
}

console.info("transcript_retention_done", { restaurantId, examined, eligible, written, dryRun });
if (examined === limit) {
  console.info("more_remaining", { hint: "Re-run the same command to continue the next batch." });
}
