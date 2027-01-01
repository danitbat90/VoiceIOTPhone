import { randomBytes, randomUUID } from "node:crypto";
import { expect } from "@playwright/test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const projectId = "demo-voice-iot-waiter";
const host = "127.0.0.1";
const ports = { auth: 9099, firestore: 8080, functions: 5001 };
export const managerUrl = `http://${host}:5174/`;
const guestBase = `http://${host}:5175/g/`;
export const localOrigins = new Set([
  new URL(managerUrl).origin, new URL(guestBase).origin,
  ...Object.values(ports).map(port => `http://${host}:${port}`),
]);

async function checkLocalStack() {
  const expected = {
    FIREBASE_AUTH_EMULATOR_HOST: `${host}:${ports.auth}`,
    FIRESTORE_EMULATOR_HOST: `${host}:${ports.firestore}`,
    GCLOUD_PROJECT: projectId,
    GOOGLE_CLOUD_PROJECT: projectId,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (process.env[key] && process.env[key] !== value) throw new Error(`Unexpected ${key}; refusing fixture setup`);
  }
  const options = { redirect: "error", signal: AbortSignal.timeout(30_000) } as const;
  const hub = await (await fetch(`http://${host}:4400/emulators`, options)).json();
  for (const [name, port] of Object.entries(ports)) {
    if (hub[name]?.host !== host || hub[name]?.port !== port) throw new Error(`Expected loopback ${name} emulator`);
  }
  for (const base of [managerUrl, guestBase]) {
    // Vite injects a JSON object into the dev module. Never evaluate it or log its contents.
    const module = await (await fetch(`${base}src/firebase.ts`, options)).text();
    const json = module.match(/import\.meta\.env\s*=\s*(\{[^\n]+\})\s*;/)?.[1];
    const env = json && JSON.parse(json);
    if (!env?.DEV || env.VITE_USE_FIREBASE_EMULATORS !== "true" || env.VITE_FIREBASE_PROJECT_ID !== projectId ||
        (env.VITE_FIREBASE_EMULATOR_HOST && env.VITE_FIREBASE_EMULATOR_HOST !== host)) {
      throw new Error(`Refusing non-demo Vite configuration at ${base}`);
    }
  }
  const response = await fetch(`http://${host}:5001/${projectId}/europe-west1/openTableSession`, {
    ...options, method: "OPTIONS", headers: { Origin: new URL(managerUrl).origin, "Access-Control-Request-Method": "POST" },
  });
  if (!response.ok) throw new Error("Local table callable unavailable");
  Object.assign(process.env, expected);
}

export type Staff = "manager" | "owner";
const menu = {
  starter: { name: "חומוס", en: "Hummus", courseType: "starter", price: 32, names: { he: "חומוס", en: "Hummus", ru: "Хумус", ar: "حمص", es: "Hummus", fr: "Houmous" } },
  main: { name: "פסטה", en: "Pasta", courseType: "main", price: 48, names: { he: "פסטה", en: "Pasta", ru: "Паста", ar: "باستا", es: "Pasta", fr: "Pâtes" } },
  steak: { name: "סטייק", en: "Steak", courseType: "main", price: 98, names: { he: "סטייק", en: "Steak", ru: "Стейк", ar: "ستيك", es: "Filete", fr: "Steak" } },
  shared: { name: "צ׳יפס", en: "Fries", courseType: "starter", price: 40, names: { he: "צ׳יפס", en: "Fries", ru: "Картофель фри", ar: "بطاطس", es: "Patatas", fr: "Frites" } },
  dessert: { name: "סורבה", en: "Sorbet", courseType: "dessert", price: 22, names: { he: "סורבה", en: "Sorbet", ru: "Сорбет", ar: "سوربيه", es: "Sorbete", fr: "Sorbet" } },
  drink: { name: "לימונדה", en: "Lemonade", courseType: "drink", price: 12, names: { he: "לימונדה", en: "Lemonade", ru: "Лимонад", ar: "ليموناضة", es: "Limonada", fr: "Limonade" } },
  tea: { name: "תה", en: "Tea", courseType: "drink", price: 10, names: { he: "תה", en: "Tea", ru: "Чай", ar: "شاي", es: "Té", fr: "Thé" } },
  alcohol: { name: "יין", en: "Wine", courseType: "drink", price: 30, names: { he: "יין", en: "Wine", ru: "Вино", ar: "نبيذ", es: "Vino", fr: "Vin" } },
} as const;
const categoryCopy = {
  starter: { he: "ראשונות", en: "Starters", ru: "Закуски", ar: "المقبلات", es: "Entrantes", fr: "Entrées" },
  main: { he: "עיקריות", en: "Mains", ru: "Основные блюда", ar: "الأطباق الرئيسية", es: "Principales", fr: "Plats" },
  dessert: { he: "קינוחים", en: "Desserts", ru: "Десерты", ar: "حلويات", es: "Postres", fr: "Desserts" },
  drink: { he: "משקאות", en: "Drinks", ru: "Напитки", ar: "مشروبات", es: "Bebidas", fr: "Boissons" },
} as const;
export type Dish = keyof typeof menu;
const defaultDishes: Dish[] = ["starter", "main", "steak", "shared", "dessert", "drink", "alcohol"];

export async function createVenue(dishes: Dish[] = defaultDishes, extraTable = false, syntheticPayPlus = false) {
  await checkLocalStack();
  const restaurantId = syntheticPayPlus ? process.env.PAYPLUS_RESTAURANT_ID : `qa-q-${randomUUID()}`;
  if (!restaurantId || !/^qa-q-[0-9a-f-]{36}$/.test(restaurantId)) {
    throw new Error("QA-23 requires an isolated qa-q-<uuid> sandbox restaurant ID.");
  }
  const id = (suffix: string) => `${restaurantId}-${suffix}`;
  const branchId = id("branch");
  const tableId = id("table");
  const extraTableId = extraTable ? id("table-b") : "";
  const menuId = id("menu");
  const publicToken = randomBytes(32).toString("base64url");
  const extraPublicToken = extraTable ? randomBytes(32).toString("base64url") : "";
  // Floor stations are branch-wide modes; only Kitchen and Bar have preparation IDs.
  const stations = { kitchen: id("kitchen"), bar: id("bar") };
  const items = Object.fromEntries(Object.keys(menu).map(key => [key, id(key)])) as Record<Dish, string>;
  const app = initializeApp({ projectId }, restaurantId);
  const db = getFirestore(app);
  const auth = getAuth(app);
  if (syntheticPayPlus && (await db.doc(`restaurants/${restaurantId}`).get()).exists) {
    await deleteApp(app);
    throw new Error("Refusing to reuse a pre-existing PayPlus test restaurant.");
  }
  const accounts = new Set<string>();
  const ownerIds: string[] = [];
  const credentials = {} as Record<Staff, { email: string; password: string }>;
  const batch = db.batch();
  const now = Timestamp.now();
  const scope = { restaurantId, branchId };
  let catalogWrites = 0;
  let branchWrites = 0;
  const create = (path: string, fields: Record<string, unknown>) => {
    if (/^(menus|menuCategories|menuItems|modifierGroups)\//.test(path)) catalogWrites++;
    if (path.startsWith("menuItemBranchSettings/")) branchWrites++;
    batch.create(db.doc(path), { restaurantId, createdAt: now, updatedAt: now, ...fields });
  };
  let seeded = false;
  const categories = new Set<string>();

  async function removeCatalogMarkers() {
    // Menu creation AND deletion trigger asynchronous version writes. Wait for
    // both before deleting the markers, so a late invalidation cannot recreate one.
    const catalog = db.doc(`agentMenuCatalogVersions/${restaurantId}`);
    const branch = db.doc(`agentMenuBranchVersions/${restaurantId}__${branchId}`);
    try {
      await expect.poll(async () => {
        const [first, second] = await db.getAll(catalog, branch);
        return (first.get("version") ?? 0) >= 2 * catalogWrites && (second.get("version") ?? 0) >= 2 * branchWrites;
      }, { message: "Wait for local menu invalidations", timeout: 50_000 }).toBe(true);
    } finally {
      await db.batch().delete(catalog).delete(branch).commit();
    }
  }

  async function cleanup() {
    try {
      if (seeded) {
        // All top-level records created by this visit carry its unique tenant ID.
        // Never clear a collection, list accounts, or reset the running emulator.
        const collections = [
          "users", "tables", "branches", "menus", "menuCategories", "menuItems", "modifierGroups",
          "menuItemBranchSettings", "preparationStations", "stationDevices", "stationInvites", "waitlistEntries",
          "branchServiceRoutes",
          "tableSessions", "draftCarts", "orders", "preparationTasks", "allergyDisclosures", "auditLogs",
          "payments", "paymentIntents", "itemPaymentAccounts", "restaurantAiConfigs", "cashCounts",
        ];
        const removeVenue = db.batch().delete(db.doc(`restaurants/${restaurantId}`));
        for (const name of collections) {
          const rows = await db.collection(name).where("restaurantId", "==", restaurantId).get();
          if (name === "tableSessions") {
            for (const row of rows.docs) await db.recursiveDelete(row.ref);
          } else {
            for (const row of rows.docs) removeVenue.delete(row.ref);
          }
        }
        for (const uid of ownerIds) removeVenue.delete(db.doc(`users/${uid}`));
        await removeVenue.commit();
        await removeCatalogMarkers();
      }
    } finally {
      try {
        await Promise.all([...accounts].map(uid => auth.deleteUser(uid)));
      } finally {
        await deleteApp(app);
      }
    }
  }

  try {
    for (const role of ["manager", "owner"] as const) {
      const login = { email: `${randomUUID()}@example.invalid`, password: randomBytes(24).toString("base64url") };
      const user = await auth.createUser({ ...login, emailVerified: true });
      accounts.add(user.uid);
      if (role === "owner") ownerIds.push(user.uid);
      credentials[role] = login;
      create(`users/${user.uid}`, {
        uid: user.uid, active: true, email: login.email, displayName: role === "owner" ? "QA Owner" : "QA Manager",
        role: role === "owner" ? "RESTAURANT_OWNER" : "SHIFT_MANAGER",
        restaurantIds: role === "owner" ? [restaurantId] : [],
        restaurantId: role === "manager" ? restaurantId : null, branchId: role === "manager" ? branchId : null,
      });
    }
    create(`restaurants/${restaurantId}`, {
      name: "Harbor Kitchen", ownerIds, active: true, currency: "ILS", defaultLanguage: "he",
      paymentProviderId: "demo", cashPaymentsEnabled: true, timezone: "Asia/Jerusalem",
      shiftHours: { morningStart: "06:00", morningEnd: "16:00", dinnerStart: "16:00", dinnerEnd: "23:00" },
    });
    create(`restaurantAiConfigs/${restaurantId}`, { enabled: false });
    create(`branches/${branchId}`, { branchId, name: "Harbor", active: true, orderingEnabled: true, kitchenStatus: "OPEN" });
    create(`tables/${tableId}`, {
      ...scope, label: "12", area: "INSIDE", active: true, publicToken, publicTokenState: "ACTIVE",
      activeTableSessionId: null, seatingStatus: "FREE",
    });
    if (extraTable) {
      create(`tables/${extraTableId}`, {
        ...scope, label: "14", area: "INSIDE", active: true, publicToken: extraPublicToken, publicTokenState: "ACTIVE",
        activeTableSessionId: null, seatingStatus: "FREE",
      });
    }
    for (const [name, stationId] of Object.entries(stations)) {
      create(`preparationStations/${stationId}`, { ...scope, name, status: "ACTIVE" });
    }
    if (dishes.length) create(`menus/${menuId}`, { name: "Dinner", currency: "ILS", language: "he", branchIds: [branchId], active: true });
    for (const key of new Set(dishes)) {
      const { name, en, courseType, price, names } = menu[key];
      const categoryId = id(`category-${courseType}`);
      if (!categories.has(categoryId)) {
        categories.add(categoryId);
        const copy = categoryCopy[courseType];
        create(`menuCategories/${categoryId}`, {
          menuId, name: copy.he, localizedNames: { ...copy }, translationStatus: "READY",
          translationSourceName: copy.he, active: true, sortOrder: categories.size,
        });
      }
      const menuItemId = items[key];
      const kitchenStation = courseType === "drink" ? "bar" : "kitchen";
      create(`menuItems/${menuItemId}`, {
        ...scope, menuId, categoryId, name, localizedNames: { ...names }, aliases: [en],
        translationStatus: "READY", translationSourceName: name,
        price, currency: "ILS", courseType, available: true, kitchenStation, preparationStationId: stations[kitchenStation],
        isAlcohol: key === "alcohol", isShareable: key === "shared", allergenDataStatus: "VERIFIED",
        allergens: key === "starter" ? ["sesame"] : key === "main" ? ["gluten"] : [],
        dietaryTags: key === "starter" ? ["vegan", "vegetarian"] : [],
      });
      if (defaultDishes.every(key => dishes.includes(key))) {
        create(`menuItemBranchSettings/${branchId}_${menuItemId}`, { ...scope, menuItemId, available: true });
      }
    }
    if (dishes.includes("steak")) create(`modifierGroups/${id("doneness")}`, {
      menuItemId: items.steak, name: "Doneness", required: true, minSelections: 1, maxSelections: 1,
      options: ["medium", "well"].map(value => ({ id: value, name: value, priceDelta: 0, available: true })),
    });
    if (dishes.includes("main")) create(`modifierGroups/${id("extras")}`, {
      menuItemId: items.main, name: "Extras", required: false, minSelections: 0, maxSelections: 1,
      options: [{ id: "cheese", name: "Cheese", priceDelta: 5, available: true }],
    });
    await batch.commit();
    seeded = true;
    return {
      ...scope, tableId, extraTableId, menuId, items, stations, guestUrl: `${guestBase}${publicToken}`,
      extraGuestUrl: extraTable ? `${guestBase}${extraPublicToken}` : "",
      restaurant: db.doc(`restaurants/${restaurantId}`),
      table: db.doc(`tables/${tableId}`),
      extraTable: extraTable ? db.doc(`tables/${extraTableId}`) : null,
      rows: (collection: string) => db.collection(collection).where("restaurantId", "==", restaurantId),
      credentials, accounts, cleanup,
    };
  } catch (error) {
    await cleanup();
    throw error;
  }
}
