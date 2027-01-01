import { expect, test } from "../fixtures";
import { open } from "../journey";

test.use({ dishes: ["starter"] });

test("IMP-25 keeps the full localized picker and free text for the visit", async ({ gaia }) => {
  await open(gaia);
  for (const [locale, language, menu, filter] of [
    ["en", "English", "Menu", "Hide my allergens"],
    ["he", "עברית", "תפריט", "הסתרת האלרגנים שלי"],
  ] as const) {
    const page = await gaia.scan(locale);
    await gaia.join(page, "Dana", language);
    await page.getByRole("navigation").getByRole("button", { name: menu, exact: true }).click();
    const trigger = page.getByRole("button", { name: filter });
    await trigger.click();
    const picker = page.locator("#guest-allergen-options");
    await expect(picker.getByRole("checkbox")).toHaveCount(17);
    await expect(picker).toHaveCSS("direction", locale === "he" ? "rtl" : "ltr");
    const text = picker.getByRole("textbox");
    await text.fill("kiwi");
    await trigger.click();
    await trigger.click();
    await expect(text).toHaveValue("kiwi");
    await picker.getByRole("checkbox", { name: locale === "he" ? "שומשום" : "Sesame" }).check();
    await expect(page.locator(".guest-item")).toHaveCount(0);
  }
});
