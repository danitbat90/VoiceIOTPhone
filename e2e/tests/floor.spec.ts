import { expect, test } from "../fixtures";
import { code, diner, line, stationActor, task, visit, open, phone } from "../journey";

test.use({ dishes: ["starter"] });

test("QA-12 guest sees Done after the runner completes water", async ({ gaia }) => {
  await open(gaia);
  const guest = await phone(gaia);
  await guest.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
  await guest.getByRole("button", { name: "Service requests", exact: true }).click();
  await guest.getByRole("button", { name: "Water", exact: true }).click();
  const row = guest.locator(".guest-service-mine li").filter({ hasText: "Water" });
  await expect(row).toContainText("Sent");
  const runner = await gaia.station("runners");
  await runner.locator(".station-list button").filter({ hasText: /Water|מים/ }).click();
  await expect(row).toContainText("Done");
});

test("15 R34 R57 pending service is deduplicated and completion can be recalled", async ({ gaia }) => {
  const { manager, guest, session, sessionId } = await visit(gaia);
  const runner = await stationActor(gaia, manager, "RUNNERS");
  const data = { sessionId, kind: "WATER" };
  await guest.call("requestGuestService", data);
  await guest.call("requestGuestService", data);
  const jobs = await session.collection("serviceRequests").get();
  expect(jobs.size).toBe(1);
  const job = jobs.docs[0];
  expect(job.data()).toMatchObject({ authUid: guest.uid, status: "PENDING", kind: "WATER" });
  const request = { sessionId, requestId: job.id };
  await runner.call("completeTableServiceRequest", request);
  expect((await job.ref.get()).get("status")).toBe("COMPLETED");
  await runner.call("recallTableServiceRequest", request);
  expect((await job.ref.get()).get("status")).toBe("PENDING");
});

test("16 R34 R70 guest cancellation and disabled service create no pending work", async ({ gaia }) => {
  const { guest, sessionId, session } = await visit(gaia);
  const data = { sessionId, kind: "NAPKINS" };
  await guest.call("requestGuestService", data);
  await guest.call("cancelGuestService", data);
  const requests = session.collection("serviceRequests");
  expect((await requests.get()).docs[0].get("status")).toBe("CANCELLED");
  await gaia.restaurant.update({ "serviceButtons.NAPKINS": false });
  await expect(guest.call("requestGuestService", data)).rejects.toMatchObject(code("failed-precondition"));
  expect((await requests.where("status", "==", "PENDING").get()).empty).toBe(true);
});

test("17 R55 Ready creates one pickup; undo recalls it", async ({ gaia }) => {
  const { guest } = await visit(gaia);
  const kitchen = await gaia.station("kitchen");
  const runner = await gaia.station("runners");
  const food = await task(gaia, (await guest.order(["starter"])).orderId);
  const ticket = kitchen.locator(".station-ticket-grid button").filter({ hasText: "חומוס" });
  const pickup = runner.locator(".station-list button").filter({ hasText: "חומוס" });
  await ticket.click();
  await expect(pickup).toHaveCount(1);
  await gaia.capture(runner, "ready-pickup");
  expect((await food.get()).get("status")).toBe("READY");
  await kitchen.getByRole("button", { name: /הקשה לביטול/ }).click();
  await expect(ticket).toBeVisible();
  await expect(pickup).toHaveCount(0);
  expect((await food.get()).get("status")).toBe("PENDING");
});

test("18 R56 R57 Runner serves and corrects pickup without another charge", async ({ gaia }) => {
  const { manager, guest } = await visit(gaia);
  const runner = await stationActor(gaia, manager, "RUNNERS");
  const food = await task(gaia, (await guest.order(["starter"])).orderId);
  await manager.call("advancePreparationTask", { taskId: food.id, status: "READY" });
  for (const status of ["SERVED", "READY", "SERVED"]) {
    await runner.call("advancePreparationTask", { taskId: food.id, status });
    expect((await food.get()).get("status")).toBe(status);
  }
  expect((await guest.bill()).outstandingMinor).toBe(3200);
  expect((await gaia.rows("orders").get()).size).toBe(1);
});

test("29 R51 R74 offline station blocks work then resynchronizes a new ticket", async ({ gaia }) => {
  const { guest } = await visit(gaia);
  const kitchen = await gaia.station("kitchen");
  await expect(kitchen.locator(".station-board")).toBeVisible();
  await kitchen.context().setOffline(true);
  try {
    await expect(kitchen.getByRole("alert")).toContainText(/התחנה מנותקת/);
    await expect(kitchen.locator("[inert] .station-board")).toBeAttached();
    await guest.order(["starter"]);
  } finally {
    await kitchen.context().setOffline(false);
  }
  await expect(kitchen.getByRole("alert")).toHaveCount(0);
  const work = kitchen.locator(".station-ticket-grid button").filter({ hasText: "חומוס" });
  await expect(work).toHaveCount(1);
  await work.click();
  await expect.poll(async () => (await gaia.rows("preparationTasks").where("status", "==", "READY").get()).size).toBe(1);
});

test("30 R48 R51 revoked tablet loses the board and cannot resume on reload", async ({ gaia }) => {
  const manager = await gaia.actor("manager");
  const bar = await gaia.station("bar");
  await expect(bar.locator(".station-board")).toBeVisible();
  const devices = await gaia.rows("stationDevices").get();
  expect(devices.size).toBe(1);
  await manager.call("revokeStationDevice", { deviceId: devices.docs[0].id });
  await expect(bar.locator(".station-board")).toHaveCount(0);
  await bar.reload();
  await expect(bar.getByText(/open a new station link/i)).toBeVisible();
  await expect(bar.locator(".station-board")).toHaveCount(0);
});

test.describe("approvals", () => {
  test.use({ dishes: ["alcohol", "starter"] });
  test("31 R26–28 first alcohol and quantity gates are independent", async ({ gaia }) => {
    const { manager, guest, sessionId } = await visit(gaia);
    const bar = await stationActor(gaia, manager, "BAR");
    const wine = await task(gaia, (await guest.order(["alcohol"])).orderId, "drink");
    expect((await wine.get()).data()).toMatchObject({ status: "HELD", alcoholApproval: true });
    const approval = { sessionId, taskId: wine.id, decision: "APPROVE" };
    await expect(bar.call("approveTableOrderLine", approval)).rejects.toMatchObject(code("permission-denied"));
    await manager.call("approveTableOrderLine", approval);
    expect((await wine.get()).get("status")).toBe("PENDING");
    const other = await diner(gaia, "Mia");
    const second = await task(gaia, (await other.order(["alcohol"])).orderId, "drink");
    expect((await second.get()).get("status")).toBe("PENDING");
    await other.save([line(gaia, "starter", { quantity: 3 })]);
    const three = await task(gaia, (await other.submit()).orderId);
    expect((await three.get()).get("status")).toBe("PENDING");
    await other.save([line(gaia, "alcohol", { quantity: 2 }), line(gaia, "alcohol", { quantity: 2, notes: "Separate glass" })]);
    await expect(other.submit("NOW")).rejects.toMatchObject(code("failed-precondition"));
    expect((await gaia.rows("orders").get()).size).toBe(3);
    const four = await other.call("submitGuestOrder", {
      sessionId, drinkTiming: "NOW", quantityConfirmed: true, idempotencyKey: crypto.randomUUID(),
    });
    const split = await gaia.rows("preparationTasks").where("orderId", "==", four.orderId).get();
    expect(split.size).toBe(2);
    for (const row of split.docs) expect(row.data()).toMatchObject({ status: "HELD", quantityApproval: true, alcoholApproval: false });
  });
});
