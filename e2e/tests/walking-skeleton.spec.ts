import { expect, test } from "@playwright/test";

const MANAGER_URL = process.env.MANAGER_URL ?? "http://localhost:5174";

test("manager orders queue is reachable", async ({ page }) => {
  await page.goto(MANAGER_URL);
  await page.getByTestId("login-email").fill("manager@example.com");
  await page.getByTestId("login-password").fill("ChangeMeManager123!");
  await page.getByTestId("login-submit").click();
  await expect(page.getByRole("button", { name: /Orders|הזמנות/i })).toBeVisible({ timeout: 20_000 });
});
