import { describe, expect, it } from "vitest";
import { buildRunnerJobs, isDrinkPickup, nextRecalledPickups, recentRunnerPickups, runnerTone } from "./runnerJobs";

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

  it("keeps moved-from labels and pins stored remake pickups", () => {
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
    expect(jobs.map((job) => job.kind === "food" || job.kind === "drinks" ? job.tableLabel : job.id)).toEqual(["8", "4", "12"]);
    const remake = jobs[0];
    const moved = jobs[2];
    expect(remake.kind === "food" && remake.remake && remake.remakeReason).toBe("wrong dish");
    expect(moved.kind === "food" && moved.movedFromTableLabel).toBe("4");
    expect(moved.kind === "food" && moved.movedFromTableId).toBe("t4");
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
