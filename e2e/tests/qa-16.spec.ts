import { expect, test } from "../fixtures";
import { diner, line, open, task, visit } from "../journey";

test.use({ dishes: ["starter"], extraTable: true });

test("QA-16 counts approvals across two areas", async ({ gaia }) => {
  await gaia.extraTable!.update({ area: "PATIO" });
  const { manager, guest } = await visit(gaia);
  await manager.call("openTableSession", { tableId: gaia.extraTableId, guestLimit: 4 });
  const patio = await diner({ ...gaia, guestUrl: gaia.extraGuestUrl }, "Ben");
  for (const person of [guest, patio]) {
    const { orderId } = await person.order(["starter"]);
    const dish = await task(gaia, orderId);
    await dish.update({ approvalPending: true, allergyFlag: true });
  }
  const page = await gaia.staff();
  await expect(page.locator(".area-incident-badge")).toHaveText(["(1)", "(1)"]);
  await expect(page.getByRole("button", { name: "Approvals (2)" })).toBeVisible();
});

test("QA-16 manager stock changes reach the guest menu", async ({ gaia }) => {
  await open(gaia);
  const phone = await gaia.scan("en");
  await gaia.join(phone, "Dana");
  await phone.getByRole("navigation").getByRole("button", { name: "Menu" }).click();
  const dish = phone.getByRole("listitem").filter({ hasText: "Hummus" });
  await expect(dish).toBeVisible();
  const page = await gaia.staff();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const controls = page.locator(".resource-card").filter({ hasText: /חומוס|Hummus/ });
  await controls.getByRole("button", { name: "Hide", exact: true }).click();
  const stock = gaia.table.firestore.doc("menuItemBranchSettings/" + gaia.branchId + "_" + gaia.items.starter);
  await expect.poll(async () => (await stock.get()).get("stockStatus")).toBe("HIDDEN");
  await expect(dish).toHaveCount(0);
  await controls.getByRole("button", { name: "Available", exact: true }).click();
  await expect(dish).toBeVisible();
});

for (const correction of [
  { label: "Edit item", action: "ORDER_ADJUSTED", balance: 3200, status: "PENDING" },
  { label: "Void item", action: "ORDER_LINE_VOIDED", balance: 0, status: "CANCELLED" },
  { label: "Comp item", action: "ORDER_LINE_COMPED", balance: 0, status: "PENDING" },
]) {
  test("QA-16 " + correction.label + " reconciles the bill, station and audit", async ({ gaia }) => {
    const { guest, session } = await visit(gaia);
    await guest.save([line(gaia, "starter", { quantity: 2 })]);
    const { orderId } = await guest.submit();
    const station = await task(gaia, orderId);
    const page = await gaia.staff();
    await page.locator(".floor-table").filter({ hasText: "12" }).click();
    const action = page.getByRole("button", { name: correction.label, exact: true });
    await action.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/חומוס|Hummus/);
    await expect(dialog.locator("button[type=submit]")).toBeDisabled();
    await dialog.getByLabel("Reason").fill("mistake");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    expect((await session.get()).get("outstandingMinor")).toBe(6400);
    await action.click();
    if (correction.action === "ORDER_ADJUSTED") await dialog.getByLabel("Quantity").fill("1");
    await dialog.getByLabel("Reason").fill("confirmed correction");
    await dialog.locator("button[type=submit]").click();
    const amount = (correction.balance / 100).toFixed(2);
    await expect(page.locator(".floor-detail-head strong")).toContainText(amount);
    await expect.poll(async () => (await session.get()).get("outstandingMinor")).toBe(correction.balance);
    const preparation = await station.get();
    expect(preparation.get("status")).toBe(correction.status);
    if (correction.action === "ORDER_ADJUSTED") expect(preparation.get("quantity")).toBe(1);
    const audit = await gaia.rows("auditLogs").where("action", "==", correction.action).get();
    expect(audit.size).toBe(1);
    expect(audit.docs[0].get("detail")).toMatchObject({
      orderId, reason: "confirmed correction", impactMinor: correction.balance - 6400,
    });
  });
}

test("QA-16 the report lists the closed unpaid seat", async ({ gaia }) => {
  const { guest } = await visit(gaia);
  await guest.order(["starter"]);
  const page = await gaia.staff();
  await page.locator(".floor-table").filter({ hasText: "12" }).click();
  await page.locator("select").filter({ hasText: "Dana" }).selectOption(guest.uid);
  await page.getByRole("button", { name: "Close unpaid seat" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(/Dana.*32/);
  await dialog.getByLabel("Reason").fill("guest left");
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText(/Dana.*Seat closed/)).toBeVisible();
  await page.getByRole("button", { name: "Report", exact: true }).click();
  await page.getByText(/Adjustments and exceptions/).click();
  const row = page.locator(".report-list li").filter({ hasText: "Unpaid seat" });
  await expect(row).toContainText("Dana");
  await expect(row).toContainText("guest left");
  await expect(row).toContainText("32");
});
