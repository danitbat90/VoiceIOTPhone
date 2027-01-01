import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildRunnerJobs, isDrinkPickup, nextRecalledPickups, preparationItems, recentRunnerPickups, runnerTone, type PickupJob } from "./runnerJobs";
import { StationLine, StationRemakeBadge } from "./StationLine";
import { readTask } from "./usePreparationFeed";

const now = 1_700_000_000;

describe("runner jobs", () => {
  it("groups ready food and drinks separately and hides tasks that are not ready", () => {
    const jobs = buildRunnerJobs({
      nowSeconds: now,
      requests: [],
      clearing: [],
      tasks: [
        { id: "held", status: "HELD", tableSessionId: "s1", nameSnapshot: "Hidden", createdAtSeconds: now - 10 },
        { id: "cooking", status: "IN_PROGRESS", tableSessionId: "s1", nameSnapshot: "Cooking", createdAtSeconds: now - 10 },
        { id: "hummus", status: "READY", tableSessionId: "s1", tableLabel: "12", nameSnapshot: "Hummus", quantity: 1, course: "starter", createdAtSeconds: now - 60 },
        { id: "soup", status: "READY", tableSessionId: "s1", tableLabel: "12", nameSnapshot: "Soup", quantity: 2, course: "starter", allergyFlag: true, guestAllergens: ["gluten"], guestDisplayName: "Dana", createdAtSeconds: now - 30 },
        { id: "beer", status: "READY", tableSessionId: "s1", tableLabel: "12", nameSnapshot: "Beer", quantity: 1, preparationStationNameSnapshot: "Bar", createdAtSeconds: now - 20 },
      ],
    });
    expect(jobs.map((job) => job.kind)).toEqual(["food", "drinks"]);
    const food = jobs[0];
    expect(food.kind).toBe("food");
    if (food.kind !== "food") return;
    expect(food.items.map((item) => item.name)).toEqual(["Hummus", "Soup"]);
    expect(food.allergy).toBe(true);
    expect(food.items[1]?.guestName).toBe("Dana");
    expect(food.items[1]?.guestAllergens).toEqual(["gluten"]);
    expect(isDrinkPickup({ preparationStationNameSnapshot: "בר" })).toBe(true);
    expect(isDrinkPickup({ preparationStationNameSnapshot: "Bar 1" })).toBe(true);
    expect(isDrinkPickup({ course: "drink", preparationStationNameSnapshot: "Kitchen" })).toBe(true);
    expect(isDrinkPickup({ course: "main", preparationStationNameSnapshot: "Kitchen" })).toBe(false);
    expect(isDrinkPickup({ course: "main", preparationStationNameSnapshot: "Barbecue" })).toBe(false);
    expect(isDrinkPickup({ course: "main", preparationStationNameSnapshot: "ברביקיו" })).toBe(false);
  });

  it("puts older red jobs ahead of new ones and keeps an unpaid clearing table visible", () => {
    expect(runnerTone(119)).toBe("normal");
    expect(runnerTone(120)).toBe("orange");
    expect(runnerTone(300)).toBe("red");
    const jobs = buildRunnerJobs({
      nowSeconds: now,
      tasks: [
        { id: "new", status: "READY", tableSessionId: "s-new", tableLabel: "1", nameSnapshot: "Salad", course: "starter", createdAtSeconds: now - 30 },
        { id: "late", status: "READY", tableSessionId: "s-late", tableLabel: "4", nameSnapshot: "Steak", course: "main", createdAtSeconds: now - 400 },
      ],
      requests: [{ id: "req", sessionId: "s-req", tableLabel: "9", kind: "STAFF", requestedAtMs: (now - 180) * 1000 }],
      cash: [{ intentId: "cash-1", sessionId: "s-cash", tableLabel: "12", guestName: "Mia", billAmountMinor: 11000, createdAtMs: (now - 180) * 1000 }],
      clearing: [{ id: "table-9", label: "9", clearingOutstandingMinor: 11000 }],
    });
    expect(jobs.map((job) => job.kind === "food" ? `food:${job.sessionId}` : job.id)).toEqual(["food:s-late", "clearing:table-9", "cash:s-cash:cash-1", "service:s-req:req", "food:s-new"]);
    const cash = jobs.find((job) => job.kind === "cash");
    expect(cash?.kind).toBe("cash");
    if (cash?.kind === "cash") {
      expect(cash.guestName).toBe("Mia");
      expect(cash.billAmountMinor).toBe(11000);
    }
    const clearing = jobs[1];
    expect(clearing?.kind).toBe("clearing");
    if (clearing?.kind === "clearing") expect(clearing.outstandingMinor).toBe(11000);
  });

  it("keeps only recently served pickups on the done strip", () => {
    const done = recentRunnerPickups([
      { id: "fresh", status: "SERVED", tableSessionId: "s1", tableLabel: "3", nameSnapshot: "Hummus", course: "starter", servedAtSeconds: now - 60 },
      { id: "old", status: "SERVED", tableSessionId: "s2", tableLabel: "8", nameSnapshot: "Old", course: "main", servedAtSeconds: now - 20 * 60 },
      { id: "ready", status: "READY", tableSessionId: "s3", nameSnapshot: "Still ready", course: "main", servedAtSeconds: now - 10 },
    ], now);
    expect(done).toHaveLength(1);
    expect(done[0]?.items[0]?.name).toBe("Hummus");
  });

  it("times from pickup eligibility, keeping rounds and exact served batches distinct", () => {
    const base = { tableSessionId: "s", status: "READY", createdAtSeconds: now - 800, readyAtSeconds: now - 3, orderId: "one" };
    const tasks = [{ ...base, id: "a" }, { ...base, id: "b", orderId: "two" }, { ...base, id: "c", course: "starter" }];
    const jobs = buildRunnerJobs({ nowSeconds: now, tasks, requests: [], clearing: [] });
    expect(jobs).toHaveLength(3);
    expect(jobs.every((job) => job.ageSeconds === 3 && job.tone === "normal")).toBe(true);
    const served = tasks.map((task) => ({ ...task, orderId: "one", status: "SERVED", servedAtSeconds: now, servedBatchId: task.id }));
    expect(recentRunnerPickups(served, now).map((job) => job.items.map((item) => item.taskId))).toEqual([["a"], ["b"], ["c"]]);
  });

  it("keeps red jobs above a newer remake and preserves moved-from labels", () => {
    const jobs = buildRunnerJobs({
      nowSeconds: now,
      requests: [],
      clearing: [],
      tasks: [
        { id: "late", status: "READY", tableSessionId: "s-late", tableLabel: "4", nameSnapshot: "Steak", course: "main", readyAtSeconds: now - 400 },
        { id: "moved", status: "READY", tableSessionId: "s-moved", tableLabel: "12", nameSnapshot: "Soup", course: "starter", readyAtSeconds: now - 20, movedFromTableId: "t4", movedFromTableLabel: "4" },
        { id: "again", status: "READY", tableSessionId: "s-remake", tableLabel: "8", nameSnapshot: "Fish", course: "main", readyAtSeconds: now - 5, remakeFlag: true, remakeReason: "wrong dish" },
      ],
    });
    expect(jobs.map((job) => job.kind === "food" || job.kind === "drinks" ? job.tableLabel : job.id)).toEqual(["4", "8", "12"]);
    const remake = jobs[1];
    const moved = jobs[2];
    expect(remake.kind === "food" && remake.remake && remake.remakeReason).toBe("wrong dish");
    expect(moved.kind === "food" && moved.movedFromTableLabel).toBe("4");
    expect(moved.kind === "food" && moved.movedFromTableId).toBe("t4");
  });

  it("uses recorded timing and carries cash coverage and service guest identity", () => {
    const jobs = buildRunnerJobs({
      nowSeconds: now,
      tasks: [{ id: "drink", status: "READY", tableSessionId: "s", course: "drink", isDrink: true,
        serviceTiming: "NOW", originalTiming: "WITH_MAINS", readyAtSeconds: now - 2 }],
      cash: [{ intentId: "i", sessionId: "s", tableLabel: "8", guestName: "Yossi", coveredGuestNames: ["Mia", "Dana"],
        billAmountMinor: 11000, createdAtMs: (now - 3) * 1000 }],
      requests: [{ id: "req", sessionId: "s", tableLabel: "8", kind: "WATER", guestName: "Mia", requestedAtMs: (now - 4) * 1000 }],
      clearing: [{ id: "t", label: "8", clearingSessionId: "closed", clearingOutstandingMinor: 0, clearingSinceMs: (now - 300) * 1000 }],
    });
    expect(jobs[0]).toMatchObject({ kind: "clearing", ageSeconds: 300, tone: "red" });
    expect(jobs.find((job) => job.kind === "drinks")).toMatchObject({ heading: "WITH_MAINS" });
    expect(jobs.find((job) => job.kind === "cash")).toMatchObject({ guestName: "Yossi", coveredGuestNames: ["Mia", "Dana"] });
    expect(jobs.find((job) => job.kind === "service")).toMatchObject({ guestName: "Mia" });
  });

  it("IMP-59 restores the original recalled batch on reload without duplicating a live recall", () => {
    const tasks = ["first", "second"].map((id, index) => readTask(id, {
      tableSessionId: "s1", orderId: id, preparationStationId: "grill", course: "main",
      status: index ? "PENDING" : "IN_PROGRESS", lastCardAction: "UNDO_READY", lastCardSource: "batch-1",
      nameSnapshot: id, quantity: 1, createdAt: { seconds: now - 100 },
    }, "Grill"));
    const input = { previousReady: [], currentReady: [], previousRecalled: [], tasks, nowSeconds: now };
    const reloaded = nextRecalledPickups(input);
    expect(reloaded).toHaveLength(1);
    expect(reloaded[0]).toMatchObject({ recalled: true, batchId: "batch-1" });
    expect(reloaded[0].items.map(item => item.taskId)).toEqual(["first", "second"]);
    const previousReady = [{ ...reloaded[0], id: reloaded[0].id.replace("recalled:", ""), recalled: false }];
    expect(nextRecalledPickups({ ...input, previousReady })).toEqual(reloaded);
    expect(nextRecalledPickups({ ...input, tasks: tasks.map(task => ({ ...task, status: "READY", lastCardAction: "READY" })) })).toEqual([]);
  });

  it("keeps a kitchen undo visible as Recalled until the pickup is ready again", () => {
    const ready = buildRunnerJobs({
      nowSeconds: now,
      requests: [],
      clearing: [],
      tasks: [{ id: "soup", status: "READY", tableSessionId: "s1", tableLabel: "5", nameSnapshot: "Soup", quantity: 1, course: "starter", readyAtSeconds: now - 20, guestDisplayName: "Dana" }],
    }).filter((job): job is Extract<typeof job, { kind: "food" | "drinks" }> => job.kind === "food" || job.kind === "drinks");
    const recalled = nextRecalledPickups({
      previousReady: ready,
      currentReady: [],
      previousRecalled: [],
      nowSeconds: now,
      tasks: [{ id: "soup", status: "PENDING", tableSessionId: "s1", tableLabel: "5", nameSnapshot: "Soup", quantity: 1, course: "starter" }],
    });
    expect(recalled).toHaveLength(1);
    expect(recalled[0]?.recalled).toBe(true);
    expect(recalled[0]?.items[0]?.guestName).toBe("Dana");
    expect(nextRecalledPickups({
      previousReady: [],
      currentReady: ready,
      previousRecalled: recalled,
      nowSeconds: now,
      tasks: [{ id: "soup", status: "READY", tableSessionId: "s1", tableLabel: "5", nameSnapshot: "Soup", quantity: 1, course: "starter", readyAtSeconds: now }],
    })).toEqual([]);
  });
});

describe("runner remake pickups", () => {
  const stored = (id: string, data: Record<string, unknown>, drink = false) => readTask(id, {
    tableSessionId: "s1", tableLabel: "7", orderId: "round-1", status: "READY", quantity: 2,
    course: drink ? "drink" : "main", isDrink: drink, serviceTiming: "NOW", releaseAt: "NOW",
    preparationStationId: drink ? "bar" : "grill", preparationStationNameSnapshot: drink ? "Bar" : "Grill",
    guestDisplayName: "Dana", readyAt: { seconds: now - 30 }, ...data,
  }, "");
  const remade = (remakeId = "Rk7mQ2xP") => ({
    remake: true, pinned: true, remakeId, remakeReason: "cold", readyAt: { seconds: now - 5 },
    allergyFlag: true, guestAllergens: ["sesame"], allergyText: "sesame oil", approvedByName: "Noa",
  });
  const fixture = (drink = false) => [
    stored("orig", { orderComponentId: "line-1", nameSnapshot: "Sea bass" }, drink),
    stored("orig-opt", { orderComponentId: "line-1:sauce", nameSnapshot: "Sauce", parentNameSnapshot: "Sea bass" }, drink),
    stored("other", { orderComponentId: "line-2", nameSnapshot: "Soup" }, drink),
    stored("re-opt", { ...remade(), orderComponentId: "line-1:sauce:remake:Rk7mQ2xP", nameSnapshot: "Sauce", parentNameSnapshot: "Sea bass" }, drink),
    stored("re", { ...remade(), orderComponentId: "line-1:remake:Rk7mQ2xP", nameSnapshot: "Sea bass", hasAllergyDisclosure: true }, drink),
    stored("re-opt2", { ...remade(), orderComponentId: "line-1:cheese:remake:Rk7mQ2xP", nameSnapshot: "Cheese" }, drink),
  ];
  const pickups = (tasks: ReturnType<typeof stored>[]) =>
    buildRunnerJobs({ tasks, requests: [], clearing: [], nowSeconds: now }) as PickupJob[];

  it("IMP-38 reads remake component IDs as a dish with its options", () => {
    const items = preparationItems(fixture().filter((task) => task.remakeFlag));
    expect(items.map((item) => [item.taskId, item.modifier, item.nested === true, item.quantity])).toEqual([
      ["re", false, false, 2], ["re-opt", true, true, 2], ["re-opt2", true, true, 2],
    ]);
    expect(items[0].parentName).toBeUndefined();
    expect(items[2].parentName).toBe("Sea bass");
    const [alone] = preparationItems([fixture()[3]]);
    expect(alone).toMatchObject({ modifier: true, parentName: "Sea bass" });
    expect(alone.nested).toBeUndefined();
  });

  it.each([false, true])("IMP-38 gives a remake its own prioritized pickup (drink: %s)", (drink) => {
    const [remake, ordinary, ...rest] = pickups(fixture(drink));
    expect(rest).toEqual([]);
    expect(remake).toMatchObject({ kind: drink ? "drinks" : "food", remake: true, remakeReason: "cold", allergy: true });
    expect(remake.items.map((item) => item.taskId)).toEqual(["re", "re-opt", "re-opt2"]);
    expect(remake.items[0]).toMatchObject({ guestName: "Dana", allergyText: "sesame oil", approvedByName: "Noa", guestAllergens: ["sesame"] });
    expect(ordinary.remake).toBe(false);
    expect(ordinary.items.map((item) => [item.taskId, item.modifier])).toEqual([["orig", false], ["orig-opt", true], ["other", false]]);
    expect(ordinary.items[1]).toMatchObject({ parentName: "Sea bass" });
    expect(ordinary.items[1].nested).toBeUndefined();
  });

  it("IMP-38 separates distinct remakes and keeps served remake batches apart", () => {
    const second = stored("re2", { ...remade("Zz9"), orderComponentId: "line-2:remake:Zz9", nameSnapshot: "Soup" });
    expect(pickups([...fixture(), second]).map((job) => job.remake)).toEqual([true, true, false]);
    const served = fixture().map((task) => ({ ...task, status: "SERVED", servedAtSeconds: now - 2, servedBatchId: task.remakeFlag ? "b-re" : "b" }));
    expect(recentRunnerPickups(served, now).map((job) => job.batchId).sort()).toEqual(["b", "b-re"]);
  });

  it("IMP-38 renders the remake icon, reason and nested option", () => {
    const [remake] = pickups(fixture());
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(createElement("div", null,
      createElement(StationRemakeBadge, { locale: "en", remake: remake.remake, remakeReason: remake.remakeReason }),
      ...remake.items.map((item) => createElement(StationLine, { key: item.taskId, item, locale: "en", cardBadge: true }))));
    expect(host.querySelectorAll(".station-remake")).toHaveLength(1);
    expect(host.querySelector(".station-remake-icon")?.textContent).toBe("🔁");
    expect(host.querySelector(".station-remake")?.textContent).toContain("REMAKE · cold");
    const lines = [...host.querySelectorAll(".station-line")];
    expect(lines.map((line) => line.classList.contains("is-nested"))).toEqual([false, true, true]);
    expect(lines[0].textContent).toMatch(/^2× Sea bass.*Dana.*sesame oil.*Noa/);
    expect(lines[1].textContent).toMatch(/^Option: 2× Sauce/);
  });

  it("IMP-57 carries move metadata onto service and cash jobs without changing IDs or priority", () => {
    const moved = { movedFromTableId: "t4", movedFromTableLabel: "4" };
    const input = (move: Partial<typeof moved>) => ({
      nowSeconds: now,
      clearing: [],
      tasks: [{ id: "soup", status: "READY", tableSessionId: "s1", tableLabel: "12", nameSnapshot: "Soup", quantity: 1, course: "main", readyAtSeconds: now - 400 }],
      requests: [
        { id: "svc", sessionId: "s1", tableLabel: "12", kind: "WATER", requestedAtMs: (now - 150) * 1000, ...move },
        { id: "other", sessionId: "s2", tableLabel: "3", kind: "WATER", requestedAtMs: (now - 10) * 1000 },
      ],
      cash: [{ intentId: "cash", sessionId: "s1", tableLabel: "12", billAmountMinor: 2000, createdAtMs: (now - 20) * 1000, ...move }],
    });
    const plain = buildRunnerJobs(input({}));
    const jobs = buildRunnerJobs(input(moved));
    expect(jobs.map((job) => [job.id, job.tone])).toEqual(plain.map((job) => [job.id, job.tone]));
    expect(jobs.map((job) => job.id).slice(1)).toEqual(["service:s1:svc", "cash:s1:cash", "service:s2:other"]);
    for (const id of ["service:s1:svc", "cash:s1:cash"]) {
      expect(jobs.find((job) => job.id === id)).toMatchObject({ tableLabel: "12", ...moved });
      expect(plain.find((job) => job.id === id)).not.toHaveProperty("movedFromTableLabel");
    }
    expect(jobs.find((job) => job.id === "service:s2:other")).not.toHaveProperty("movedFromTableLabel");
    const idOnly = buildRunnerJobs(input({ movedFromTableId: "t4" }));
    expect(idOnly.find((job) => job.id === "cash:s1:cash")).toMatchObject({ movedFromTableLabel: "t4" });
  });
});
