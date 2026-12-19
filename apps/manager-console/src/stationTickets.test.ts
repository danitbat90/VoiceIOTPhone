import { describe, expect, it } from "vitest";
import { buildStationTickets, readyTables, type StationTask } from "./stationTickets";

const now = 1_000_000;

function task(overrides: Partial<StationTask> & Pick<StationTask, "id">): StationTask {
  return {
    status: "PENDING",
    tableSessionId: "s1",
    tableLabel: "7",
    course: "main",
    nameSnapshot: "סטייק",
    quantity: 1,
    createdAtSeconds: now - 60,
    ...overrides,
  };
}

describe("kitchen and bar tickets", () => {
  it("groups food by table and course and leaves drinks off the kitchen", () => {
    const tickets = buildStationTickets([
      task({ id: "steak", course: "main", createdAtSeconds: now - 15 * 60 }),
      task({ id: "salt", course: "main", notes: "no salt", createdAtSeconds: now - 30 }),
      task({ id: "shak", tableSessionId: "s2", tableLabel: "12", course: "starter", nameSnapshot: "שקשוקה", allergyFlag: true, guestAllergens: ["gluten", "egg"], guestDisplayName: "Dana", approvedByName: "Noa", createdAtSeconds: now - 10 * 60 }),
      task({ id: "held", status: "HELD", course: "main", allergyFlag: true, guestAllergens: ["fish"] }),
      task({ id: "beer", course: "drink", preparationStationNameSnapshot: "Bar", nameSnapshot: "בירה" }),
      task({ id: "ready", status: "READY", course: "main", nameSnapshot: "חומוס" }),
    ], "kitchen", now);
    expect(tickets.map((ticket) => ticket.id)).toEqual(["s1:main", "s2:starter"]);
    expect(tickets[0].tone).toBe("red");
    expect(tickets[0].items.map((item) => item.taskId)).toEqual(["steak", "salt"]);
    expect(tickets[0].items.map((item) => item.name)).toEqual(["סטייק", "סטייק"]);
    expect(tickets[0].items[1].notes).toBe("no salt");
    expect(tickets[1].tone).toBe("orange");
    expect(tickets[1].allergy).toBe(true);
    expect(tickets[1].items[0]?.guestAllergens).toEqual(["gluten", "egg"]);
    expect(tickets.flatMap((ticket) => ticket.items).some((item) => item.taskId === "held")).toBe(false);
    expect(tickets[1].items[0].guestName).toBe("Dana");
    expect(tickets[1].items[0].approvedByName).toBe("Noa");
    expect(readyTables([task({ id: "ready", status: "READY", priorStatus: "PENDING" })], "kitchen")).toMatchObject([
      { heading: "main", tableLabel: "7", tasks: [{ taskId: "ready", priorStatus: "PENDING" }] },
    ]);
  });

  it("groups bar drinks by the original timing and uses the bar timer", () => {
    const tickets = buildStationTickets([
      task({ id: "now", course: "drink", serviceTiming: "NOW", preparationStationNameSnapshot: "Bar", createdAtSeconds: now - 3 * 60 }),
      task({ id: "wine", course: "drink", serviceTiming: "NOW", preparationStationNameSnapshot: "Bar", createdAtSeconds: now - 30 }),
      task({ id: "later", course: "drink", serviceTiming: "WITH_MAINS", preparationStationNameSnapshot: "Bar", tableLabel: "7", createdAtSeconds: now - 7 * 60 }),
      task({ id: "held-drink", status: "HELD", course: "drink", serviceTiming: "WITH_STARTERS", preparationStationNameSnapshot: "Bar" }),
      task({ id: "steak", course: "main", preparationStationNameSnapshot: "Grill" }),
    ], "bar", now);
    expect(tickets.map((ticket) => ticket.heading)).toEqual(["WITH_MAINS", "NOW"]);
    expect(tickets[0].tone).toBe("red");
    expect(tickets[1].tone).toBe("normal");
    expect(tickets[1].items.map((item) => item.taskId)).toEqual(["now", "wine"]);
    expect(readyTables([
      task({ id: "food", status: "READY", course: "main" }),
      task({ id: "cola", status: "READY", course: "drink", preparationStationNameSnapshot: "Bar", priorStatus: "IN_PROGRESS" }),
    ], "bar")).toMatchObject([
      { heading: "NOW", tableLabel: "7", tasks: [{ taskId: "cola", priorStatus: "IN_PROGRESS" }] },
    ]);
  });

  it("recalls only a single ready tap, including prior states, not earlier rounds or courses", () => {
    const ready = { status: "READY", orderId: "round", readyBatchId: "a" };
    const groups = readyTables([
      task({ ...ready, id: "one" }),
      task({ ...ready, id: "extra", priorStatus: "IN_PROGRESS" }),
      task({ ...ready, id: "two", readyBatchId: "b" }),
      task({ ...ready, id: "three", course: "starter" }),
      task({ id: "four", status: "READY", orderId: "another" }),
    ], "kitchen");
    expect(new Set(groups.map((entry) => entry.id)).size).toBe(4);
    expect(groups.map((entry) => entry.tasks.map((item) => item.taskId))).toEqual([["one", "extra"], ["two"], ["three"], ["four"]]);
    expect(groups[0].tasks[1].priorStatus).toBe("IN_PROGRESS");
  });

  it("starts urgency at release and excludes pending or rejected approvals", () => {
    const tickets = buildStationTickets([
      task({ id: "pending", approvalPending: true }),
      task({ id: "rejected", approvalRejected: true }),
      task({ id: "released", eligibleAtSeconds: now - 30, createdAtSeconds: now - 3600 }),
    ], "kitchen", now);
    expect(tickets).toMatchObject([{ ageSeconds: 30, tone: "normal", items: [{ taskId: "released" }] }]);
  });

  it("shows the source table on moved tickets and pins stored remakes", () => {
    const tickets = buildStationTickets([
      task({ id: "late", createdAtSeconds: now - 20 * 60 }),
      task({
        id: "moved", tableSessionId: "s2", tableLabel: "12", createdAtSeconds: now - 40,
        movedFromTableId: "table-4", movedFromTableLabel: "4",
      }),
      task({
        id: "again", tableSessionId: "s3", tableLabel: "3", createdAtSeconds: now - 10,
        remakeFlag: true, remakeReason: "cold",
      }),
    ], "kitchen", now);
    expect(tickets.map((ticket) => ticket.tableLabel)).toEqual(["3", "7", "12"]);
    expect(tickets[0]).toMatchObject({ remake: true, remakeReason: "cold" });
    expect(tickets[2]).toMatchObject({ movedFromTableId: "table-4", movedFromTableLabel: "4" });
    expect(readyTables([
      task({ id: "ready", status: "READY", movedFromTableLabel: "4", remakeFlag: true }),
    ], "kitchen")[0]).toMatchObject({ movedFromTableLabel: "4", remake: true });
  });

  it("keeps held, cancelled and misrouted lines off the actionable board", () => {
    const tickets = buildStationTickets([
      task({ id: "held", status: "HELD", allergyFlag: true, guestAllergens: ["fish"] }),
      task({ id: "cancelled", status: "CANCELLED" }),
      task({ id: "served", status: "SERVED" }),
      task({ id: "drink-on-grill", course: "drink", isDrink: true, preparationStationNameSnapshot: "Grill", nameSnapshot: "בירה" }),
      task({ id: "steak-on-bar", course: "main", isDrink: false, preparationStationNameSnapshot: "Bar", nameSnapshot: "סטייק" }),
      task({ id: "open", nameSnapshot: "חומוס" }),
    ], "kitchen", now);
    expect(tickets.flatMap((ticket) => ticket.items.map((item) => item.taskId))).toEqual(["open"]);
    expect(buildStationTickets([
      task({ id: "held-drink", status: "HELD", course: "drink", serviceTiming: "NOW", preparationStationNameSnapshot: "Bar" }),
      task({ id: "gated", status: "PENDING", course: "drink", serviceTiming: "WITH_MAINS", releaseAt: "WITH_MAINS", preparationStationNameSnapshot: "Bar" }),
      task({ id: "food-on-bar", course: "main", isDrink: false, preparationStationNameSnapshot: "Bar" }),
      task({ id: "cola", course: "drink", serviceTiming: "NOW", preparationStationNameSnapshot: "Bar", nameSnapshot: "קולה" }),
    ], "bar", now).flatMap((ticket) => ticket.items.map((item) => item.taskId))).toEqual(["cola"]);
  });

  it("pins remakes and keeps approved allergy identity on the ticket", () => {
    const tickets = buildStationTickets([
      task({ id: "late", createdAtSeconds: now - 20 * 60 }),
      task({
        id: "allergy", tableSessionId: "s2", tableLabel: "12", allergyFlag: true, guestDisplayName: "Dana",
        approvedByName: "Noa", guestAllergens: ["egg"], createdAtSeconds: now - 30,
      }),
      task({
        id: "again", tableSessionId: "s3", tableLabel: "3", remakeFlag: true, remakeReason: "cold",
        createdAtSeconds: now - 5,
      }),
    ], "kitchen", now);
    expect(tickets.map((ticket) => ticket.tableLabel)).toEqual(["3", "7", "12"]);
    expect(tickets[0]).toMatchObject({ remake: true, remakeReason: "cold" });
    expect(tickets[2]).toMatchObject({
      allergy: true,
      items: [{ guestName: "Dana", approvedByName: "Noa", guestAllergens: ["egg"] }],
    });
  });

  it("groups bar drinks by table and original timing after release and reconnect", () => {
    const released = [
      task({
        id: "mains-wine", course: "drink", serviceTiming: "WITH_MAINS", originalTiming: "WITH_MAINS",
        releaseAt: "NOW", preparationStationNameSnapshot: "Bar", createdAtSeconds: now - 90,
      }),
      task({
        id: "later-wine", course: "drink", serviceTiming: "WITH_MAINS", originalTiming: "WITH_MAINS",
        releaseAt: "NOW", preparationStationNameSnapshot: "Bar", orderId: "round-2", createdAtSeconds: now - 20,
      }),
      task({
        id: "starters-beer", tableSessionId: "s2", tableLabel: "12", course: "drink",
        serviceTiming: "WITH_STARTERS", releaseAt: "NOW", preparationStationNameSnapshot: "Bar",
      }),
      task({
        id: "now-cola", course: "drink", serviceTiming: "NOW", releaseAt: "NOW",
        preparationStationNameSnapshot: "Bar",
      }),
    ];
    const tickets = buildStationTickets(released, "bar", now);
    expect(tickets.map((ticket) => `${ticket.tableLabel}:${ticket.heading}`)).toEqual([
      "7:WITH_MAINS", "12:WITH_STARTERS", "7:NOW",
    ]);
    expect(tickets[0].items.map((item) => item.taskId)).toEqual(["mains-wine", "later-wine"]);
    expect(readyTables(released.map((item) => ({ ...item, status: "READY", priorStatus: "PENDING" })), "bar")
      .map((table) => table.heading).sort()).toEqual(["NOW", "WITH_MAINS", "WITH_STARTERS"]);
  });
});
