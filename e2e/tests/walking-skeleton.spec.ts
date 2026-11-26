import { expect, test } from "@playwright/test";

const DEVICE_URL = process.env.DEVICE_URL ?? "http://localhost:5173";
const MANAGER_URL = process.env.MANAGER_URL ?? "http://localhost:5174";

test("device AI waiter and manager orders queue are reachable", async ({ page, context }) => {
  const managerPage = await context.newPage();
  await managerPage.goto(MANAGER_URL);
  await managerPage.getByTestId("login-email").fill("manager@example.com");
  await managerPage.getByTestId("login-password").fill("ChangeMeManager123!");
  await managerPage.getByTestId("login-submit").click();
  await expect(managerPage.getByRole("button", { name: /Orders|הזמנות/i })).toBeVisible({ timeout: 20_000 });

  await page.goto(DEVICE_URL);
  await expect(page.getByTestId("dev-identity")).toContainText(/7/, { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: /AI waiter|המלצר החכם/i })).toBeVisible();
  await expect(page.getByTestId("service-tab")).toHaveCount(0);
});
