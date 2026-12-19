import { expect, test } from "../fixtures";
import { renderJoin, screens } from "../viewports";

test.use({ dishes: ["starter"] });

for (const screen of screens) {
  test(`R09 R73 keyboard, direction and controls ${screen.name}`, async ({ gaia }) => {
    const page = await renderJoin(gaia, screen);
    const direction = ["he", "ar"].includes(screen.locale) ? "rtl" : "ltr";
    await expect(page.locator("html")).toHaveAttribute("lang", screen.locale);
    await expect(page.locator("main")).toHaveAttribute("dir", direction);
    const field = page.getByRole("textbox");
    await expect(field).toHaveAccessibleName(/\S/);
    const submit = page.locator('.guest-join-card button[type="submit"]');
    await expect(submit).toBeDisabled();
    await field.fill("Dana");
    await field.press("Tab");
    await expect(page.locator(".guest-join-languages button").first()).toBeFocused();
    await expect(page.locator(".guest-join-languages button[aria-pressed=true]")).toHaveText(screen.language);
    await gaia.capture(page, `${screen.name}-focus`);
    await expect(page.getByRole("button", { name: "", exact: true })).toHaveCount(0);
    await submit.press("Enter");
    await expect(page.locator("#guest-chat")).toBeVisible();
    await expect(page.locator("main")).toHaveAttribute("dir", direction);
    await expect(page.locator("#guest-chat").getByRole("textbox")).toHaveAccessibleName(/\S/);
    await expect(page.getByRole("navigation")).toHaveAccessibleName(/\S/);
    const tabs = page.getByRole("navigation").getByRole("button");
    await expect(tabs).toHaveCount(4);
    for (const tab of await tabs.all()) {
      await expect(tab).toHaveAccessibleName(/\S/);
      const box = await tab.boundingBox();
      expect.soft(Math.min(box?.height ?? 0, box?.width ?? 0), "navigation target size in CSS px").toBeGreaterThanOrEqual(24);
    }
    await tabs.nth(1).press("Enter");
    await expect(tabs.nth(1)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".guest-item-main").first()).toHaveAccessibleName(/\S/);
  });
}
