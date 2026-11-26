import test from "node:test";
import assert from "node:assert/strict";
import { resolveAgentActionsInTransaction } from "./actions.js";

function docSnap(id, value) {
  return value === undefined
    ? { id, exists: false, data: () => undefined }
    : { id, exists: true, data: () => value };
}

function fakeFirestore(overrides = {}) {
  const data = {
    restaurants: {
      "restaurant-a": { active: true, orderingEnabled: true, currency: "ILS" },
    },
    branches: {
      "branch-a": { restaurantId: "restaurant-a", active: true, orderingEnabled: true, kitchenStatus: "OPEN" },
    },
    tables: {
      "table-a": { restaurantId: "restaurant-a", branchId: "branch-a", active: true },
    },
    menus: {
      "menu-a": { restaurantId: "restaurant-a", active: true, branchIds: [] },
    },
    menuCategories: {
      "category-a": { restaurantId: "restaurant-a", menuId: "menu-a", active: true },
    },
    menuItems: {
      "burger-a": { restaurantId: "restaurant-a", menuId: "menu-a", categoryId: "category-a", name: "Burger", price: 68, available: true },
    },
    menuItemBranchSettings: {},
    modifierGroups: {
      "cheese-group": {
        restaurantId: "restaurant-a", menuItemId: "burger-a", name: "Extras", required: false,
        minSelections: 0, maxSelections: 1,
        options: [{ id: "cheese", name: "Cheese", priceDelta: 5, available: true }],
      },
    },
    ...overrides,
  };

  const db = {
    collection(name) {
      return {
        doc(id) { return { kind: "doc", collectionName: name, id }; },
        where(field, op, value) { return { kind: "query", collectionName: name, field, op, value }; },
      };
    },
  };
  const tx = {
    async get(ref) {
      if (ref.kind === "query") {
        const rows = Object.entries(data[ref.collectionName] ?? {})
          .filter(([, value]) => value?.[ref.field] === ref.value)
          .map(([id, value]) => ({ id, data: () => value }));
        return { docs: rows };
      }
      return docSnap(ref.id, data[ref.collectionName]?.[ref.id]);
    },
  };
  return { db, tx, data };
}

function context() {
  return {
    restaurant: { id: "restaurant-a", currency: "ILS" },
    branch: { id: "branch-a" },
    table: { id: "table-a" },
    orderDraft: null,
  };
}

function liveOrder(value) {
  return value ? { exists: true, data: () => value } : null;
}

test("ADD_ITEM snapshots canonical Firestore price and modifier deltas", async () => {
  const { db, tx } = fakeFirestore();
  const state = await resolveAgentActionsInTransaction(tx, db, context(), [{
    type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: ["cheese"], specialInstructions: "",
  }], null);
  assert.equal(state.items.length, 1);
  assert.equal(state.items[0].unitPrice, 68);
  assert.equal(state.items[0].modifiers[0].priceDelta, 5);
  assert.equal(state.items[0].lineTotal, 73);
  assert.equal(state.subtotal, 73);
});

test("malformed canonical price fails closed instead of becoming zero", async () => {
  const { db, tx } = fakeFirestore({
    menuItems: {
      "burger-a": { restaurantId: "restaurant-a", menuId: "menu-a", categoryId: "category-a", name: "Burger", price: "not-a-price", available: true },
    },
  });
  await assert.rejects(
    resolveAgentActionsInTransaction(tx, db, context(), [{
      type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: [], specialInstructions: "",
    }], null),
    /canonical number/i,
  );
});

test("free-form AI kitchen instructions are rejected", async () => {
  const { db, tx } = fakeFirestore();
  await assert.rejects(
    resolveAgentActionsInTransaction(tx, db, context(), [{
      type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: [], specialInstructions: "make it extra crispy",
    }], null),
    /free-form special instructions are disabled/i,
  );
});

test("no/without instructions map to an omission modifier or skip an optional add-on", async () => {
  const { db, tx } = fakeFirestore({
    modifierGroups: {
      "cheese-group": {
        restaurantId: "restaurant-a", menuItemId: "burger-a", name: "Extras", required: false,
        minSelections: 0, maxSelections: 2,
        options: [
          { id: "cheese", name: "Cheese", priceDelta: 5, available: true },
          { id: "no-onion", name: "No onions", priceDelta: 0, available: true },
        ],
      },
    },
  });
  const skipped = await resolveAgentActionsInTransaction(tx, db, context(), [{
    type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: [], specialInstructions: "no cheese",
  }], null);
  assert.equal(skipped.items[0].modifiers.length, 0);
  assert.equal(skipped.items[0].specialInstructions, "");
  assert.equal(skipped.items[0].modifiers.some((modifier) => modifier.optionId === "no-onion"), false);

  const mapped = await resolveAgentActionsInTransaction(tx, db, context(), [{
    type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: [], specialInstructions: "no onions",
  }], null);
  assert.equal(mapped.items[0].modifiers[0].optionId, "no-onion");
  assert.equal(mapped.items[0].specialInstructions, "");

  const deselected = await resolveAgentActionsInTransaction(tx, db, context(), [{
    type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: ["cheese"], specialInstructions: "no cheese",
  }], null);
  assert.equal(deselected.items[0].modifiers.length, 0);
});

test("Hebrew omission instructions map to a בלי modifier", async () => {
  const { db, tx } = fakeFirestore({
    modifierGroups: {
      "cheese-group": {
        restaurantId: "restaurant-a", menuItemId: "burger-a", name: "תוספות", required: false,
        minSelections: 0, maxSelections: 2,
        options: [{ id: "no-onion", name: "בלי בצל", priceDelta: 0, available: true }],
      },
    },
  });
  const mapped = await resolveAgentActionsInTransaction(tx, db, context(), [{
    type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: [], specialInstructions: "בלי בצל",
  }], null);
  assert.equal(mapped.items[0].modifiers[0].optionId, "no-onion");
  assert.equal(mapped.items[0].specialInstructions, "");
});

test("omission plus leftover kitchen text still fails closed", async () => {
  const { db, tx } = fakeFirestore({
    modifierGroups: {
      "cheese-group": {
        restaurantId: "restaurant-a", menuItemId: "burger-a", name: "Extras", required: false,
        minSelections: 0, maxSelections: 2,
        options: [{ id: "no-onion", name: "No onions", priceDelta: 0, available: true }],
      },
    },
  });
  await assert.rejects(
    resolveAgentActionsInTransaction(tx, db, context(), [{
      type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: [], specialInstructions: "no onions and make it extra crispy",
    }], null),
    /free-form special instructions are disabled/i,
  );
});

test("unmapped no/without instructions still fail closed", async () => {
  const { db, tx } = fakeFirestore();
  await assert.rejects(
    resolveAgentActionsInTransaction(tx, db, context(), [{
      type: "ADD_ITEM", menuItemId: "burger-a", quantity: 1, modifierOptionIds: [], specialInstructions: "no pickles",
    }], null),
    /free-form special instructions are disabled/i,
  );
});

test("removing the final pending-confirmation line cancels instead of returning to draft", async () => {
  const { db, tx } = fakeFirestore();
  const order = {
    status: "PENDING_CONFIRMATION",
    items: [{ lineId: "line-1", menuItemId: "burger-a", name: "Burger", quantity: 1, unitPrice: 68, modifiers: [], lineTotal: 68 }],
    guestNotes: "",
  };
  const ctx = { ...context(), orderDraft: order };
  const state = await resolveAgentActionsInTransaction(tx, db, ctx, [{ type: "REMOVE_ITEM", lineId: "line-1" }], liveOrder(order));
  assert.equal(state.items.length, 0);
  assert.deepEqual(state.orderTransition, { fromStatus: "PENDING_CONFIRMATION", toStatus: "CANCELLED", guestConfirmed: false });
});

test("removing the final line cancels the draft instead of failing closed", async () => {
  const { db, tx } = fakeFirestore();
  const order = {
    status: "DRAFT",
    items: [{ lineId: "line-1", menuItemId: "burger-a", name: "Burger", quantity: 1, unitPrice: 68, modifiers: [], lineTotal: 68 }],
    guestNotes: "",
  };
  const ctx = { ...context(), orderDraft: order };
  const state = await resolveAgentActionsInTransaction(tx, db, ctx, [{ type: "REMOVE_ITEM", lineId: "line-1" }], liveOrder(order));
  assert.equal(state.items.length, 0);
  assert.equal(state.orderTouched, true);
  assert.deepEqual(state.orderTransition, { fromStatus: "DRAFT", toStatus: "CANCELLED", guestConfirmed: false });
});

test("editing a pending-confirmation order invalidates the prior confirmation snapshot", async () => {
  const { db, tx } = fakeFirestore();
  const order = {
    status: "PENDING_CONFIRMATION",
    items: [{ lineId: "line-1", menuItemId: "burger-a", name: "Burger", quantity: 1, unitPrice: 68, modifiers: [], lineTotal: 68 }],
    guestNotes: "",
  };
  const ctx = { ...context(), orderDraft: order };
  const state = await resolveAgentActionsInTransaction(tx, db, ctx, [{ type: "UPDATE_QUANTITY", lineId: "line-1", quantity: 2 }], liveOrder(order));
  assert.equal(state.items[0].quantity, 2);
  assert.equal(state.subtotal, 136);
  assert.deepEqual(state.orderTransition, { fromStatus: "PENDING_CONFIRMATION", toStatus: "DRAFT", guestConfirmed: false });
});

test("same-turn stage then confirm moves a draft straight to confirmed", async () => {
  const { db, tx } = fakeFirestore();
  const order = {
    status: "DRAFT",
    items: [{ lineId: "line-1", menuItemId: "burger-a", name: "Burger", quantity: 1, unitPrice: 68, modifiers: [], lineTotal: 68 }],
    guestNotes: "",
  };
  const ctx = { ...context(), orderDraft: order };
  const state = await resolveAgentActionsInTransaction(tx, db, ctx, [
    { type: "REQUEST_ORDER_CONFIRMATION" },
    { type: "CONFIRM_ORDER", authorizationMessageId: "g1" },
  ], liveOrder(order));
  assert.deepEqual(state.orderTransition, { fromStatus: "DRAFT", toStatus: "CONFIRMED", guestConfirmed: true });
});
