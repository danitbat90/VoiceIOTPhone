import { expect, test } from "../fixtures";
import { phone, visit } from "../journey";

async function expandDish(owner: import("@playwright/test").Page, hebrewName: string) {
  await owner.getByRole("button", { name: "Menus & dishes" }).click();
  const row = owner.locator(".menu-dish-row").filter({ hasText: hebrewName });
  await expect(row).toBeVisible();
  if ((await row.getAttribute("class"))?.includes("is-expanded") !== true) {
    await row.locator(".menu-dish-select").click();
  }
  await expect(row.locator(".menu-item-main")).toBeVisible();
  return row;
}

test.describe("owner menu archive, options and custom stations", () => {
  test.use({ dishes: ["starter", "main"] });

  test("IMP-69 and IMP-70 owner edits a dish and its options", async ({ gaia }) => {
    const owner = await gaia.staff("owner");
    const row = await expandDish(owner, "פסטה");
    const details = row.locator('form:has([name="course"])');
    await details.locator('[name="price"]').fill("55");
    await details.locator('[name="course"]').selectOption("starter");
    await details.locator('[name="allergens"][value="soy"]').check();
    await details.locator('[name="dietary"][value="vegan"]').check();
    await details.getByRole("button", { name: "Save dish details" }).click();
    const item = gaia.table.firestore.doc("menuItems/" + gaia.items.main);
    await expect.poll(async () => (await item.get()).get("price")).toBe(55);
    expect((await item.get()).data()).toMatchObject({ courseType: "starter", allergens: ["gluten", "soy"], dietaryTags: ["vegan"] });
    const group = row.locator('form:has([name="price-cheese"])');
    await group.locator('[name="price-cheese"]').fill("6");
    await group.getByRole("button", { name: "Save group" }).click();
    await expect.poll(async () => (await gaia.rows("modifierGroups").get()).docs[0].get("options")[0].priceDelta).toBe(6);
    await owner.getByRole("button", { name: "עברית", exact: true }).first().click();
    await expect(details.getByRole("button", { name: "שמירת פרטי המנה" })).toBeVisible();
    await gaia.capture(owner, "edit-dish");
  });

  test("67 R15 R65 archive hides a dish, rejects a stale cart, keeps history, then restore", async ({ gaia }) => {
    const manager = await gaia.staff();
    await gaia.openTable(manager);
    const guest = await phone(gaia, "Dana");
    await guest.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
    const hummus = guest.locator(".guest-item").filter({ hasText: "Hummus" });
    await hummus.getByRole("button", { name: /Add$/ }).click();
    await expect(hummus.getByRole("group", { name: "Quantity" })).toBeVisible();
    await guest.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
    await guest.getByRole("button", { name: "Confirm and send" }).click();
    await expect.poll(async () => (await gaia.rows("orders").get()).size).toBe(1);
    const firstOrder = (await gaia.rows("orders").get()).docs[0];
    expect(firstOrder.get("lines")[0].nameSnapshot).toMatch(/חומוס|Hummus/);

    await guest.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
    await hummus.getByRole("button", { name: /Add$/ }).click();
    await expect(hummus.getByRole("group", { name: "Quantity" })).toBeVisible();

    const owner = await gaia.staff("owner");
    const row = await expandDish(owner, "חומוס");
    owner.once("dialog", dialog => dialog.accept());
    await row.getByRole("button", { name: "Archive dish" }).click();
    await expect(row.getByRole("status")).toContainText("Archived");
    await expect.poll(async () => (await gaia.table.firestore.doc(`menuItems/${gaia.items.starter}`).get()).get("stockStatus")).toBe("HIDDEN");

    await guest.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
    await expect(guest.locator(".guest-item").filter({ hasText: "Hummus" })).toHaveCount(0);
    await guest.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
    await guest.getByRole("button", { name: "Confirm and send" }).click();
    await expect(guest.getByRole("alert")).toBeVisible();
    expect((await gaia.rows("orders").get()).size).toBe(1);
    expect((await firstOrder.ref.get()).get("lines")[0].nameSnapshot).toMatch(/חומוס|Hummus/);

    await row.locator(".menu-stock-controls").first().getByLabel("Stock status").selectOption("AVAILABLE");
    await row.locator(".menu-stock-controls").first().getByRole("button", { name: "Update stock" }).click();
    await expect.poll(async () => (await gaia.table.firestore.doc(`menuItems/${gaia.items.starter}`).get()).get("stockStatus")).not.toBe("HIDDEN");
    await guest.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
    await expect(guest.locator(".guest-item").filter({ hasText: "Hummus" })).toBeVisible();
  });

  test("68 R16 R65 free and paid options change the bill by the exact extra", async ({ gaia }) => {
    const owner = await gaia.staff("owner");
    await owner.getByRole("button", { name: "Menus & dishes" }).click();
    await owner.getByRole("button", { name: "Modifiers" }).click();
    const form = owner.locator("form.operations-form").filter({ hasText: "Modifiers" });
    await form.getByLabel("Dish").selectOption({ label: "פסטה" });
    await form.getByLabel("Group name").fill("Remove");
    await form.getByLabel("Option name").fill("No salt");
    await form.getByLabel("Extra price").fill("0");
    await form.getByRole("button", { name: "Add group" }).click();
    await expect.poll(async () => (await gaia.rows("modifierGroups").where("name", "==", "Remove").get()).size, { timeout: 60_000 }).toBe(1);
    await expect(owner.getByText("Modifier group created")).toBeVisible({ timeout: 60_000 });

    const manager = await gaia.staff();
    await gaia.openTable(manager);
    const guest = await phone(gaia, "Dana");
    await guest.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
    await guest.getByRole("button", { name: "Mains", exact: true }).click();
    await guest.locator(".guest-item").filter({ hasText: "Pasta" }).getByRole("button", { name: "Pasta" }).click();
    const sheet = guest.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await sheet.getByRole("checkbox", { name: /Cheese/ }).click();
    await sheet.getByRole("checkbox", { name: /No salt/ }).click();
    await sheet.getByRole("button", { name: /Add to order/ }).click();
    await guest.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
    await expect(guest.getByRole("paragraph").filter({ hasText: "Unsent total" })).toContainText("53");
    await guest.getByRole("button", { name: "Confirm and send" }).click();
    await expect.poll(async () => (await gaia.rows("orders").get()).docs[0]?.get("subtotalMinor")).toBe(5300);
  });

  test("69 R53 R67 custom station pair, assign, pause and service fallback", async ({ gaia }) => {
    const owner = await gaia.staff("owner");
    await owner.getByRole("navigation").getByRole("button", { name: /^Branches/ }).click();
    await owner.getByRole("button", { name: "Manage station tablets" }).click();
    await owner.getByLabel("Preparation station name").fill("Pastry");
    await owner.getByRole("button", { name: "Add station" }).click();
    await expect.poll(async () => (await gaia.rows("preparationStations").where("name", "==", "Pastry").get()).size).toBe(1);
    const pastryId = (await gaia.rows("preparationStations").where("name", "==", "Pastry").get()).docs[0].id;

    await owner.getByLabel("Display").selectOption("KITCHEN");
    await owner.getByRole("combobox", { name: /^Preparation station/ }).selectOption(pastryId);
    await owner.getByRole("button", { name: "Create one-time link" }).click();
    const link = await owner.getByLabel("Tablet link valid for 10 minutes").inputValue();
    const pastry = await owner.context().browser()!.newPage({ locale: "en-US", viewport: { width: 1366, height: 900 } });
    await pastry.goto(link);
    await pastry.getByRole("button", { name: "English" }).click();
    await pastry.getByRole("button", { name: "Connect this tablet" }).click();
    await pastry.locator(".platform-topbar").waitFor();
    await pastry.getByRole("group", { name: /Station language|שפת התחנה|لغة المحطة/ }).getByRole("button", { name: "English" }).click();

    const dish = await expandDish(owner, "חומוס");
    await dish.getByLabel("Preparation station").selectOption(pastryId);
    await dish.getByRole("button", { name: "Save station" }).click();
    await expect.poll(async () => (await gaia.table.firestore.doc(`menuItems/${gaia.items.starter}`).get()).get("preparationStationId")).toBe(pastryId);

    await owner.getByRole("button", { name: "Settings", exact: true }).click();
    const branchRoutes = owner.getByRole("group", { name: "Branch station service routes" });
    await branchRoutes.getByLabel("Water").selectOption(pastryId);
    await branchRoutes.getByRole("button", { name: "Save branch routes" }).click();
    await expect(owner.getByText("Branch routes saved")).toBeVisible();

    const manager = await gaia.staff();
    await gaia.openTable(manager);
    const kitchen = await gaia.station("kitchen");
    const guest = await phone(gaia, "Dana");
    await guest.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
    await guest.locator(".guest-item").filter({ hasText: "Hummus" }).getByRole("button", { name: /Add$/ }).click();
    await guest.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
    await guest.getByRole("button", { name: "Confirm and send" }).click();
    await expect.poll(async () => (await gaia.rows("preparationTasks").get()).docs[0]?.get("preparationStationId")).toBe(pastryId);
    await expect(pastry.locator(".station-ticket-grid")).toContainText("חומוס");
    await expect(kitchen.locator(".station-ticket-grid")).not.toContainText("חומוס");

    await guest.getByRole("navigation").getByRole("button", { name: "Chat", exact: true }).click();
    await guest.getByRole("button", { name: "Water" }).click();
    await expect(pastry.getByRole("button", { name: /Water|מים|ماء/ })).toBeVisible();

    await manager.getByRole("button", { name: "Stations", exact: true }).click();
    await manager.locator(".shift-station-list li").filter({ hasText: "Pastry" }).getByRole("button", { name: "Pause" }).click();
    await expect.poll(async () => (await gaia.table.firestore.doc(`preparationStations/${pastryId}`).get()).get("status")).toBe("PAUSED");

    await guest.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
    await guest.locator(".guest-item").filter({ hasText: "Hummus" }).getByRole("button", { name: /Add$/ }).click();
    await guest.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
    await guest.getByRole("button", { name: "Confirm and send" }).click();
    await expect(guest.getByRole("alert")).toBeVisible();

    await guest.getByRole("navigation").getByRole("button", { name: "Chat", exact: true }).click();
    await guest.getByRole("button", { name: "Water" }).click();
    const runners = await gaia.station("runners");
    await expect(runners.getByText(/Water|מים/)).toBeVisible();
    await pastry.close();
  });
});
