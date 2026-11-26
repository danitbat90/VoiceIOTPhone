import { FieldValue } from "firebase-admin/firestore";

const OPENAI_BASE = "https://api.openai.com/v1";

function asArray(value) { return Array.isArray(value) ? value : []; }

async function openai(apiKey, path, init = {}) {
  const response = await fetch(`${OPENAI_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${apiKey}`, ...(init.headers ?? {}) },
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 2000) }; }
  if (!response.ok) throw new Error(`OpenAI ${response.status}: ${body?.error?.message ?? body?.raw ?? response.statusText}`);
  return body;
}

async function ensureVectorStore(apiKey, existingId, restaurantId, restaurantName) {
  if (existingId) return existingId;
  const body = await openai(apiKey, "/vector_stores", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: `VOICE IOT · ${restaurantName || restaurantId}`, metadata: { restaurantId } }),
  });
  if (!body?.id) throw new Error("OpenAI did not return a vector store ID.");
  return String(body.id);
}

function snapshotText(restaurantId, restaurantName, branch, entries) {
  const lines = [
    "# VOICE IOT advisory knowledge snapshot",
    `Restaurant: ${restaurantName || restaurantId}`,
    `Restaurant ID: ${restaurantId}`,
    `Branch: ${branch.name || branch.id}`,
    `Branch ID: ${branch.id}`,
    "Trust class: ADVISORY",
    "This file is never authoritative for current price, availability, modifiers, allergens, ingredients, or operational order state.",
    "",
  ];
  for (const entry of entries) {
    lines.push(`## ${entry.title ?? "Knowledge entry"}`);
    lines.push(`KnowledgeEntryId: ${entry.id}`);
    lines.push(`Kind: ${entry.kind ?? "GENERAL"}`);
    lines.push(`Language: ${entry.language ?? ""}`);
    lines.push(`Scope: ${entry.branchId ? `branch:${entry.branchId}` : "restaurant-wide"}`);
    lines.push(`Tags: ${asArray(entry.tags).join(", ")}`);
    lines.push(`Source: ${entry.sourceLabel || "Restaurant knowledge base"}`);
    lines.push("");
    lines.push(String(entry.content ?? ""));
    lines.push("\n---\n");
  }
  return lines.join("\n");
}

async function uploadSnapshot(apiKey, restaurantId, branch, content) {
  const form = new FormData();
  form.append("purpose", "assistants");
  form.append("file", new Blob([content], { type: "text/markdown" }), `voice-iot-${restaurantId}-${branch.id}-knowledge.md`);
  const body = await openai(apiKey, "/files", { method: "POST", body: form });
  if (!body?.id) throw new Error("OpenAI did not return a file ID.");
  return String(body.id);
}

async function attachFile(apiKey, vectorStoreId, fileId, restaurantId, branchId) {
  await openai(apiKey, `/vector_stores/${encodeURIComponent(vectorStoreId)}/files`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      file_id: fileId,
      attributes: { restaurantId, branchId, source: "firestore_knowledge" },
    }),
  });
}

async function waitForVectorFile(apiKey, vectorStoreId, fileId, { attempts = 90, delayMs = 2000 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const body = await openai(apiKey, `/vector_stores/${encodeURIComponent(vectorStoreId)}/files/${encodeURIComponent(fileId)}`);
    if (body?.status === "completed") return;
    if (["failed", "cancelled"].includes(String(body?.status))) throw new Error(`Vector file ${fileId} ended with status ${body.status}.`);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, delayMs));
  }
  throw new Error(`Timed out waiting for vector file ${fileId}.`);
}

async function removeVectorFile(apiKey, vectorStoreId, fileId) {
  if (!fileId) return;
  try { await openai(apiKey, `/vector_stores/${encodeURIComponent(vectorStoreId)}/files/${encodeURIComponent(fileId)}`, { method: "DELETE" }); } catch { /* best effort */ }
  try { await openai(apiKey, `/files/${encodeURIComponent(fileId)}`, { method: "DELETE" }); } catch { /* best effort */ }
}

export async function syncRestaurantKnowledgeVectorStore(db, restaurantId, apiKey, { log = console } = {}) {
  if (!restaurantId) throw new Error("restaurantId is required for knowledge sync.");
  if (!apiKey || apiKey.length < 20) throw new Error("OPENAI_API_KEY is not configured.");
  const configRef = db.collection("restaurantAiConfigs").doc(restaurantId);
  const [restaurantSnap, branchesSnap, knowledgeSnap, configSnap] = await Promise.all([
    db.collection("restaurants").doc(restaurantId).get(),
    db.collection("branches").where("restaurantId", "==", restaurantId).get(),
    db.collection("restaurantKnowledge").where("restaurantId", "==", restaurantId).get(),
    configRef.get(),
  ]);
  if (!restaurantSnap.exists) throw new Error(`Restaurant ${restaurantId} does not exist.`);
  const restaurant = { id: restaurantSnap.id, ...restaurantSnap.data() };
  const branches = branchesSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter((branch) => branch.active !== false);
  if (!branches.length) throw new Error("No active branches found. Vector snapshots are intentionally branch-scoped.");
  const entries = knowledgeSnap.docs.map((doc) => ({ id: doc.id, ...doc.data() })).filter((entry) => entry.active !== false);
  const current = configSnap.exists ? configSnap.data() : {};
  const oldFiles = current.vectorFileIds && typeof current.vectorFileIds === "object" ? current.vectorFileIds : {};

  await configRef.set({
    restaurantId,
    knowledgeSyncStatus: "PENDING",
    knowledgeSyncError: null,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });

  let vectorStoreId = current.vectorStoreId ? String(current.vectorStoreId) : null;
  const createdFiles = new Set();
  const newFiles = {};
  try {
    vectorStoreId = await ensureVectorStore(apiKey, vectorStoreId, restaurantId, restaurant.name);
    for (const branch of branches) {
      const scoped = entries.filter((entry) => !entry.branchId || entry.branchId === branch.id);
      if (!scoped.length) continue;
      const fileId = await uploadSnapshot(apiKey, restaurantId, branch, snapshotText(restaurantId, restaurant.name, branch, scoped));
      createdFiles.add(fileId);
      await attachFile(apiKey, vectorStoreId, fileId, restaurantId, branch.id);
      await waitForVectorFile(apiKey, vectorStoreId, fileId);
      newFiles[branch.id] = fileId;
      log.info?.("Knowledge vector snapshot ready.", { restaurantId, branchId: branch.id, entries: scoped.length, fileId });
    }

    await configRef.set({
      restaurantId,
      vectorStoreId,
      vectorFileId: Object.values(newFiles)[0] ?? null,
      vectorFileIds: newFiles,
      knowledgeSyncStatus: "READY",
      knowledgeSyncedAt: FieldValue.serverTimestamp(),
      knowledgeSyncError: null,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });

    const newIds = new Set(Object.values(newFiles).map(String));
    for (const oldId of new Set(Object.values(oldFiles).map(String))) {
      if (!newIds.has(oldId)) await removeVectorFile(apiKey, vectorStoreId, oldId);
    }
    return { restaurantId, vectorStoreId, vectorFileIds: newFiles, entryCount: entries.length, branchCount: branches.length };
  } catch (error) {
    await configRef.set({
      restaurantId,
      knowledgeSyncStatus: "ERROR",
      knowledgeSyncError: String(error?.message ?? error).slice(0, 1500),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    if (vectorStoreId) {
      for (const fileId of createdFiles) await removeVectorFile(apiKey, vectorStoreId, fileId);
    }
    throw error;
  }
}
