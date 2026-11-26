#!/usr/bin/env node
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const args = process.argv.slice(2);
const limitArg = args.find((arg) => arg.startsWith("--limit="));
const limit = Math.max(1, Math.min(100, Number(limitArg?.split("=")[1] ?? 10) || 10));
const projectId = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "voiceiotwaiter";
const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";

function timestampMs(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function timestampText(value) {
  if (!value) return null;
  if (typeof value.toDate === "function") return value.toDate().toISOString();
  return String(value);
}

try {
  const [host, port] = emulatorHost.split(":");
  if (!["127.0.0.1", "localhost"].includes(host) || !Number.isInteger(Number(port))) {
    throw new Error(`FIRESTORE_EMULATOR_HOST must be a loopback endpoint; received ${emulatorHost}`);
  }
  process.env.FIRESTORE_EMULATOR_HOST = emulatorHost;
  if (getApps().length === 0) initializeApp({ projectId });
  const db = getFirestore();
  const sessions = await db.collection("conversationSessions").limit(100).get();
  const runs = [];

  for (const sessionDoc of sessions.docs) {
    const sessionId = sessionDoc.id;
    let runDocs;
    try {
      runDocs = await sessionDoc.ref.collection("agentRuns").limit(100).get();
    } catch (error) {
      console.warn(`Skipping session ${sessionId}: ${error.message}`);
      continue;
    }

    for (const runDoc of runDocs.docs) {
      const data = runDoc.data();
      if (!data.latency) continue;
      runs.push({
        sessionId,
        runId: runDoc.id,
        status: data.status ?? null,
        provider: data.provider ?? null,
        triggerType: data.triggerType ?? null,
        createdAt: timestampText(data.createdAt),
        startedAt: timestampText(data.startedAt),
        updatedAt: timestampText(data.updatedAt),
        latency: data.latency,
      });
    }
  }

  runs.sort((a, b) => {
    const bTime = timestampMs(b.updatedAt) || timestampMs(b.startedAt) || timestampMs(b.createdAt);
    const aTime = timestampMs(a.updatedAt) || timestampMs(a.startedAt) || timestampMs(a.createdAt);
    return bTime - aTime;
  });

  const selected = runs.slice(0, limit);
  if (selected.length === 0) {
    console.log(`No agent-run latency records found in Firestore emulator at ${emulatorHost}.`);
    console.log("Run a guest conversation first, then run this command again.");
    process.exit(0);
  }

  console.log(`Latest ${selected.length} agent-run latency record(s) from ${emulatorHost}:\n`);
  selected.forEach((run, index) => {
    console.log(`#${index + 1} session=${run.sessionId} run=${run.runId}`);
    console.log(`status=${run.status ?? "-"} provider=${run.provider ?? "-"} trigger=${run.triggerType ?? "-"}`);
    if (run.updatedAt) console.log(`updatedAt=${run.updatedAt}`);
    console.log(JSON.stringify(run.latency, null, 2));
    console.log("");
  });
} catch (error) {
  console.error(`Could not read Firestore emulator latency logs from ${emulatorHost}.`);
  console.error("Make sure `npm run emulators:conversation` is running in another terminal.");
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
