import { test as base, expect, type Browser, type Page, type TestInfo } from "@playwright/test";
import { createVenue, localOrigins, managerUrl, type Staff, type Dish } from "./emulator";
import { clientPool } from "./client";

export { expect };

async function setup(browser: Browser, info: TestInfo, dishes?: Dish[], extraTable = false, syntheticPayPlus = false) {
  const tenant = await createVenue(dishes, extraTable, syntheticPayPlus);
  const clients = clientPool(tenant);
  const { accounts, credentials, cleanup, ...venue } = tenant;
  const pages = new Map<Page, string>();
  const tracing = new Set<Page>();
  const registrations: Promise<void>[] = [];

  async function open(label: string, mobile: boolean) {
    const page = await browser.newPage({
      locale: "en-US", serviceWorkers: "block",
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 900 },
      isMobile: mobile, hasTouch: mobile,
    });
    pages.set(page, `${label}-${pages.size + 1}`);
    page.setDefaultTimeout(20_000);
    await page.route("**/*", route => localOrigins.has(new URL(route.request().url()).origin)
      ? route.continue() : route.abort("blockedbyclient"));
    await page.routeWebSocket("**/*", socket => {
      const url = new URL(socket.url());
      if (url.protocol === "ws:" && localOrigins.has(`http://${url.host}`)) socket.connectToServer();
      else void socket.close();
    });
    page.on("response", response => {
      const url = new URL(response.url());
      if (url.origin !== "http://127.0.0.1:9099" || !url.pathname.endsWith("accounts:signUp") ||
          response.request().method() !== "POST" || !response.ok()) return;
      // Track only fresh anonymous users created by this isolated browser.
      registrations.push(response.json().then(({ localId, email }) => {
        if (localId && !email) accounts.add(localId);
      }));
    });
    return page;
  }

  async function trace(page: Page) {
    await page.context().tracing.start({ screenshots: true, snapshots: false, sources: false });
    tracing.add(page);
  }

  async function login(role: Staff) {
    const page = await open(role, false);
    await page.goto(managerUrl);
    await page.getByRole("button", { name: "English" }).click();
    const form = page.locator("form.login");
    try {
      await form.locator("#email").fill(credentials[role].email);
      await form.locator("#password").fill(credentials[role].password);
      await form.locator('button[type="submit"]').click();
      await page.locator(".platform-topbar").waitFor();
    } catch {
      throw new Error(`Local ${role} sign-in failed`);
    }
    return page;
  }

  async function staff(role: Staff = "manager") {
    const page = await login(role);
    await trace(page);
    return page;
  }

  async function station(mode: "kitchen" | "bar" | "runners" | "hostess") {
    // Use a separate manager browser, never tracing the one-time enrollment link.
    const issuer = await login("manager");
    const tablet = await open(mode, false);
    let step = "opening station settings";
    try {
      await issuer.getByRole("button", { name: "Stations", exact: true }).click();
      await issuer.getByRole("button", { name: "Manage station tablets" }).click();
      await issuer.getByLabel("Display", { exact: false }).selectOption(mode.toUpperCase());
      if (mode === "kitchen" || mode === "bar") {
        step = "selecting preparation station";
        await issuer.getByLabel("Preparation station").selectOption(venue.stations[mode], { timeout: 40_000 });
      }
      step = "creating the one-time link";
      await issuer.getByRole("button", { name: "Create one-time link" }).click();
      const field = issuer.getByLabel("Tablet link valid for 10 minutes");
      await expect.poll(async () => (await field.inputValue()).startsWith(`${managerUrl}#station=`), { timeout: 40_000 }).toBe(true);
      const link = await field.inputValue();
      if (!link.startsWith(`${managerUrl}#station=`)) throw new Error("Unexpected station destination");
      step = "opening the station link";
      await tablet.goto(link);
      await tablet.getByRole("button", { name: "English" }).click();
      step = "connecting the tablet";
      await tablet.getByRole("button", { name: "Connect this tablet" }).click();
      await tablet.locator(".platform-topbar").waitFor({ timeout: 40_000 });
    } catch {
      throw new Error(`Local ${mode} station pairing failed while ${step}`);
    } finally {
      await issuer.context().close();
    }
    await trace(tablet);
    return tablet;
  }

  async function scan(savedLocale?: "en" | "he" | "ar" | "fr" | "es" | "ru", theme?: "light" | "dark") {
    const page = await open("phone", true);
    if (theme) await page.addInitScript(value => {
      if (!localStorage.getItem("voice-iot-theme")) localStorage.setItem("voice-iot-theme", value);
    }, theme);
    if (savedLocale) await page.addInitScript(locale => {
      if (!localStorage.getItem("voice-iot-locale")) localStorage.setItem("voice-iot-locale", locale);
    }, savedLocale);
    await page.goto(venue.guestUrl);
    await trace(page);
    return page;
  }

  async function join(page: Page, name: string, language = "English") {
    await page.getByRole("button", { name: language, exact: true }).click();
    await page.locator("#guest-display-name").fill(name);
    await page.locator('.guest-join-card button[type="submit"]').click();
    await expect(page.locator("#guest-chat")).toBeVisible();
  }

  async function openTable(manager: Page, seats = 4) {
    await manager.getByRole("button", { name: "Seating", exact: true }).click();
    await manager.locator(".seating-table").filter({ hasText: "12" }).click();
    const dialog = manager.getByRole("dialog");
    await dialog.getByRole("spinbutton").fill(String(seats));
    await dialog.getByRole("button", { name: "Open table for guests" }).click();
    await expect.poll(async () => (await venue.table.get()).get("activeTableSessionId")).toBeTruthy();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await manager.getByRole("button", { name: "Back to tables" }).click();
    await expect(manager.getByRole("button", { name: /Table 12.*Orders/ })).toBeVisible();
  }

  async function capture(page: Page, label: string) {
    const path = info.outputPath(`${label}.png`);
    await page.screenshot({ path, fullPage: true, animations: "disabled", mask: [
      page.locator("#email, #password, .seating-qr, input[readonly], .resource-list p"),
    ] });
    await info.attach(`${label}.png`, { path, contentType: "image/png" });
  }

  async function dispose() {
    const failed = info.status !== info.expectedStatus;
    try {
      for (const [page, name] of pages) {
        if (page.isClosed()) continue;
        if (failed) await capture(page, `failure-${name}`).catch(() => {});
        if (tracing.has(page)) {
          const path = info.outputPath(`${name}-trace.zip`);
          await page.context().tracing.stop(failed ? { path } : {});
          if (failed) await info.attach(`${name}-trace`, { path, contentType: "application/zip" });
        }
      }
    } finally {
      try {
        await Promise.all([...pages.keys()].map(page => page.context().close()));
        await Promise.all(registrations);
      } finally {
        try { await clients.close(); } finally { await cleanup(); }
      }
    }
  }

  return { gaia: { ...venue, actor: clients.actor, staff, station, scan, join, openTable, capture }, dispose };
}

export type Gaia = Awaited<ReturnType<typeof setup>>["gaia"];
export const test = base.extend<{ gaia: Gaia; dishes: Dish[] | undefined; extraTable: boolean; syntheticPayPlus: boolean }>({
  dishes: [undefined, { option: true }],
  extraTable: [false, { option: true }],
  syntheticPayPlus: [false, { option: true }],
  gaia: async ({ browser, dishes, extraTable, syntheticPayPlus }, use, info) => {
    const { gaia, dispose } = await setup(browser, info, dishes, extraTable, syntheticPayPlus);
    try {
      await use(gaia);
    } finally {
      await dispose();
    }
  },
});
