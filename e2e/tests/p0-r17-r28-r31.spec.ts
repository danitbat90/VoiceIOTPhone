import { expect, test } from "../fixtures";
import { code, line, phone, visit } from "../journey";

async function openMenu(page: import("@playwright/test").Page) {
  await page.getByRole("navigation").getByRole("button", { name: "Menu", exact: true }).click();
}

async function openBill(page: import("@playwright/test").Page) {
  await page.getByRole("navigation").getByRole("button", { name: /Bill/ }).click();
}

async function openChat(page: import("@playwright/test").Page) {
  await page.getByRole("navigation").getByRole("button", { name: "Chat", exact: true }).click();
  await expect(page.locator("#guest-chat")).toBeVisible();
}

async function openTableView(page: import("@playwright/test").Page) {
  await page.getByRole("navigation").getByRole("button", { name: "Table", exact: true }).click();
}

test.describe("rendered allergen safety", () => {
  test.use({ dishes: ["starter", "shared"] });

  test("59 R17 hide-allergens is session-only, free text stays private, and UNKNOWN dishes remain visible", async ({ gaia }) => {
    const manager = await gaia.staff();
    await gaia.openTable(manager);
    await gaia.table.firestore.doc(`menuItems/${gaia.items.starter}`).update({
      allergens: ["sesame"], allergenDataStatus: "VERIFIED",
    });
    await gaia.table.firestore.doc(`menuItems/${gaia.items.shared}`).update({
      allergens: [], allergenDataStatus: "UNKNOWN",
    });

    const dana = await phone(gaia, "Dana");
    const mia = await phone(gaia, "Mia");
    await openMenu(dana);
    await dana.getByRole("button", { name: "Hide my allergens" }).click();
    await dana.getByRole("region", { name: "Allergens to hide" }).getByLabel("Sesame").check();
    await expect(dana.locator(".guest-item").filter({ hasText: "Hummus" })).toHaveCount(0);
    await expect(dana.locator(".guest-item").filter({ hasText: "Fries" })).toBeVisible();
    await expect(dana.getByText("Allergens not verified — check with staff")).toBeVisible();
    await expect(dana.getByText("Remaining unverified or empty allergen dishes are not proven safe.")).toBeVisible();
    expect(await dana.evaluate(() => JSON.stringify(localStorage))).not.toMatch(/sesame/i);

    const card = dana.locator(".guest-item").filter({ hasText: "Fries" });
    await card.getByRole("button", { name: "Fries" }).click();
    const sheet = dana.getByRole("dialog");
    await sheet.getByRole("switch", { name: /Allergy flag for this dish/ }).click();
    const note = sheet.getByLabel("Other allergy (unverified)");
    await expect(note).toHaveAttribute("maxlength", "160");
    await note.fill("Poppy seed");
    await sheet.getByRole("button", { name: /Add to order/ }).click();
    await dana.getByRole("button", { name: "Review", exact: true }).click();
    await dana.getByRole("button", { name: "Confirm and send" }).click();
    await expect.poll(async () => (await gaia.rows("preparationTasks").get()).docs[0]?.get("status")).toBe("HELD");

    await openTableView(mia);
    await expect(mia.getByText("Poppy seed")).toHaveCount(0);
    await manager.locator(".floor-head").getByRole("button", { name: "Refresh", exact: true }).click();
    await manager.getByRole("button", { name: /Table 12.*Orders/ }).click();
    await expect(manager.getByText(/Poppy seed/)).toBeVisible();

    const kitchen = await gaia.station("kitchen");
    await expect(kitchen.getByText("צ׳יפס")).toHaveCount(0);
    await expect(kitchen.getByText("חומוס")).toHaveCount(0);
  });
});

test.describe("rendered approval decisions", () => {
  test.use({ dishes: ["starter"] });

  test("60 R28 reject requires a reason, Chat shows it, and stations stay blocked while held", async ({ gaia }) => {
    const manager = await gaia.staff();
    await gaia.openTable(manager);
    const dana = await phone(gaia, "Dana");
    const mia = await phone(gaia, "Mia");
    await openMenu(dana);
    const card = dana.locator(".guest-item").filter({ hasText: "Hummus" });
    await card.getByRole("button", { name: "Hummus" }).click();
    const sheet = dana.getByRole("dialog");
    await sheet.getByRole("switch", { name: /Allergy flag for this dish/ }).click();
    await sheet.getByRole("button", { name: /Add to order/ }).click();
    await dana.getByRole("button", { name: "Review", exact: true }).click();
    await dana.getByRole("button", { name: "Confirm and send" }).click();
    await expect.poll(async () => (await gaia.rows("preparationTasks").get()).docs[0]?.get("status")).toBe("HELD");

    const kitchen = await gaia.station("kitchen");
    await expect(kitchen.getByText("חומוס")).toHaveCount(0);

    await manager.locator(".floor-head").getByRole("button", { name: "Refresh", exact: true }).click();
    await manager.getByRole("button", { name: /Table 12.*Orders/ }).click();
    await expect(manager.getByRole("button", { name: "Reject item" })).toBeDisabled();
    await manager.getByLabel("Rejection reason").fill("Cannot confirm ingredients");
    await manager.getByRole("button", { name: "Reject item" }).click();
    await expect.poll(async () => (await gaia.rows("preparationTasks").get()).docs[0]?.get("status")).toBe("CANCELLED");

    await openChat(dana);
    await expect(dana.locator(".guest-chat-held")).toContainText("Not approved: Cannot confirm ingredients");
    await expect(dana.locator(".guest-chat-held")).toContainText("This item was not approved. You can ask staff.");
    await openTableView(mia);
    await expect(mia.getByText("Cannot confirm ingredients")).toHaveCount(0);
    await openBill(dana);
    await expect(dana.getByText("Not charged")).toBeVisible();
    await expect(dana.getByRole("button", { name: "Pay my share" })).toHaveCount(0);
  });
});

test.describe("rendered shared allocation", () => {
  test.use({ dishes: ["shared"] });

  test("61 R31 For the table requires an explicit split, 4000 agorot sum, and lock after reserve", async ({ gaia }) => {
    const manager = await gaia.staff();
    await gaia.openTable(manager, 4);
    const dana = await phone(gaia, "Dana");
    await phone(gaia, "Mia");
    await phone(gaia, "Noa");

    await openMenu(dana);
    const card = dana.locator(".guest-item").filter({ hasText: "Fries" });
    await card.getByRole("button", { name: "Fries" }).click();
    const sheet = dana.getByRole("dialog");
    await sheet.getByRole("button", { name: "For the table" }).click();
    await sheet.getByRole("button", { name: /Add to order/ }).click();
    await expect(dana.getByText("Who shares this dish?")).toBeVisible();
    await expect(dana.getByRole("button", { name: "Confirm and send" })).toBeDisabled();
    await dana.getByRole("radio", { name: "All guests" }).check();
    await dana.getByRole("button", { name: "Save split" }).click();
    await expect(dana.getByRole("button", { name: "Confirm and send" })).toBeEnabled();
    await dana.getByRole("button", { name: "Confirm and send" }).click();

    await expect.poll(async () => (await gaia.rows("orders").get()).size).toBe(1);
    const order = (await gaia.rows("orders").get()).docs[0];
    expect(order.get("shared")).toBe(true);
    expect(order.get("allocationMode")).toBe("ALL");
    const sessionId = String(order.get("tableSessionId"));
    const people = (await gaia.table.firestore.collection(`tableSessions/${sessionId}/participants`).get()).docs;
    const roster = people.map((row) => row.id).sort();
    const danaId = people.find((row) => row.get("displayName") === "Dana")?.id;
    expect(roster).toHaveLength(3);
    expect(danaId).toBeTruthy();
    const amountMinor = Number(order.get("lines")?.[0]?.unitPriceMinor ?? 0) * Number(order.get("lines")?.[0]?.quantity ?? 0);
    expect(amountMinor).toBe(4000);
    const shares = roster.map((_, index) => Math.floor(amountMinor / roster.length) + Number(index < amountMinor % roster.length));
    expect(shares.sort((a, b) => b - a)).toEqual([1334, 1333, 1333]);
    expect(shares.reduce((sum, share) => sum + share, 0)).toBe(4000);

    await openTableView(dana);
    await dana.getByRole("button", { name: "Change split" }).click();
    await dana.getByRole("radio", { name: "Selected guests" }).check();
    await dana.getByRole("checkbox", { name: "Dana" }).check();
    await dana.getByRole("button", { name: "Save split" }).click();
    await expect.poll(async () => {
      const next = (await gaia.rows("orders").get()).docs[0];
      return { mode: next.get("allocationMode"), ids: next.get("allocationParticipantIds") ?? [] };
    }).toEqual({ mode: "SUBSET", ids: [danaId] });

    await dana.getByRole("button", { name: "Change split" }).click();
    await dana.getByRole("radio", { name: "All guests" }).check();
    await dana.getByRole("button", { name: "Save split" }).click();
    await expect.poll(async () => (await gaia.rows("orders").get()).docs[0].get("allocationMode")).toBe("ALL");
    await openBill(dana);
    await expect.poll(async () => dana.locator("body").innerText()).toMatch(/Dana[\s\S]{0,120}13[.,]3[34]/);
    await expect(dana.getByRole("button", { name: "Pay my share" })).toBeEnabled();
    await dana.getByRole("button", { name: "Pay my share" }).click();
    const cash = dana.getByRole("button", { name: /Call runner for Cash/ });
    await expect(cash).toBeVisible();
    await expect(cash).toHaveText(/13[.,]3[34]/);
    await cash.click();
    await expect(dana.getByText("Cash requested. A runner will collect it.")).toBeVisible();
    await expect.poll(async () => (await gaia.rows("paymentIntents").get()).size).toBe(1);
    const reservedOrder = (await gaia.rows("orders").get()).docs[0];
    const accounts = (await gaia.rows("itemPaymentAccounts").get()).docs.map((row) => ({
      status: row.get("status"),
      tableSessionId: row.get("tableSessionId"),
      lines: row.get("lines"),
    }));
    const guestView = (await gaia.table.firestore.doc(`tableSessions/${sessionId}/guestView/current`).get()).data();
    expect({
      quantityReserved: Number(reservedOrder.get("lines")?.[0]?.quantityReserved ?? 0),
      shares: reservedOrder.get("lines")?.[0]?.shares ?? [],
      accounts,
      locked: guestView?.sharedItems?.[0]?.locked ?? null,
    }).toEqual(expect.objectContaining({
      accounts: [expect.objectContaining({ status: "RESERVED" })],
      locked: true,
    }));
    await expect(dana.getByText("Split locked: a share is reserved or paid")).toBeVisible();
    await openTableView(dana);
    await expect(dana.getByText("Split locked: a share is reserved or paid")).toBeVisible();
    await expect(dana.getByRole("button", { name: "Change split" })).toHaveCount(0);
  });
});

test("62 R31 silent shared submit without allocation fails", async ({ gaia }) => {
  const { guest } = await visit(gaia);
  await guest.save([line(gaia, "shared", { shared: true })]);
  await expect(guest.submit()).rejects.toMatchObject(code("invalid-argument"));
  expect((await gaia.rows("orders").get()).size).toBe(0);
});
