import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { courseState, linkDrink, reconcileLinkedDrinks, releaseReadyDrinks } from "./drinkCourseLink.js";

const guest = "guest-a";
const other = "guest-b";

function order(id, participantId, extra = {}) {
  return { id, participantAuthUid: participantId, status: "SUBMITTED", submittedAt: { toMillis: () => extra.at ?? 1 }, ...extra };
}

function food(id, orderId, course, status, extra = {}) {
  return {
    id, orderId, course, status, primaryComponent: true, isDrink: false, ref: { id }, ...extra,
  };
}

function drink(id, extra = {}) {
  return {
    id,
    orderId: extra.orderId ?? "drink-order",
    course: "drink",
    isDrink: true,
    status: extra.status ?? "HELD",
    originalTiming: extra.originalTiming ?? extra.serviceTiming ?? "WITH_MAINS",
    serviceTiming: extra.serviceTiming ?? "WITH_MAINS",
    releaseAt: extra.releaseAt ?? extra.serviceTiming ?? "WITH_MAINS",
    serviceOrderId: extra.serviceOrderId ?? "round-1",
    serviceCourse: extra.serviceCourse ?? "main",
    serviceParticipantId: extra.serviceParticipantId ?? guest,
    approvalPending: extra.approvalPending === true,
    orderComponentId: extra.orderComponentId ?? "wine",
    ref: { id },
    ...extra,
  };
}

function txSpy() {
  const writes = [];
  return {
    writes,
    update(ref, data) { writes.push({ id: ref.id, data }); },
    delete() {},
  };
}

describe("drink course linkage", () => {
  it("stores original timing and links later-round drinks to that guest's active course", () => {
    const orders = [order("round-1", guest, { at: 10 }), order("other-main", other, { at: 20 })];
    const tasks = [
      food("steak", "round-1", "main", "PENDING"),
      food("other-steak", "other-main", "main", "PENDING"),
    ];
    const linked = linkDrink("WITH_MAINS", guest, "later-drinks", [{ course: "drink" }], orders, tasks);
    assert.deepEqual(linked, {
      originalTiming: "WITH_MAINS",
      serviceTiming: "WITH_MAINS",
      serviceOrderId: "round-1",
      serviceCourse: "main",
      serviceParticipantId: guest,
      releaseAt: "WITH_MAINS",
    });
    assert.equal(linkDrink("NOW", guest, "now-drinks", [{ course: "drink" }], orders, tasks).originalTiming, "NOW");
  });

  it("links a mixed round to the same order and a split round only when the food order id is known", () => {
    const mixed = linkDrink("WITH_STARTERS", guest, "round-2", [
      { course: "starter" }, { course: "drink" },
    ], [], []);
    assert.equal(mixed.serviceOrderId, "round-2");
    assert.equal(mixed.releaseAt, "WITH_STARTERS");
    assert.throws(() => linkDrink("WITH_MAINS", guest, "drink-order", [{ course: "drink" }], [], [], undefined, {
      lines: [{ course: "main" }, { course: "drink" }],
    }), { code: "failed-precondition" });
    const split = linkDrink("WITH_MAINS", guest, "drink-order", [{ course: "drink" }], [], [], undefined, {
      lines: [{ course: "main" }, { course: "drink" }],
      foodOrderId: "food-order",
    });
    assert.equal(split.serviceOrderId, "food-order");
    assert.equal(split.originalTiming, "WITH_MAINS");
  });

  it("rejects another guest, a stale course, and a completed course instead of becoming Now", () => {
    const orders = [order("round-1", guest), order("served", guest, { at: 2 })];
    const tasks = [
      food("steak", "round-1", "main", "PENDING"),
      food("old", "served", "main", "SERVED"),
    ];
    assert.throws(() => linkDrink("WITH_MAINS", guest, "later", [{ course: "drink" }], orders, tasks, "other-main"), {
      code: "failed-precondition",
    });
    assert.throws(() => linkDrink("WITH_MAINS", other, "later", [{ course: "drink" }], orders, tasks, "round-1"), {
      code: "failed-precondition",
    });
    assert.throws(() => linkDrink("WITH_MAINS", guest, "later", [{ course: "drink" }], orders, tasks, "served"), {
      code: "failed-precondition",
    });
    assert.throws(() => linkDrink("WITH_STARTERS", guest, "later", [{ course: "drink" }], orders, tasks), {
      code: "failed-precondition",
    });
  });

  it("releases only drinks linked to that guest and course, and keeps original timing", () => {
    const visit = {
      orders: [order("round-1", guest), order("drink-order", guest), order("other-drink", other)],
      tasks: [
        food("steak", "round-1", "main", "READY"),
        food("side", "round-1", "main", "READY", { primaryComponent: false }),
        drink("wine"),
        drink("other-wine", { orderId: "other-drink", serviceParticipantId: other, serviceOrderId: "round-1" }),
        drink("starter-soda", {
          originalTiming: "WITH_STARTERS", serviceTiming: "WITH_STARTERS", releaseAt: "WITH_STARTERS",
          serviceCourse: "starter", serviceOrderId: "round-1",
        }),
        drink("held-approval", { approvalPending: true }),
      ],
    };
    const tx = txSpy();
    const released = releaseReadyDrinks(tx, visit, visit.tasks[0], "ts");
    assert.deepEqual(released, ["wine", "held-approval"]);
    assert.equal(visit.tasks.find((task) => task.id === "wine").status, "PENDING");
    assert.equal(visit.tasks.find((task) => task.id === "wine").serviceTiming, "WITH_MAINS");
    assert.equal(visit.tasks.find((task) => task.id === "wine").originalTiming, "WITH_MAINS");
    assert.equal(visit.tasks.find((task) => task.id === "wine").releaseAt, "NOW");
    assert.equal(visit.tasks.find((task) => task.id === "held-approval").status, "HELD");
    assert.equal(visit.tasks.find((task) => task.id === "other-wine").status, "HELD");
    assert.equal(visit.tasks.find((task) => task.id === "starter-soda").status, "HELD");
    assert.equal(tx.writes[0].data.serviceTiming, "WITH_MAINS");
  });

  it("does not release a drink when another guest or another round becomes ready", () => {
    const visit = {
      orders: [order("round-1", guest), order("round-2", guest), order("other-main", other), order("drink-order", guest)],
      tasks: [
        food("steak", "round-1", "main", "PENDING"),
        food("later-steak", "round-2", "main", "READY"),
        food("other-steak", "other-main", "main", "READY"),
        drink("wine"),
      ],
    };
    const tx = txSpy();
    assert.deepEqual(releaseReadyDrinks(tx, visit, visit.tasks[1], "ts"), []);
    assert.deepEqual(releaseReadyDrinks(tx, visit, visit.tasks[2], "ts"), []);
    assert.equal(visit.tasks[3].status, "HELD");
    assert.equal(courseState(visit.tasks, "round-1", "main").ready, false);
  });

  it("does not retarget a cancelled course drink to Now", () => {
    const visit = {
      orders: [{
        ...order("drink-order", guest),
        lines: [{ lineId: "wine", quantity: 1, modifiers: [] }],
      }, order("round-1", guest)],
      tasks: [
        food("steak", "round-1", "main", "CANCELLED"),
        drink("wine", { status: "PENDING", releaseAt: "NOW" }),
      ],
      sessionRef: { firestore: { collection: () => ({ doc: () => ({}) }) } },
    };
    const tx = txSpy();
    const result = reconcileLinkedDrinks(tx, visit, visit.tasks[0], true);
    assert.deepEqual(result.changed, ["wine"]);
    assert.equal(visit.tasks[1].status, "CANCELLED");
    assert.equal(visit.tasks[1].serviceTiming, "WITH_MAINS");
    assert.equal(visit.tasks[1].releaseAt, "WITH_MAINS");
  });
});
