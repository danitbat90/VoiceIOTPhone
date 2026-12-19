import { expect, test } from "../fixtures";
import { assertWidth, renderJoin, screens } from "../viewports";

test.use({ dishes: ["starter", "drink"] });

for (const screen of screens) {
  test(`R71 R72 visual ${screen.name}`, async ({ gaia }) => {
    const page = await renderJoin(gaia, screen);
    await gaia.capture(page, `${screen.name}-join`);
    await assertWidth(page, "Join");
    await gaia.join(page, "Dana", screen.language);
    const nav = page.locator(".guest-topnav button");
    await expect(nav).toHaveCount(4);
    await gaia.capture(page, `${screen.name}-chat`);
    await assertWidth(page, "Chat");
    await nav.nth(1).click();
    await expect(page.locator(".guest-item").first()).toBeVisible();
    await gaia.capture(page, `${screen.name}-menu`);
    await assertWidth(page, "Menu");
    await expect.soft(page.locator("html")).toHaveAttribute("data-theme", screen.theme);
    await expect.soft(page.locator("html")).toHaveAttribute("data-palette", screen.palette, { timeout: 3000 });
    for (const tab of await nav.all()) await expect.soft(tab).toBeInViewport({ ratio: 0.98 });
    if (screen.width >= 768) {
      const manager = await gaia.staff();
      await manager.setViewportSize({ width: screen.width, height: screen.height });
      await expect(manager.locator(".floor-table")).toBeVisible();
      await gaia.capture(manager, `${screen.name}-manager`);
      await assertWidth(manager, "Manager");
    }
  });
}
