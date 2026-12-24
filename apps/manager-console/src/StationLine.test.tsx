import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { formatStationAge, StationAge, StationLine, StationMoveBadge, stationDir } from "./StationLine";
import { readTask } from "./usePreparationFeed";
import { buildStationTickets } from "./stationTickets";
import { buildRunnerJobs } from "./runnerJobs";

it("keeps distinct diner disclosures, approvers, notes and option parents through pickup", () => {
  const base = { tableSessionId: "s", orderId: "one", course: "main", quantity: 1, status: "PENDING", allergyFlag: true };
  const dana = { ...base, guestDisplayName: "Dana", allergyText: "cumin", approvedByName: "Lee", notes: "בלי מלח", noteTranslationSource: "בלי מלח", noteTranslations: { en: "No salt" } };
  const tasks = [
    readTask("first", { ...dana, orderComponentId: "dish", nameSnapshot: "חומוס" }, "Kitchen"),
    readTask("second", { ...base, guestDisplayName: "Alex", guestAllergens: ["egg"], approvedByName: "Sam", notes: "חם", nameSnapshot: "מרק" }, "Kitchen"),
    readTask("third", { ...dana, orderComponentId: "dish:extra", nameSnapshot: "טחינה" }, "Kitchen"),
  ];
  const ticket = buildStationTickets(tasks, "kitchen", 500)[0];
  const [pickup] = buildRunnerJobs({ tasks: tasks.map((task) => ({ ...task, status: "READY" })), requests: [], clearing: [], nowSeconds: 500 });
  if (pickup.kind !== "food") throw Error("Expected food pickup");
  expect(pickup.items).toEqual(ticket.items);
  const text = pickup.items.map((item) => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(<StationLine item={item} locale="en" />);
    expect(host.querySelector(".prep-allergy")?.textContent).toContain("ALLERGY");
    return host.textContent;
  });
  expect(text[0]).toContain("חומוס");
  expect(text[0]).toContain("No salt");
  expect(text[0]).toContain("Original note:");
  expect(text[0]).toMatch(/Dana.*unverified.*cumin.*Lee/);
  expect(text[0]).not.toContain("Alex");
  expect(text[1]).toMatch(/Alex.*Egg.*Sam.*Original note: חם/);
  expect(text[1]).not.toContain("cumin");
  expect(text[2]).toMatch(/Option חומוס.*טחינה.*Dana.*cumin/);
});

it("ignores translations from a superseded note and reads the original timing snapshot", () => {
  const task = readTask("task", { notes: "new", noteTranslationSource: "old", noteTranslations: { en: "stale" },
    serviceTiming: "NOW", originalTiming: "WITH_MAINS", serviceOrderId: "round-two" }, "Bar");
  expect(task.noteTranslations).toBeUndefined();
  expect(readTask("legacy", { notes: "new", noteTranslations: { ar: "قديم" } }, "Bar").noteTranslations).toBeUndefined();
  expect(task.originalTiming).toBe("WITH_MAINS");
  expect(task.serviceOrderId).toBe("round-two");
});

it("keeps the Hebrew dish name and displays Arabic notes with the original or a fallback", () => {
  const task = readTask("dish", {
    tableSessionId: "s", orderId: "one", course: "main", quantity: 1, status: "PENDING",
    nameSnapshot: "מרק", notes: "בלי מלח", noteTranslationSource: "בלי מלח",
    noteTranslations: { ar: "بدون ملح" },
  }, "Kitchen");
  const item = buildStationTickets([task], "kitchen", 500)[0].items[0];
  const translated = renderToStaticMarkup(<StationLine item={item} locale="ar" />);
  expect(translated).toContain("מרק");
  expect(translated).toContain("بدون ملح");
  expect(translated).toContain("בלי מלח");
  const fallback = renderToStaticMarkup(<StationLine item={{ ...item, noteTranslations: undefined }} locale="ar" />);
  expect(fallback).toContain("الملاحظة الأصلية");
  expect(fallback).toContain("בלי מלח");
});

it("attributes each allergy line, formats readable timers and names the source table", () => {
  expect(formatStationAge("en", 45)).toBe("45s");
  expect(formatStationAge("en", 125)).toBe("2:05");
  expect(formatStationAge("he", 45)).toContain("45");
  expect(stationDir("he")).toBe("rtl");
  expect(stationDir("ar")).toBe("rtl");
  expect(stationDir("ru")).toBe("ltr");
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<>
    <StationAge locale="en" ageSeconds={45} tone="normal" />
    <StationMoveBadge locale="en" movedFromTableLabel="4" movedFromTableId="table-4" />
    <StationLine locale="he" item={{
      taskId: "soup", version: 1, name: "מרק", quantity: 1, allergy: true, guestName: "Dana",
      guestAllergens: ["egg"], approvedByName: "Noa", notes: "", modifier: false, remake: true, remakeReason: "cold",
    }} />
  </>);
  expect(host.textContent).toContain("45s");
  expect(host.textContent).toContain("Moved from");
  expect(host.textContent).toContain("4");
  expect(host.textContent).toContain("Dana");
  expect(host.textContent).toContain("Noa");
  expect(host.textContent).toContain("הכנה חוזרת");
  expect(host.querySelector(".prep-allergy")?.textContent).toContain("Dana");
});
