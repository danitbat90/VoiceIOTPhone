#!/usr/bin/env node
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { initializeApp as initializeAdminApp } from "firebase-admin/app";
import { FieldValue, getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import { deleteApp, initializeApp } from "firebase/app";
import {
  connectAuthEmulator,
  getAuth,
  signInAnonymously,
  signInWithEmailAndPassword,
} from "firebase/auth";
import {
  addDoc,
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  increment,
  runTransaction,
  serverTimestamp,
  writeBatch,
  getFirestore,
} from "firebase/firestore";
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from "firebase/functions";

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

function assertLoopback(name, value, expected) {
  if (value !== expected) throw new Error(`${name} must be ${expected}; received ${value || "<unset>"}`);
}

function conversationSummary() {
  return {
    guestCount: null,
    preferences: [],
    allergies: [],
    dietaryRequirements: [],
    budgetPerGuest: null,
    specialRequests: [],
    summaryText: "",
    requiresHumanReview: false,
  };
}

async function createSession(db, device) {
  const ref = await addDoc(collection(db, "conversationSessions"), {
    restaurantId: device.restaurantId,
    branchId: device.branchId,
    tableId: device.tableId,
    deviceId: device.id,
    deviceAuthUid: device.authUid,
    channel: "TEXT",
    language: "he",
    status: "ACTIVE",
    languageMode: "AUTO",
    currentGuestLanguage: "he",
    lastDetectedLanguage: null,
    staffLanguage: "he",
    transcript: "",
    summary: conversationSummary(),
    conversationFocus: null,
    orderDraftId: null,
    agentStatus: "IDLE",
    controlMode: "AI_ACTIVE",
    controlRevision: 0,
    humanOwnerId: null,
    takenOverAt: null,
    resumedAt: null,
    lastControlActorId: null,
    activeAgentRunId: null,
    lastMessageAt: null,
    lastMessagePreview: "",
    lastMessageRole: null,
    lastMessageId: null,
    lastGuestMessageId: null,
    messageCount: 0,
    closedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

async function sendTurn(db, functions, sessionId, deviceId, content) {
  const messageId = crypto.randomUUID();
  const sessionRef = doc(db, "conversationSessions", sessionId);
  const messageRef = doc(db, "conversationSessions", sessionId, "messages", messageId);
  await runTransaction(db, async (tx) => {
    const session = await tx.get(sessionRef);
    if (!session.exists()) throw new Error("Conversation session disappeared.");
    tx.set(messageRef, {
      sessionId,
      role: "GUEST",
      source: "DEVICE",
      visibility: "PUBLIC",
      channel: "TEXT",
      content,
      originalText: content,
      originalLanguage: "he",
      detectedLanguage: null,
      responseLanguage: null,
      staffTranslation: null,
      guestTranslation: null,
      translationStatus: "PENDING",
      translationError: null,
      voice: null,
      clientMessageId: messageId,
      actorId: deviceId,
      createdAt: serverTimestamp(),
    });
    tx.update(sessionRef, {
      agentStatus: "WAITING",
      lastMessageAt: serverTimestamp(),
      lastMessagePreview: content.slice(0, 180),
      lastMessageRole: "GUEST",
      lastMessageId: messageId,
      lastGuestMessageId: messageId,
      messageCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  });

  const result = await httpsCallable(functions, "processGuestAgentTurn")({ sessionId, messageId });
  const runId = result.data?.runId;
  if (!runId) throw new Error(`Agent skipped turn ${messageId}: ${JSON.stringify(result.data)}`);
  const assistant = await getDoc(doc(db, "conversationSessions", sessionId, "messages", `assistant_${runId}`));
  if (!assistant.exists()) throw new Error(`Assistant message for run ${runId} was not written.`);
  return { runId, reply: String(assistant.data().content ?? "") };
}

async function main() {
  loadEnv();
  const projectId = process.env.FIREBASE_EMULATOR_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || "voiceiotwaiter";
  assertLoopback("FIRESTORE_EMULATOR_HOST", process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:8080");
  assertLoopback("FIREBASE_AUTH_EMULATOR_HOST", process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:9099");
  assertLoopback("FUNCTIONS_EMULATOR_HOST", process.env.FUNCTIONS_EMULATOR_HOST, "127.0.0.1:5001");

  const ownerEmail = process.env.SEED_OWNER_EMAIL;
  const ownerPassword = process.env.SEED_OWNER_PASSWORD;
  if (!ownerEmail || !ownerPassword) throw new Error("Seed owner credentials are required in the local environment.");
  const provider = process.env.GEMINI_API_KEY ? "GEMINI" : process.env.OPENAI_API_KEY ? "OPENAI" : null;
  const providerCredentialAvailable = Boolean(provider);
  const selectedProvider = provider ?? "GEMINI";

  const adminApp = initializeAdminApp({ projectId }, `conversation-smoke-${Date.now()}`);
  const adminDb = getAdminFirestore(adminApp);
  const configRef = adminDb.doc("restaurantAiConfigs/demo-restaurant");
  const originalConfig = await configRef.get();
  await configRef.set({
    enabled: true,
    provider: selectedProvider,
    model: selectedProvider === "GEMINI" ? "gemini-3.5-flash-lite" : "gpt-4.1-mini",
    knowledgeMode: "FIRESTORE",
    temperature: 0.1,
    maxToolRounds: 4,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });

  const firebaseConfig = {
    apiKey: process.env.VITE_FIREBASE_API_KEY || "demo-api-key",
    authDomain: `${projectId}.firebaseapp.com`,
    projectId,
    appId: process.env.VITE_FIREBASE_APP_ID || "1:123456789:web:conversation-smoke",
  };
  const ownerApp = initializeApp(firebaseConfig, `conversation-smoke-owner-${Date.now()}`);
  const deviceApp = initializeApp(firebaseConfig, `conversation-smoke-device-${Date.now()}`);
  const ownerAuth = getAuth(ownerApp);
  const deviceAuth = getAuth(deviceApp);
  connectAuthEmulator(ownerAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectAuthEmulator(deviceAuth, "http://127.0.0.1:9099", { disableWarnings: true });
  const ownerDb = getFirestore(ownerApp);
  const deviceDb = getFirestore(deviceApp);
  connectFirestoreEmulator(ownerDb, "127.0.0.1", 8080);
  connectFirestoreEmulator(deviceDb, "127.0.0.1", 8080);
  const deviceFunctions = getFunctions(deviceApp, "europe-west1");
  connectFunctionsEmulator(deviceFunctions, "127.0.0.1", 5001);

  try {
    const ownerCredential = await signInWithEmailAndPassword(ownerAuth, ownerEmail, ownerPassword);
    const deviceCredential = await signInAnonymously(deviceAuth);
    const deviceId = "device-table-7";
    const enrollmentRef = doc(deviceDb, "devices", deviceId, "enrollments", deviceCredential.user.uid);
    await runTransaction(deviceDb, async (tx) => {
      tx.set(enrollmentRef, {
        uid: deviceCredential.user.uid,
        status: "PENDING",
        requestedAt: serverTimestamp(),
        approvedAt: null,
        approvedBy: null,
      });
    });
    const approval = writeBatch(ownerDb);
    approval.update(doc(ownerDb, "devices", deviceId), {
      authUid: deviceCredential.user.uid,
      status: "OFFLINE",
      lastSeenAt: null,
      updatedAt: serverTimestamp(),
    });
    approval.update(doc(ownerDb, "devices", deviceId, "enrollments", deviceCredential.user.uid), {
      status: "APPROVED",
      approvedAt: serverTimestamp(),
      approvedBy: ownerCredential.user.uid,
    });
    await approval.commit();

    const deviceSnapshot = await getDoc(doc(deviceDb, "devices", deviceId));
    if (!deviceSnapshot.exists()) throw new Error("Seeded table device is missing.");
    const device = { id: deviceSnapshot.id, ...deviceSnapshot.data() };
    const sessionId = await createSession(deviceDb, device);
    const livePrompts = [
      "שלום, אילו מנות דגים זמינות וכמה עולה סלמון עשבי תיבול?",
      "תוסיף לי סלמון עשבי תיבול להזמנה.",
      "מה יש כרגע בהזמנה שלי?",
      "אנחנו עדיין פתוחים והמטבח מקבל הזמנות?",
    ];
    const recoveryPrompts = [
      "שלום, אילו מנות דגים זמינות וכמה עולה סלמון עשבי תיבול?",
      "אנחנו עדיין פתוחים והמטבח מקבל הזמנות?",
    ];
    const prompts = providerCredentialAvailable ? livePrompts : recoveryPrompts;

    console.log(`Conversation session: ${sessionId}`);
    console.log(`Provider: ${selectedProvider}${providerCredentialAvailable ? "" : " (credential unavailable; grounded recovery audit)"}`);
    for (const prompt of prompts) {
      console.log(`GUEST: ${prompt}`);
      const turn = await sendTurn(deviceDb, deviceFunctions, sessionId, deviceId, prompt);
      console.log(`ASSISTANT: ${turn.reply}`);
      console.log(`RUN: ${turn.runId}`);
    }
  } finally {
    if (originalConfig.exists) await configRef.set(originalConfig.data(), { merge: false });
    else await configRef.delete();
    await Promise.all([deleteApp(ownerApp), deleteApp(deviceApp)]);
  }
}

main().catch((error) => {
  console.error(`[conversation-smoke] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
