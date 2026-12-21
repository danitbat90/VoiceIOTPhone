import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import { expect, test, type Gaia } from "../fixtures";
import { phone } from "../journey";

const captureDir = path.resolve(__dirname, "../../docs/qa/captures/timing-rejection");
const reason = "Cannot confirm ingredients";

async function durableCapture(gaia: Gaia, page: Page, info: TestInfo, label: string) {
  await gaia.capture(page, label);
  await mkdir(captureDir, { recursive: true });
  await copyFile(info.outputPath(`${label}.png`), path.join(captureDir, `${label}.png`));
}

async function addFromMenu(page: Page, name: string, category?: "Starters" | "Mains" | "Drinks") {
  await page.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
  if (category) await page.getByRole("button", { name: category, exact: true }).click();
  const card = page.locator(".guest-item").filter({ hasText: name });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: /Add$/ }).click();
  await expect(card.getByRole("group", { name: "Quantity" })).toBeVisible();
}

async function openBill(page: Page) {
  await page.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
  await expect(page.getByRole("button", { name: "Confirm and send" })).toBeVisible();
}

async function openChat(page: Page) {
  await page.getByRole("navigation").getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator("#guest-chat")).toBeVisible();
}

async function openTableView(page: Page) {
  await page.getByRole("navigation").getByRole("button", { name: "Table", exact: true }).click();
  await expect(page.locator(".guest-person").filter({ hasText: "Dana" })).toBeVisible();
}

function drinkLines(lines: Array<{ menuItemId?: string; drinkTiming?: string }>, ids: string[]) {
  return ids.map(id => lines.find(line => line.menuItemId === id));
}

test.describe("rendered per-drink timing", () => {
  test.use({ dishes: ["starter", "main", "drink", "tea"] });

  test("56 R21 R22 R23 two drinks keep independent Now and With mains timings", async ({ gaia }, info) => {
    const manager = await gaia.staff();
    await gaia.openTable(manager);
    const page = await phone(gaia);
    await addFromMenu(page, "Hummus", "Starters");
    await addFromMenu(page, "Pasta", "Mains");
    await addFromMenu(page, "Lemonade", "Drinks");
    await addFromMenu(page, "Tea", "Drinks");
    await openBill(page);

    const confirm = page.getByRole("button", { name: "Confirm and send" });
    await expect(confirm).toBeDisabled();
    const lemonade = page.getByRole("group", { name: "Lemonade · When should the drinks arrive?" });
    const tea = page.getByRole("group", { name: "Tea · When should the drinks arrive?" });
    await expect(lemonade).toBeVisible();
    await expect(tea).toBeVisible();
    await expect(page.getByText("Apply one timing to every drink (optional)")).toBeVisible();

    await lemonade.getByRole("button", { name: "Now", exact: true }).click();
    await expect(confirm).toBeDisabled();
    await tea.getByRole("button", { name: "With mains", exact: true }).click();
    await expect(lemonade.getByRole("button", { name: "Now", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(tea.getByRole("button", { name: "With mains", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(confirm).toBeEnabled();
    await durableCapture(gaia, page, info, "timing-cart");

    await expect.poll(async () => {
      const saved = await gaia.rows("draftCarts").get();
      return drinkLines(saved.docs[0]?.get("lines") ?? [], [gaia.items.drink, gaia.items.tea])
        .map(line => line?.drinkTiming);
    }).toEqual(["NOW", "WITH_MAINS"]);

    await confirm.click();
    await expect.poll(async () => (await gaia.rows("orders").get()).size).toBe(1);
    const order = (await gaia.rows("orders").get()).docs[0];
    expect(order.get("lines")).toEqual(expect.arrayContaining([
      expect.objectContaining({ menuItemId: gaia.items.drink, drinkTiming: "NOW" }),
      expect.objectContaining({ menuItemId: gaia.items.tea, drinkTiming: "WITH_MAINS" }),
    ]));
    const tasks = await gaia.rows("preparationTasks").where("orderId", "==", order.id).get();
    const drinks = tasks.docs.filter(task => task.get("course") === "drink" && task.get("primaryComponent"));
    expect(drinks.map(task => ({
      name: task.get("nameSnapshot"), status: task.get("status"), serviceTiming: task.get("serviceTiming"),
      station: task.get("preparationStationId"),
    })).sort((left, right) => String(left.name).localeCompare(String(right.name)))).toEqual([
      { name: "תה", status: "HELD", serviceTiming: "WITH_MAINS", station: gaia.stations.bar },
      { name: "לימונדה", status: "PENDING", serviceTiming: "NOW", station: gaia.stations.bar },
    ].sort((left, right) => String(left.name).localeCompare(String(right.name))));
  });

  test("57 R22 typed chip label must not overwrite every drink when each needs a choice", async ({ gaia }, info) => {
    const manager = await gaia.staff();
    await gaia.openTable(manager);
    const page = await phone(gaia);
    await addFromMenu(page, "Hummus", "Starters");
    await addFromMenu(page, "Pasta", "Mains");
    await addFromMenu(page, "Lemonade", "Drinks");
    await addFromMenu(page, "Tea", "Drinks");
    await openChat(page);
    await expect(page.getByText("Choose timing for each drink")).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirm and send" })).toBeDisabled();

    await page.locator("#guest-question").fill("With mains");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.locator("#guest-question")).toHaveValue("");
    await durableCapture(gaia, page, info, "typed-timing");
    const lemonade = page.getByRole("group", { name: "Lemonade · When should the drinks arrive?" });
    const tea = page.getByRole("group", { name: "Tea · When should the drinks arrive?" });
    await expect(lemonade.getByRole("button", { name: "With mains", exact: true })).toBeEnabled();
    await expect.poll(async () => {
      const saved = await gaia.rows("draftCarts").get();
      return drinkLines(saved.docs[0]?.get("lines") ?? [], [gaia.items.drink, gaia.items.tea])
        .map(line => line?.drinkTiming ?? null);
    }).not.toEqual(["WITH_MAINS", "WITH_MAINS"]);
    await expect(lemonade.getByRole("button", { name: "With mains", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(tea.getByRole("button", { name: "With mains", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: "Confirm and send" })).toBeDisabled();
    expect((await gaia.rows("orders").get()).empty).toBe(true);

    await page.locator("#guest-question").fill("Lemonade now");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(lemonade.getByRole("button", { name: "Now", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(tea.getByRole("button", { name: "Now", exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByRole("button", { name: "Confirm and send" })).toBeDisabled();
    await page.locator("#guest-question").fill("Tea with mains");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(tea.getByRole("button", { name: "With mains", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Confirm and send" })).toBeEnabled();
    expect((await gaia.rows("orders").get()).empty).toBe(true);
  });
});

test.describe("rendered guest rejection reasons", () => {
  test.use({ dishes: ["starter"] });

  test("58 R25 R28 Table withholds the shared allergy rejection reason; Chat still shows it and asks staff", async ({ gaia }, info) => {
    const manager = await gaia.staff();
    await gaia.openTable(manager);
    const page = await phone(gaia);
    await page.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
    const card = page.locator(".guest-item").filter({ hasText: "Hummus" });
    await card.getByRole("button", { name: "Hummus" }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await sheet.getByRole("switch", { name: /Allergy flag for this dish/ }).click();
    await sheet.getByRole("button", { name: /Add to order/ }).click();
    await expect(sheet).toHaveCount(0);
    await openBill(page);
    await page.getByRole("button", { name: "Confirm and send" }).click();
    await expect.poll(async () => (await gaia.rows("preparationTasks").get()).docs[0]?.get("status")).toBe("HELD");

    await manager.locator(".floor-head").getByRole("button", { name: "Refresh", exact: true }).click();
    await manager.getByRole("button", { name: /Table 12.*Orders/ }).click();
    await manager.getByLabel("Rejection reason").fill(reason);
    await manager.getByRole("button", { name: "Reject item" }).click();
    await expect.poll(async () => (await gaia.rows("preparationTasks").get()).docs[0]?.get("status")).toBe("CANCELLED");
    expect((await gaia.rows("preparationTasks").get()).docs[0]?.get("rejectedReason")).toBe(reason);

    await openTableView(page);
    await durableCapture(gaia, page, info, "table-rejection");
    await expect.soft(page.getByText("Not approved", { exact: true })).toBeVisible();
    await expect.soft(page.getByText(`Not approved: ${reason}`)).toHaveCount(0);
    await expect.soft(page.getByText(reason)).toHaveCount(0);
    await expect.soft(page.getByText("This item was not approved. You can ask staff.")).toBeVisible();
    await expect.soft(page.getByText(/From the menu:/)).toHaveCount(0);
    await page.locator(".guest-person").filter({ hasText: "Dana" }).click();
    await expect.soft(page.locator(".guest-order-detail")).toContainText("Not approved");
    await expect.soft(page.locator(".guest-order-detail")).not.toContainText(reason);

    await openChat(page);
    await expect(page.locator(".guest-chat-held")).toContainText(`Not approved: ${reason}`);
    await expect(page.locator(".guest-chat-held")).toContainText("This item was not approved. You can ask staff.");
    await expect(page.locator(".guest-chat-held")).not.toContainText("From the menu:");
    await durableCapture(gaia, page, info, "chat-rejection");
  });
});
