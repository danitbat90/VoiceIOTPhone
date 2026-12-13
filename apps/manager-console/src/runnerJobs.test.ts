import { describe, expect, it } from "vitest";
import { buildRunnerJobs, isDrinkPickup, recentRunnerPickups, runnerTone } from "./runnerJobs";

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
    expect(jobs.map((job) => job.id)).toEqual(["food:s-late", "clearing:table-9", "cash:s-cash:cash-1", "service:s-req:req", "food:s-new"]);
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
});
