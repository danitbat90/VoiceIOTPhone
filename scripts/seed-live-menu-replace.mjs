#!/usr/bin/env node
/**
 * Replace the demo-restaurant menu on LIVE Firebase.
 *
 * Auth order:
 * 1) Firebase Admin via Firebase CLI refresh token (from firebase-tools login)
 * 2) Client Auth via SEED_PLATFORM_ADMIN_* / SEED_OWNER_* from .env
 *
 * Required:
 *   ALLOW_LIVE_FIREBASE_WRITES=true
 *   CONFIRM_FIREBASE_PROJECT_ID=<projectId>
 */
import {
  applicationDefault,
  initializeApp as initializeAdminApp,
  refreshToken as adminRefreshToken,
} from "firebase-admin/app";
import { FieldValue, getFirestore as getAdminFirestore } from "firebase-admin/firestore";
import { initializeApp as initializeClientApp } from "firebase/app";
import {
  collection,
  doc,
  getDocs,
  getFirestore as getClientFirestore,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from "firebase/firestore";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { localizedNamesPatch } from "./menuLocalizedNames.mjs";
import { readMenuImageOverrides } from "./menuImageOverrides.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BATCH_LIMIT = 400;
const restaurantId = "demo-restaurant";
const branchId = "demo-branch";
const tableId = "table-7";
const menuId = "demo-menu";

function stationIdFor(name) {
  const slug = String(name || "kitchen").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "kitchen";
  return `station-${branchId}-${slug}`;
}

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

const projectId = process.env.VITE_FIREBASE_PROJECT_ID || "voiceiotwaiter";
if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error("Refusing live menu replace while emulator hosts are set.");
}
if (
  process.env.ALLOW_LIVE_FIREBASE_WRITES !== "true"
  || process.env.CONFIRM_FIREBASE_PROJECT_ID !== projectId
) {
  throw new Error(
    `Refusing live Firebase writes to ${projectId}. Set ALLOW_LIVE_FIREBASE_WRITES=true and CONFIRM_FIREBASE_PROJECT_ID=${projectId}.`,
  );
}

function loadMenuCatalog() {
  const result = spawnSync(process.execPath, ["scripts/seed-firestore.mjs"], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      EXPORT_DEMO_MENU_JSON: "1",
      ALLOW_LIVE_FIREBASE_WRITES: "true",
      CONFIRM_FIREBASE_PROJECT_ID: projectId,
    },
    maxBuffer: 20 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "Failed to export demo menu JSON");
  }
  return JSON.parse(result.stdout);
}

function firebaseToolsConfigPath() {
  return join(homedir(), ".config", "configstore", "firebase-tools.json");
}

function loadFirebaseCliRefreshCredential() {
  const configPath = firebaseToolsConfigPath();
  if (!existsSync(configPath)) return null;
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const refresh = config?.tokens?.refresh_token;
  if (!refresh) return null;
  // Public OAuth client used by firebase-tools (see node_modules/firebase-tools/lib/api.js).
  return {
    client_id: process.env.FIREBASE_CLIENT_ID
      || "563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com",
    client_secret: process.env.FIREBASE_CLIENT_SECRET || "j9iVZfS8kkCEFUPaAeJV0sAi",
    refresh_token: refresh,
    type: "authorized_user",
  };
}

function ensureAdcFromFirebaseCli() {
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS && existsSync(process.env.GOOGLE_APPLICATION_CREDENTIALS)) {
    return process.env.GOOGLE_APPLICATION_CREDENTIALS;
  }
  const refreshCred = loadFirebaseCliRefreshCredential();
  if (!refreshCred) return null;
  const dir = process.platform.startsWith("win")
    ? join(process.env.APPDATA || homedir(), "gcloud")
    : join(homedir(), ".config", "gcloud");
  mkdirSync(dir, { recursive: true });
  const adcPath = join(dir, "application_default_credentials.json");
  writeFileSync(adcPath, JSON.stringify(refreshCred, null, 2));
  process.env.GOOGLE_APPLICATION_CREDENTIALS = adcPath;
  return adcPath;
}

function createAdminWriter(db) {
  let batch = db.batch();
  let pending = 0;
  return {
    async set(ref, data, options) {
      if (options?.merge) batch.set(ref, data, { merge: true });
      else batch.set(ref, data);
      pending += 1;
      if (pending >= BATCH_LIMIT) {
        await batch.commit();
        batch = db.batch();
        pending = 0;
      }
    },
    async delete(ref) {
      batch.delete(ref);
      pending += 1;
      if (pending >= BATCH_LIMIT) {
        await batch.commit();
        batch = db.batch();
        pending = 0;
      }
    },
    async flush() {
      if (pending > 0) {
        await batch.commit();
        batch = db.batch();
        pending = 0;
      }
    },
  };
}

function createClientWriter(db) {
  let batch = writeBatch(db);
  let pending = 0;
  return {
    async set(ref, data, options) {
      batch.set(ref, data, options);
      pending += 1;
      if (pending >= BATCH_LIMIT) {
        await batch.commit();
        batch = writeBatch(db);
        pending = 0;
      }
    },
    async delete(ref) {
      batch.delete(ref);
      pending += 1;
      if (pending >= BATCH_LIMIT) {
        await batch.commit();
        batch = writeBatch(db);
        pending = 0;
      }
    },
    async flush() {
      if (pending > 0) {
        await batch.commit();
        batch = writeBatch(db);
        pending = 0;
      }
    },
  };
}

async function deleteRestaurantMenuAdmin(db, writer) {
  let deleted = 0;
  for (const name of ["menuItems", "menuCategories", "modifierGroups", "menuItemBranchSettings"]) {
    const snap = await db.collection(name).where("restaurantId", "==", restaurantId).get();
    for (const document of snap.docs) {
      await writer.delete(document.ref);
      deleted += 1;
    }
    console.log(`Queued delete of ${snap.size} ${name}.`);
  }
  await writer.flush();
  return deleted;
}

async function deleteRestaurantMenuClient(db, writer) {
  let deleted = 0;
  for (const name of ["menuItems", "menuCategories", "modifierGroups", "menuItemBranchSettings"]) {
    const snap = await getDocs(query(collection(db, name), where("restaurantId", "==", restaurantId)));
    for (const document of snap.docs) {
      await writer.delete(document.ref);
      deleted += 1;
    }
    console.log(`Queued delete of ${snap.size} ${name}.`);
  }
  await writer.flush();
  return deleted;
}

function buildMenuDocs(now, imageOverrides) {
  return {
    restaurant: (ownerIds, includeCreatedAt) => ({
      name: "Demo Restaurant",
      timezone: "Asia/Jerusalem",
      ...(includeCreatedAt ? { contactEmail: (process.env.SEED_OWNER_EMAIL || "").trim().toLowerCase(), createdAt: now } : {}),
      phone: "",
      ownerIds,
      active: true,
      conceptDescription: "Modern Mediterranean neighborhood restaurant",
      cuisineTypes: ["Mediterranean", "Israeli"],
      serviceStyle: "CASUAL_DINING",
      priceLevel: 2,
      targetAudience: "Families, couples and business lunches",
      atmosphereTags: ["warm", "local"],
      website: "",
      logoUrl: "",
      primaryColor: "#0b7a74",
      defaultLanguage: "he",
      voiceStartLanguage: "he",
      supportedLanguages: ["he", "en", "fr"],
      currency: "ILS",
      orderingEnabled: true,
      voiceEnabled: true,
      operatingMode: "PILOT",
      storeTranscripts: true,
      transcriptRetentionDays: 30,
      updatedAt: now,
    }),
    branch: {
      restaurantId,
      name: "Main Branch",
      address: "",
      timezone: "Asia/Jerusalem",
      active: true,
      orderingEnabled: true,
      kitchenStatus: "OPEN",
      estimatedWaitMinutes: 0,
      serviceCharge: { enabled: false, rateBps: 0, basis: "ITEMS_SUBTOTAL" },
      weeklyHours: {
        sun: [{ open: "11:30", close: "23:00" }],
        mon: [{ open: "11:30", close: "23:00" }],
        tue: [{ open: "11:30", close: "23:00" }],
        wed: [{ open: "11:30", close: "23:00" }],
        thu: [{ open: "11:30", close: "23:30" }],
        fri: [{ open: "11:30", close: "15:00" }],
        sat: [{ open: "19:00", close: "23:30" }],
      },
      createdAt: now,
      updatedAt: now,
    },
    table: {
      restaurantId,
      branchId,
      label: "7",
      active: true,
      createdAt: now,
      updatedAt: now,
    },
    station: (name) => ({
      restaurantId,
      branchId,
      name,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    }),
    menu: {
      restaurantId,
      name: "Main menu",
      currency: "ILS",
      language: "he",
      branchIds: [branchId],
      version: Date.now(),
      isDefault: true,
      active: true,
      updatedAt: now,
    },
    category: (category) => ({
      restaurantId,
      menuId,
      name: category.name,
      sortOrder: category.sortOrder,
      parentCategoryId: category.parentCategoryId ?? null,
      active: true,
      createdAt: now,
      updatedAt: now,
    }),
    item: (item) => ({
      restaurantId,
      branchId,
      preparationStationId: stationIdFor(item.kitchenStation || "hot line"),
      menuId,
      categoryId: item.categoryId,
      name: item.name,
      aliases: item.aliases ?? [],
      ...localizedNamesPatch(item),
      description: item.description ?? "",
      price: item.price,
      currency: "ILS",
      imageUrl: imageOverrides[item.id] || "",
      ingredients: item.ingredients ?? [],
      ingredientDataStatus: "VERIFIED",
      allergens: item.allergens ?? [],
      mayContain: item.mayContain ?? [],
      allergenDataStatus: item.allergenDataStatus ?? "VERIFIED",
      dietaryTags: item.dietaryTags ?? [],
      flavorTags: item.flavorTags ?? [],
      recommendationTags: item.recommendationTags ?? [],
      pairingItemIds: [],
      spiceLevel: item.spiceLevel ?? "NONE",
      portionDescription: item.portionDescription ?? "main course",
      servesPeople: 1,
      preparationTimeMin: item.preparationTimeMin ?? 12,
      preparationTimeMax: item.preparationTimeMax ?? 20,
      kitchenStation: item.kitchenStation ?? "hot line",
      courseType: item.courseType ?? "main",
      quickPreparation: item.quickPreparation ?? false,
      available: true,
      externalMappings: { tabitItemId: null },
      createdAt: now,
      updatedAt: now,
    }),
    modifier: (item) => {
      const preparationStationId = stationIdFor(item.kitchenStation || "hot line");
      const options = Array.isArray(item.modifierGroup?.options)
        ? item.modifierGroup.options.map((option) => ({ ...option, preparationStationId }))
        : item.modifierGroup?.options;
      return {
        restaurantId,
        menuItemId: item.id,
        ...item.modifierGroup,
        options,
        createdAt: now,
        updatedAt: now,
      };
    },
    branchSetting: (item) => ({
      restaurantId,
      branchId,
      menuItemId: item.id,
      available: true,
      preparationTimeMin: item.preparationTimeMin ?? 12,
      preparationTimeMax: item.preparationTimeMax ?? 20,
      additionalDelayMinutes: 0,
      updatedAt: now,
    }),
  };
}

async function writeCatalogAdmin(db, writer, payload, imageOverrides, principals) {
  const now = FieldValue.serverTimestamp();
  const builders = buildMenuDocs(now, imageOverrides);
  for (const principal of [principals.admin, principals.owner, principals.manager]) {
    if (!principal) continue;
    const profileRef = db.doc(`users/${principal.uid}`);
    const profile = await profileRef.get();
    if (profile.exists && !principal.created) continue;
    const base = {
      role: principal.role,
      displayName: principal.name,
      email: principal.email,
      active: true,
      updatedAt: now,
      ...(profile.exists ? {} : { createdAt: now }),
    };
    const scope = principal.role === "PLATFORM_ADMIN"
      ? { restaurantIds: [], restaurantId: null, branchId: null }
      : principal.role === "RESTAURANT_OWNER"
        ? { restaurantIds: [restaurantId], restaurantId: null, branchId: null }
        : { restaurantIds: [], restaurantId, branchId };
    await writer.set(profileRef, { ...base, ...scope }, { merge: true });
  }
  const restaurantRef = db.doc(`restaurants/${restaurantId}`);
  const restaurantSnap = await restaurantRef.get();
  const ownerIds = new Set(
    (restaurantSnap.get("ownerIds") || []).filter((id) => typeof id === "string"),
  );
  if (principals.owner) {
    const ownerProfile = principals.owner.created
      ? null
      : await db.doc(`users/${principals.owner.uid}`).get();
    const ownerRole = ownerProfile?.exists ? ownerProfile.get("role") : principals.owner.role;
    if (ownerRole === "RESTAURANT_OWNER") ownerIds.add(principals.owner.uid);
  }
  await writer.set(
    restaurantRef,
    builders.restaurant([...ownerIds], !restaurantSnap.exists),
    { merge: true },
  );
  await writer.set(db.doc(`branches/${branchId}`), builders.branch, { merge: true });
  await writer.set(db.doc(`tables/${tableId}`), builders.table, { merge: true });
  for (const name of new Set(payload.items.map((item) => item.kitchenStation || "hot line"))) {
    await writer.set(db.doc(`preparationStations/${stationIdFor(name)}`), builders.station(name), { merge: true });
  }
  await writer.set(db.doc(`menus/${menuId}`), builders.menu, { merge: true });
  for (const category of payload.categories) {
    await writer.set(db.doc(`menuCategories/${category.id}`), builders.category(category), { merge: true });
  }
  for (const item of payload.items) {
    await writer.set(db.doc(`menuItems/${item.id}`), builders.item(item), { merge: true });
    if (item.modifierGroupId && item.modifierGroup) {
      await writer.set(
        db.doc(`modifierGroups/${item.modifierGroupId}`),
        builders.modifier(item),
        { merge: true },
      );
    }
    await writer.set(
      db.doc(`menuItemBranchSettings/${branchId}_${item.id}`),
      builders.branchSetting(item),
      { merge: true },
    );
  }
  await writer.flush();
}

async function writeCatalogClient(db, writer, payload, imageOverrides) {
  const builders = buildMenuDocs(serverTimestamp(), imageOverrides);
  await writer.set(doc(db, "menus", menuId), builders.menu, { merge: true });
  for (const category of payload.categories) {
    await writer.set(doc(db, "menuCategories", category.id), builders.category(category), { merge: true });
  }
  for (const item of payload.items) {
    await writer.set(doc(db, "menuItems", item.id), builders.item(item), { merge: true });
    if (item.modifierGroupId && item.modifierGroup) {
      await writer.set(
        doc(db, "modifierGroups", item.modifierGroupId),
        builders.modifier(item),
        { merge: true },
      );
    }
    await writer.set(
      doc(db, "menuItemBranchSettings", `${branchId}_${item.id}`),
      builders.branchSetting(item),
      { merge: true },
    );
  }
  await writer.flush();
}

async function ensureDemoPrincipals() {
  const auth = getAdminAuth();
  const specs = [
    ["admin", process.env.SEED_PLATFORM_ADMIN_EMAIL, process.env.SEED_PLATFORM_ADMIN_PASSWORD, "Platform Admin", "PLATFORM_ADMIN"],
    ["owner", process.env.SEED_OWNER_EMAIL, process.env.SEED_OWNER_PASSWORD, "Restaurant Owner", "RESTAURANT_OWNER"],
    ["manager", process.env.SEED_MANAGER_EMAIL, process.env.SEED_MANAGER_PASSWORD, "Shift Manager", "SHIFT_MANAGER"],
  ];
  const principals = {};
  for (const [key, email, password, name, role] of specs) {
    if (!email || !password || password.length < 12) {
      console.log(`Skipping ${role}: seed login is incomplete.`);
      continue;
    }
    const normalized = email.trim().toLowerCase();
    let created = false;
    let uid;
    try {
      uid = (await auth.getUserByEmail(normalized)).uid;
    } catch (error) {
      if (error?.code !== "auth/user-not-found") throw error;
      uid = (await auth.createUser({
        email: normalized,
        password,
        displayName: name,
        emailVerified: true,
      })).uid;
      created = true;
    }
    principals[key] = { uid, role, email: normalized, name, created };
    console.log(`${role} ${created ? "created" : "already exists"}.`);
  }
  return principals;
}

async function tryAdminReplace(payload, imageOverrides) {
  const adcPath = ensureAdcFromFirebaseCli();
  const refreshCred = loadFirebaseCliRefreshCredential();
  if (!adcPath && !refreshCred) return false;

  // Firestore Admin requires ADC or a certificate. User refreshToken() alone is rejected.
  try {
    if (adcPath) {
      initializeAdminApp({ credential: applicationDefault(), projectId });
      console.log("Authenticated via Application Default Credentials (Admin SDK).");
    } else {
      initializeAdminApp({ credential: adminRefreshToken(refreshCred), projectId });
      console.log("Authenticated via Firebase CLI refresh token (Admin SDK).");
    }
  } catch (error) {
    if (refreshCred && !adcPath) throw error;
    initializeAdminApp({ credential: adminRefreshToken(refreshCred), projectId });
    console.log("Authenticated via Firebase CLI refresh token (Admin SDK).");
  }

  const db = getAdminFirestore();
  const principals = await ensureDemoPrincipals();
  const writer = createAdminWriter(db);
  const deleted = await deleteRestaurantMenuAdmin(db, writer);
  console.log(`Deleted ${deleted} existing demo-restaurant menu documents.`);
  await writeCatalogAdmin(db, writer, payload, imageOverrides, principals);
  return true;
}

async function signInSeedUser(auth) {
  const attempts = [
    [process.env.SEED_PLATFORM_ADMIN_EMAIL, process.env.SEED_PLATFORM_ADMIN_PASSWORD, "PLATFORM_ADMIN"],
    [process.env.SEED_OWNER_EMAIL, process.env.SEED_OWNER_PASSWORD, "RESTAURANT_OWNER"],
  ];
  let lastError;
  for (const [email, password, role] of attempts) {
    if (!email || !password) continue;
    try {
      await signInWithEmailAndPassword(auth, email, password);
      console.log(`Signed in as ${role} (${email}).`);
      return;
    } catch (error) {
      lastError = error;
      console.warn(`Sign-in failed for ${role}: ${error?.code || error?.message || error}`);
    }
  }
  throw new Error(
    `Could not sign in with SEED_* credentials from .env. Last error: ${lastError?.code || lastError?.message || lastError}`,
  );
}

async function tryClientReplace(payload, imageOverrides) {
  const app = initializeClientApp({
    apiKey: process.env.VITE_FIREBASE_API_KEY,
    authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId,
    storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.VITE_FIREBASE_APP_ID,
  });
  const auth = getAuth(app);
  const db = getClientFirestore(app);
  await signInSeedUser(auth);
  const writer = createClientWriter(db);
  const deleted = await deleteRestaurantMenuClient(db, writer);
  console.log(`Deleted ${deleted} existing demo-restaurant menu documents.`);
  await writeCatalogClient(db, writer, payload, imageOverrides);
  return true;
}

async function main() {
  console.log(`Live menu REPLACE for project ${projectId}, restaurant ${restaurantId}.`);
  const payload = loadMenuCatalog();
  const imageOverrides = readMenuImageOverrides();
  const imagesUsed = payload.items.filter((item) => imageOverrides[item.id]).length;
  console.log(`Catalog ready: ${payload.categories.length} categories, ${payload.items.length} items, ${imagesUsed} saved dish images.`);

  let replaced = false;
  try {
    replaced = await tryAdminReplace(payload, imageOverrides);
  } catch (error) {
    console.warn(`Admin SDK path failed: ${error?.message || error}`);
  }
  if (!replaced) {
    await tryClientReplace(payload, imageOverrides);
  }

  console.log(`Wrote ${payload.categories.length} categories and ${payload.items.length} items, including ${imagesUsed} dish images.`);
  console.log("Live demo-restaurant menu replace complete.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
