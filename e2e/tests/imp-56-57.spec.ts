import type { Actor } from "../client";
import { managerUrl } from "../emulator";
import { expect, test, type Gaia } from "../fixtures";
import { code, diner, entry, open, scope, task, visit } from "../journey";

/** Pairs a Runner tablet from a callable invite, independent of the station settings form. */
async function runnerTablet(gaia: Gaia, manager: Actor) {
  const { secret } = await manager.call("createStationInvite", { ...scope(gaia), stationId: "", mode: "RUNNERS" });
  const page = await gaia.scan("en");
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto(`${managerUrl}#station=${secret}`);
  await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("button", { name: "Connect this tablet" }).click();
  await page.locator(".station-board").waitFor({ timeout: 40_000 });
  return page;
}

test.describe("IMP-57 moved visit", () => {
  test.use({ dishes: ["starter"], extraTable: true });

  test("IMP-57 moved guest reloads into the same visit and the runner sees moved jobs", async ({ gaia }) => {
    const { manager, sessionId, session } = await open(gaia);
    const phone = await gaia.scan("en");
    await gaia.join(phone, "Dana");
    await expect(phone.locator(".guest-table")).toContainText("12");
    const helper = await diner(gaia, "Noam");
    await helper.order(["starter"]);
    await helper.call("requestGuestService", { sessionId, kind: "WATER" });
    const { intentId } = await helper.cash();
    const runner = await runnerTablet(gaia, manager);
    const board = runner.locator(".station-board");
    const jobs = runner.locator(".station-list .station-job");
    await expect(jobs).toHaveCount(2);
    await expect(runner.locator(".station-moved")).toHaveCount(0);

    await manager.call("seatWaitlistParty", { action: "MOVE_TABLE", sessionId, fromTableId: gaia.tableId, toTableId: gaia.extraTableId });

    for (const [locale, dir] of [["en", "ltr"], ["he", "rtl"]] as const) {
      await phone.evaluate((value) => localStorage.setItem("voice-iot-locale", value), locale);
      await phone.reload();
      await expect(phone.locator("#guest-chat")).toBeVisible();
      await expect(phone.locator(".guest-table")).toContainText("14");
      expect(await phone.locator(".guest-table").evaluate((node) => getComputedStyle(node).direction)).toBe(dir);
      await gaia.capture(phone, `moved-guest-${locale}`);
    }
    expect((await session.collection("participants").get()).size).toBe(2);
    expect((await gaia.rows("tableSessions").get()).size).toBe(1);

    const stranger = await gaia.scan("en");
    await expect(stranger.getByText("The table is not open yet")).toBeVisible();
    await expect(stranger.locator(".guest-join")).toContainText("12");
    await expect(stranger.locator(".guest-join")).not.toContainText("Dana");
    await expect(stranger.locator("#guest-chat")).toHaveCount(0);
    await gaia.capture(stranger, "stranger-old-link");
    const other = await gaia.actor();
    const { publicToken } = entry(gaia, "Ben");
    expect((await other.call("getGuestTablePreview", { publicToken })).movedVisit).toBeUndefined();
    await expect(other.call("joinOrCreateTableSession", { publicToken, resumeMovedVisit: true })).rejects.toMatchObject(code("failed-precondition"));
    expect((await session.collection("participants").get()).size).toBe(2);

    await expect(runner.locator(".station-list .station-moved")).toHaveCount(2, { timeout: 30_000 });
    for (const [label, dir, badge] of [["English", "ltr", "Moved from 12"], ["עברית", "rtl", "הועבר מ 12"]] as const) {
      await runner.getByRole("button", { name: label, exact: true }).click();
      await expect(board).toHaveAttribute("dir", dir);
      await expect(jobs.locator(".station-job-main > strong")).toHaveText(["14", "14"]);
      await expect(runner.locator(".station-list .station-moved")).toHaveText([badge, badge]);
      await gaia.capture(runner, `moved-runner-${dir}`);
    }
    await runner.getByRole("button", { name: "English", exact: true }).click();
    await jobs.filter({ hasText: "Cash" }).click();
    const doneCash = runner.locator(".station-done button").filter({ hasText: "Cash" });
    await doneCash.click();
    await expect(jobs.filter({ hasText: "Cash" }).locator(".station-moved")).toHaveText("Moved from 12");
    const intents = await gaia.rows("paymentIntents").where("status", "==", "OPEN").get();
    expect(intents.docs.map((doc) => doc.get("replacesIntentId"))).toEqual([intentId]);
  });
});

test.describe("IMP-56 runner transitions", () => {
  test.use({ dishes: ["starter"] });

  test("IMP-56 runner serve and undo keep one card for the task", async ({ gaia }, info) => {
    const { manager, guest } = await visit(gaia);
    const runner = await runnerTablet(gaia, manager);
    await runner.getByRole("button", { name: "English", exact: true }).click();
    const food = await task(gaia, (await guest.order(["starter"])).orderId);
    await manager.call("advancePreparationTask", { taskId: food.id, status: "READY" });
    const pickup = runner.locator(".station-list .station-job");
    const done = runner.locator(".station-done button");
    await expect(pickup).toHaveCount(1);
    await runner.evaluate(() => {
      const states: string[] = [];
      (window as unknown as { qaStates: string[] }).qaStates = states;
      const record = () => {
        const state = `${document.querySelectorAll(".station-list .station-job").length}/${document.querySelectorAll(".station-done button").length}`;
        if (states.at(-1) !== state) states.push(state);
      };
      record();
      new MutationObserver(record).observe(document.querySelector(".station-board")!, { childList: true, subtree: true });
    });
    await pickup.click();
    await expect(done).toHaveCount(1);
    await expect(pickup).toHaveCount(0);
    expect((await food.get()).get("status")).toBe("SERVED");
    await done.click();
    await expect(pickup).toHaveCount(1);
    await expect(done).toHaveCount(0);
    expect((await food.get()).get("status")).toBe("READY");
    const states = await runner.evaluate(() => (window as unknown as { qaStates: string[] }).qaStates);
    await info.attach("transition-states", { body: states.join(" -> "), contentType: "text/plain" });
    console.log(`IMP-56 transition states: ${states.join(" -> ")}`);
    expect(states.filter((state) => state === "1/1" || state.startsWith("2") || state.endsWith("/2"))).toEqual([]);
    await runner.getByRole("button", { name: "עברית", exact: true }).click();
    await expect(runner.locator(".station-board")).toHaveAttribute("dir", "rtl");
    await expect(pickup).toHaveCount(1);
  });
});
