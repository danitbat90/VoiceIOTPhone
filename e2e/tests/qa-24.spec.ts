import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures";
import { collect, open, phone } from "../journey";

test.use({ dishes: ["starter"], extraTable: true });

const notice = (page: Page) => page.locator('.guest-note[role="status"]').filter({ hasText: "Dana" });
const navigate = (page: Page, name: string) =>
  page.getByRole("navigation").getByRole("button", { name, exact: true }).click();

test("QA-24 cash notices reach all three diners, including after reconnect, only at the paying table", async ({ gaia }) => {
  test.setTimeout(180_000);
  const { manager, sessionId } = await open(gaia);
  await manager.call("openTableSession", { tableId: gaia.extraTableId, guestLimit: 2 });
  const dana = await phone(gaia, "Dana");
  const ben = await gaia.scan("ar");
  await gaia.join(ben, "Ben", "العربية");
  const cara = await gaia.scan("he");
  await gaia.join(cara, "Cara", "עברית");
  const other = await gaia.scan("en");
  await other.goto(gaia.extraGuestUrl);
  await gaia.join(other, "Eli");

  await navigate(ben, "القائمة");
  await ben.locator(".guest-add").click();
  await expect(ben.locator(".guest-stepper")).toBeVisible();
  await ben.locator(".guest-cartbar button").click();
  await ben.getByRole("button", { name: "تأكيد وإرسال" }).click();
  await expect(ben.locator(".guest-bill-figures")).toContainText("٣٢");
  await navigate(dana, "Bill");
  await dana.getByRole("button", { name: /Pay remaining balance/ }).click();
  await dana.getByRole("button", { name: /Call runner for Cash/ }).click();
  const intents = gaia.rows("paymentIntents").where("tableSessionId", "==", sessionId);
  await expect.poll(async () => (await intents.get()).size).toBe(1);
  const intentId = (await intents.get()).docs[0].id;

  await navigate(cara, "תפריט");
  await expect(cara.locator(".guest-item")).toBeVisible();
  await ben.context().setOffline(true);
  await expect(ben.locator(".guest-error-inline").first()).toBeVisible();
  await collect(manager, sessionId, intentId);
  await expect(notice(dana)).toHaveText(/Dana paid .*32.* covering Ben\./);
  await expect(notice(cara)).toHaveText(/Dana שילם\/ה .*32.* עבור Ben\./);
  await expect(notice(cara)).toHaveCSS("direction", "rtl");
  await expect(notice(ben)).toHaveCount(0);
  await ben.context().setOffline(false);
  await expect(notice(ben)).toHaveText(/Dana دفع .*٣٢.* عن Ben\./);
  await expect(notice(ben)).toHaveCSS("direction", "rtl");

  // Opening Bill forces another read without recording another payment.
  const refreshed = cara.waitForResponse(response => response.url().endsWith("/getGuestTableBill")
    && response.request().method() === "POST" && response.ok());
  await cara.locator(".guest-order-toggle").click();
  await refreshed;
  await expect(cara.locator(".guest-bill-figures")).toContainText(/32/);
  await navigate(cara, "צ'אט");
  await other.locator(".guest-order-toggle").click();
  await expect(other.locator("#guest-order")).toBeVisible();
  for (const page of [dana, ben, cara]) await expect(notice(page)).toHaveCount(1);
  await expect(notice(other)).toHaveCount(0);
  await expect(other.locator(".guest-note[role=status]")).toHaveCount(0);
  expect((await gaia.rows("payments").get()).size).toBe(1);
});
