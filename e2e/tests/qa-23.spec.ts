import { randomUUID } from "node:crypto";
import { expect, test, type Gaia } from "../fixtures";
import { code, collect, phone, visit } from "../journey";

test.use({ dishes: ["starter"] });

async function cashOnly(g: Gaia) {
  await g.restaurant.update({ paymentProviderId: "none" });
  const { manager, sessionId, guest } = await visit(g);
  await guest.order(["starter"]);
  const page = await phone(g, "Dana");
  const pay = async () => {
    await page.locator(".guest-order-toggle").click();
    await page.getByRole("button", { name: /Pay remaining balance/ }).click();
    return page.locator(".guest-pay-method");
  };
  const methods = await pay();
  const cash = methods.getByRole("button", { name: /Call runner for Cash/ });
  const card = methods.getByRole("button", { name: /PayPlus/ });
  const checkCashOnly = async () => {
    await expect(cash).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(methods.getByRole("button", { name: /Demo Card/ })).toHaveCount(0);
  };
  const settle = async () => {
    await cash.click();
    const requests = g.rows("paymentIntents").where("tableSessionId", "==", sessionId);
    await expect.poll(async () => (await requests.get()).size).toBe(1);
    await collect(manager, sessionId, (await requests.get()).docs[0].id);
    await expect(page.locator(".guest-bill-figures")).toContainText(/Left.*0\.00/);
    expect((await guest.bill()).outstandingMinor).toBe(0);
    const payments = await g.rows("payments").get();
    expect(payments.size).toBe(1);
    expect(payments.docs[0].data()).toMatchObject({ method: "CASH", billAmountMinor: 3200 });
  };
  await checkCashOnly();
  return { guest, sessionId, page, cash, card, checkCashOnly, settle };
}

test("QA-23 cash settles with no PayPlus configuration", async ({ gaia }) => {
  const { settle } = await cashOnly(gaia);
  await settle();
});

test.describe("synthetic PayPlus", () => {
  test.use({ syntheticPayPlus: true });

  test("QA-23 owner toggles PayPlus while cash remains independent", async ({ gaia }) => {
    const { guest, sessionId, page, cash, card, checkCashOnly, settle } = await cashOnly(gaia);
    const owner = await gaia.staff("owner");
    await owner.getByRole("button", { name: "Settings", exact: true }).click();
    const toggle = owner.getByRole("checkbox", { name: "PayPlus card" });
    await expect(toggle).not.toBeChecked();
    expect((await gaia.restaurant.get()).get("payplusPaymentsEnabled")).toBeUndefined();
    const setEnabled = async (enabled: boolean) => {
      await toggle.setChecked(enabled);
      await owner.locator('form.profile-form button[type="submit"]').click();
      await expect(owner.getByText("Settings saved", { exact: true })).toBeVisible();
      expect((await gaia.restaurant.get()).get("payplusPaymentsEnabled")).toBe(enabled);
      await reopenPay(page);
    };
    await checkToggle(setEnabled, { guest, sessionId, cash, card, checkCashOnly, settle }, gaia);
  });

  // Isolate payment behavior from the owner Settings save path.
  test("QA-23 guest methods and cash with controlled synthetic toggle states", async ({ gaia }) => {
    const state = await cashOnly(gaia);
    const setEnabled = async (enabled: boolean) => {
      await gaia.restaurant.update({ payplusPaymentsEnabled: enabled });
      await reopenPay(state.page);
    };
    await checkToggle(setEnabled, state, gaia);
  });
});

async function reopenPay(page: import("@playwright/test").Page) {
  const bill = page.locator(".guest-order-toggle");
  await bill.click();
  await bill.click();
  await bill.click();
  await page.getByRole("button", { name: /Pay remaining balance/ }).click();
}

async function checkToggle(
  setEnabled: (enabled: boolean) => Promise<void>,
  { guest, sessionId, cash, card, checkCashOnly, settle }: Awaited<ReturnType<typeof cashOnly>>,
  gaia: Gaia,
) {
  await setEnabled(true);
  await expect(card).toHaveText("Test card payment · PayPlus");
  await expect(cash).toBeVisible();
  await setEnabled(false);
  await checkCashOnly();
  await expect(guest.call("payplusCheckout", { sessionId, billAmountMinor: 3200, idempotencyKey: randomUUID() }))
    .rejects.toMatchObject(code("failed-precondition"));
  expect((await gaia.rows("itemPaymentAccounts").get()).empty).toBe(true);
  await settle();
}
