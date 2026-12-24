import { expect, test } from "../fixtures";

test("manager orders queue is reachable and receives a guest order (R05–08 R19 R20 R24 R39 R41 R53 R61)", async ({ gaia }) => {
  const manager = await gaia.staff();
  const phone = await gaia.scan("en");
  await expect(phone.locator(".guest-join-intro")).toContainText(/ask .*staff.*open the table/i);
  await expect(phone.locator("#guest-display-name")).toHaveCount(0);
  expect((await gaia.table.get()).get("activeTableSessionId")).toBeNull();
  expect((await gaia.rows("tableSessions").get()).size).toBe(0);
  await gaia.capture(phone, "closed");

  await gaia.openTable(manager);
  const sessionId = (await gaia.table.get()).get("activeTableSessionId");
  await phone.locator(".guest-join-primary").click();
  await expect(phone.locator(".guest-join-languages button")).toHaveCount(6);
  await expect(phone.locator(".guest-join-primary")).toBeDisabled();
  await gaia.capture(phone, "join");
  await gaia.join(phone, "Dana");
  await gaia.capture(phone, "chat");
  const other = await gaia.scan();
  await expect(other.locator(".guest-join-already")).toContainText("Dana");
  await gaia.capture(other, "second-phone-default-locale");
  await gaia.join(other, "Mia");
  const sessions = await gaia.rows("tableSessions").get();
  expect(sessions.docs.map(doc => doc.id)).toEqual([sessionId]);
  expect((await sessions.docs[0].ref.collection("participants").get()).size).toBe(2);

  await phone.getByRole("navigation").getByRole("button", { name: "Menu" }).click();
  const starter = phone.getByRole("listitem").filter({ hasText: "Hummus" });
  await expect(starter).toBeVisible();
  await gaia.capture(phone, "menu");
  await starter.getByRole("button", { name: /Add$/ }).click();
  await expect(starter.getByRole("group")).toBeVisible();
  await phone.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
  const confirm = phone.getByRole("button", { name: "Confirm and send" });
  await expect(confirm).toBeEnabled();
  await gaia.capture(phone, "review");
  await confirm.click();
  await expect.poll(async () => (await gaia.rows("orders").get()).size).toBe(1);
  const order = (await gaia.rows("orders").get()).docs[0].data();
  expect(order).toMatchObject({ participantDisplayName: "Dana", tableSessionId: sessionId, subtotalMinor: 3200 });
  const tasks = await gaia.rows("preparationTasks").get();
  expect(tasks.size).toBe(1);
  expect(tasks.docs[0].data()).toMatchObject({
    status: "PENDING", branchId: gaia.branchId, preparationStationId: gaia.stations.kitchen,
  });
  await manager.locator(".floor-head").getByRole("button", { name: "Refresh", exact: true }).click();
  const queue = manager.getByRole("button", { name: /Table 12.*Orders 1/ });
  await expect(queue).toBeVisible();
  await queue.click();
  await expect(manager.getByRole("heading", { name: "Orders", exact: true })).toBeVisible();
  await expect(manager.locator(".floor-section").filter({ has: manager.getByRole("heading", { name: "Orders", exact: true }) }))
    .toContainText("חומוס");
  await gaia.capture(manager, "orders");
  await expect(phone.getByRole("button", { name: "Pay my share" })).toBeEnabled();
  await gaia.capture(phone, "bill");
  await phone.getByRole("button", { name: "Pay my share" }).click();
  const pay = phone.locator(".guest-pay-method");
  await expect(pay.getByRole("button", { name: /Call runner for Cash.*32/ })).toBeEnabled();
  await expect(pay.getByRole("button", { name: /Demo Card.*simulat/i })).toBeEnabled();
  await gaia.capture(phone, "pay");
  const kitchen = await gaia.station("kitchen");
  await expect(kitchen.getByText(/חומוס/)).toBeVisible();
  await gaia.capture(kitchen, "kitchen");
});

test("branch station displays are reachable without worker accounts (R48 R58)", async ({ gaia }) => {
  for (const mode of ["hostess", "bar", "runners"] as const) {
    const tablet = await gaia.station(mode);
    if (mode === "hostess") await expect(tablet.locator(".seating-table")).toHaveText(/12/);
    else if (mode === "bar") await expect(tablet.getByRole("heading", { name: "בר" })).toBeVisible();
    else await expect(tablet.getByRole("heading", { name: "רצים" })).toBeVisible();
    await expect(tablet.getByRole("alert")).toHaveCount(0);
    await gaia.capture(tablet, mode);
  }
});
