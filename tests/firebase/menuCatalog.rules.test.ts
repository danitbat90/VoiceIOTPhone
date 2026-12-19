import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc } from "firebase/firestore";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";

const hostPort = String(process.env.FIRESTORE_EMULATOR_HOST ?? "").split(":");
const port = Number(process.env.FIRESTORE_EMULATOR_PORT || hostPort[1] || 8180);
if (!Number.isInteger(port) || port === 8080) {
  throw new Error("Menu catalog rules tests must not use the shared Firestore emulator on 8080.");
}

let environment: RulesTestEnvironment;

beforeAll(async () => {
  environment = await initializeTestEnvironment({
    projectId: "demo-voice-iot-waiter-catalog",
    firestore: {
      rules: readFileSync(resolve(fileURLToPath(new URL(".", import.meta.url)), "../../firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port,
    },
  });
});

beforeEach(async () => {
  await environment.clearFirestore();
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      setDoc(doc(db, "users/owner-a"), {
        role: "RESTAURANT_OWNER", active: true, restaurantIds: ["restaurant-a"], restaurantId: null, branchId: null,
      }),
      setDoc(doc(db, "users/manager-a"), {
        role: "SHIFT_MANAGER", active: true, restaurantIds: [], restaurantId: "restaurant-a", branchId: "branch-a",
      }),
      setDoc(doc(db, "restaurants/restaurant-a"), { name: "A", ownerIds: ["owner-a"], active: true }),
      setDoc(doc(db, "menus/menu-a"), { restaurantId: "restaurant-a", name: "Main", active: true }),
      setDoc(doc(db, "menuCategories/category-a"), {
        restaurantId: "restaurant-a", menuId: "menu-a", name: "עיקריות", sortOrder: 0, active: true,
      }),
      setDoc(doc(db, "menuItems/item-a"), {
        restaurantId: "restaurant-a", menuId: "menu-a", categoryId: "category-a", name: "חומוס", price: 34,
        preparationTimeMin: 5, preparationTimeMax: 10, available: true,
      }),
    ]);
  });
});

afterAll(async () => {
  await environment?.cleanup();
});

describe("menu catalog translation cache fields", () => {
  test("an owner can reorder a category and cache localized maps", async () => {
    const owner = environment.authenticatedContext("owner-a").firestore();
    await assertSucceeds(updateDoc(doc(owner, "menuCategories/category-a"), { sortOrder: 2 }));
    await assertSucceeds(updateDoc(doc(owner, "menuItems/item-a"), {
      localizedNames: { he: "חומוס", en: "Hummus" },
      localizedDescriptions: { he: "חומוס טרי", en: "Fresh hummus" },
      translationStatus: "READY",
      translationError: null,
    }));
  });

  test("invalid translation cache fields and shift-manager writes are rejected", async () => {
    const owner = environment.authenticatedContext("owner-a").firestore();
    const manager = environment.authenticatedContext("manager-a").firestore();
    await assertFails(updateDoc(doc(owner, "menuItems/item-a"), { translationStatus: "STALE" }));
    await assertFails(updateDoc(doc(owner, "menuCategories/category-a"), { localizedNames: "Hummus" }));
    await assertFails(updateDoc(doc(manager, "menuCategories/category-a"), { sortOrder: 3 }));
  });
});
