import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { StationLine } from "./StationLine";
import { readTask } from "./usePreparationFeed";
import { buildStationTickets } from "./stationTickets";
import { buildRunnerJobs } from "./runnerJobs";

it("keeps distinct diner disclosures, approvers, notes and option parents through pickup", () => {
  const base = { tableSessionId: "s", orderId: "one", course: "main", quantity: 1, status: "PENDING", allergyFlag: true };
  const dana = { ...base, guestDisplayName: "Dana", allergyText: "cumin", approvedByName: "Lee", notes: "בלי מלח", noteTranslations: { en: "No salt" } };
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
  expect(text[0]).toMatch(/Dana.*unverified.*cumin.*Lee/);
  expect(text[0]).not.toContain("Alex");
  expect(text[1]).toMatch(/Alex.*Egg.*Sam.*Original note: חם/);
  expect(text[1]).not.toContain("cumin");
  expect(text[2]).toMatch(/Option חומוס.*טחינה.*Dana.*cumin/);
});
