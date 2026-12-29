import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildRunnerJobs, type PickupJob } from "./runnerJobs";
import { StationLine, StationRemakeBadge } from "./StationLine";
import { buildStationTickets, readyTables, type StationMode, type StationTask } from "./stationTickets";
import { readTask } from "./usePreparationFeed";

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

describe("station remake tickets", () => {
  const fixture = (mode: StationMode) => {
    const bar = mode === "bar";
    const dish = bar ? "Lemonade" : "Steak";
    const stored = (id: string, data: Record<string, unknown>) => readTask(id, {
      tableSessionId: "s1", tableLabel: "7", orderId: "round-1", status: "PENDING", quantity: 2,
      course: bar ? "drink" : "main", isDrink: bar, serviceTiming: "NOW", releaseAt: "NOW",
      preparationStationId: mode, guestDisplayName: "Dana", createdAt: { seconds: now - 20 * 60 }, ...data,
    }, bar ? "Bar" : "Kitchen");
    const remade = (remakeId: string) => ({
      remake: true, pinned: true, remakeId, remakeReason: "cold", createdAt: { seconds: now - 5 },
      allergyFlag: true, hasAllergyDisclosure: false, guestAllergens: ["sesame"], allergyText: "sesame oil", approvedByName: "Noa",
    });
    return [
      stored("orig", { orderComponentId: "line-1", nameSnapshot: dish }),
      stored("orig-opt", { orderComponentId: "line-1:extra", nameSnapshot: "Extra", parentNameSnapshot: dish }),
      stored("other", { orderComponentId: "line-2", nameSnapshot: "Other" }),
      stored("re-opt", { ...remade("Rk7mQ2xP"), orderComponentId: "line-1:extra:remake:Rk7mQ2xP", nameSnapshot: "Extra", parentNameSnapshot: dish }),
      stored("re", { ...remade("Rk7mQ2xP"), hasAllergyDisclosure: true, orderComponentId: "line-1:remake:Rk7mQ2xP", nameSnapshot: dish }),
    ];
  };

  it.each<StationMode>(["kitchen", "bar"])("IMP-38 shows a remake as its own top-priority %s card", (mode) => {
    const [remake, ordinary, ...rest] = buildStationTickets(fixture(mode), mode, now);
    expect(rest).toEqual([]);
    expect(remake).toMatchObject({ remake: true, remakeReason: "cold", allergy: true, tone: "normal" });
    expect(remake.id).not.toBe(ordinary.id);
    expect(remake.items.map((item) => [item.taskId, item.modifier, item.nested === true, item.quantity])).toEqual([
      ["re", false, false, 2], ["re-opt", true, true, 2],
    ]);
    expect(remake.items[0]).toMatchObject({ guestName: "Dana", allergyText: "sesame oil", approvedByName: "Noa", guestAllergens: ["sesame"] });
    expect(ordinary).toMatchObject({ remake: false, tone: "red" });
    expect(ordinary.items.map((item) => [item.taskId, item.modifier])).toEqual([["orig", false], ["orig-opt", true], ["other", false]]);
  });

  it.each<StationMode>(["kitchen", "bar"])("IMP-38 keeps %s and runner remake cards consistent", (mode) => {
    const [ticket] = buildStationTickets(fixture(mode), mode, now);
    const ready = fixture(mode).map((row) => ({ ...row, status: "READY", readyAtSeconds: now - 5 }));
    const [pickup] = buildRunnerJobs({ tasks: ready, requests: [], clearing: [], nowSeconds: now }) as PickupJob[];
    expect(pickup.remake).toBe(true);
    expect(pickup.items).toEqual(ticket.items);
    expect(readyTables(ready, mode).map((row) => row.remake).sort()).toEqual([false, true]);
  });

  it("IMP-38 keeps two remakes of the same course apart", () => {
    const rows = fixture("kitchen");
    const second = readTask("re2", {
      tableSessionId: "s1", tableLabel: "7", orderId: "round-1", status: "PENDING", quantity: 1, course: "main", isDrink: false,
      preparationStationId: "kitchen", remake: true, remakeId: "Zz9", remakeReason: "wrong",
      orderComponentId: "line-2:remake:Zz9", nameSnapshot: "Other", createdAt: { seconds: now - 3 },
    }, "Kitchen");
    expect(buildStationTickets([...rows, second], "kitchen", now).map((ticket) => ticket.remakeReason)).toEqual(["cold", "wrong", ""]);
  });

  it.each([["en", "REMAKE"], ["he", "הכנה חוזרת"], ["ru", "ПОВТОР"]])("IMP-38 renders the remake indicator in %s", (locale, label) => {
    const [ticket] = buildStationTickets(fixture("kitchen"), "kitchen", now);
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(createElement("div", null,
      createElement(StationRemakeBadge, { locale, remake: ticket.remake, remakeReason: ticket.remakeReason }),
      ...ticket.items.map((item) => createElement(StationLine, { key: item.taskId, item, locale, cardBadge: true }))));
    expect(host.querySelector(".station-remake-icon")).not.toBeNull();
    expect(host.querySelector(".station-remake")?.textContent).toContain(`${label} · cold`);
    expect([...host.querySelectorAll(".station-line")].map((line) => line.classList.contains("is-nested"))).toEqual([false, true]);
  });
});
