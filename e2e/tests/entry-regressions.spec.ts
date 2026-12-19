import { expect, test } from "../fixtures";

test("owner can select the assigned restaurant and reach setup (R02)", async ({ gaia }) => {
  const owner = await gaia.staff("owner");
  await owner.locator("#restaurant-picker option, .control-content .notice.error").first().waitFor({ state: "attached" });
  await expect(owner.locator(".control-content .notice.error")).toHaveCount(0);
  await expect(owner.locator("#restaurant-picker")).toHaveValue(gaia.restaurantId);
  await expect(owner.getByRole("button", { name: "Menus & dishes" })).toBeVisible();
  await owner.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(owner.locator('input[name="cash"]')).toBeChecked();
  await gaia.capture(owner, "owner-settings");
});

test("fresh guest defaults to the supported phone language (R07 R09)", async ({ gaia }) => {
  await gaia.openTable(await gaia.staff());
  const phone = await gaia.scan();
  await expect(phone.locator("#guest-display-name")).toBeVisible();
  expect(await phone.evaluate(() => navigator.language)).toBe("en-US");
  await gaia.capture(phone, "fresh-phone");
  expect(await phone.locator('.guest-join-languages button[aria-pressed="true"]').textContent()).toBe("English");
  await expect(phone.locator("main")).toHaveAttribute("dir", "ltr");
});
