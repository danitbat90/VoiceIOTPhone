import { test, expect } from "../fixtures";
import { collect, diner, open, phone } from "../journey";

test("IMP-24 updates an open menu, bill and payment methods through Firestore", async ({ gaia }) => {
  const { manager, sessionId } = await open(gaia);
  const guest = await diner(gaia, "Ari");
  await guest.order(["starter"]);
  const dana = await phone(gaia, "Dana");
  const ben = await phone(gaia, "Ben");
  await dana.getByRole("navigation").getByRole("button", { name: "Bill" }).click();
  await dana.getByRole("button", { name: /Pay remaining balance/ }).click();
  const cash = dana.getByRole("button", { name: /Call runner for Cash/ });
  await expect(cash).toBeVisible();
  await gaia.restaurant.update({ cashPaymentsEnabled: false });
  await expect(cash).toHaveCount(0);
  await ben.getByRole("navigation").getByRole("button", { name: "Menu" }).click();
  const item = ben.locator(".guest-item").filter({ hasText: "Hummus" });
  await expect(item.locator(".guest-add")).toBeVisible();
  await gaia.table.firestore.doc("menuItems/" + gaia.items.starter).update({ available: false, stockStatus: "OUT_OF_STOCK" });
  await expect(item).toHaveAttribute("data-stock", "out");
  await ben.getByRole("navigation").getByRole("button", { name: "Bill" }).click();
  await expect(ben.locator(".guest-bill-figures")).toContainText("32.00");
  await gaia.restaurant.update({ cashPaymentsEnabled: true });
  await expect(cash).toBeVisible();
  await collect(manager, sessionId, (await guest.cash()).intentId);
  await expect(ben.locator(".guest-bill-figures")).toContainText(/Left.*0\.00/);
});
