import { expect, test } from "@playwright/test";

const expectedProject = "voiceiotwaiter";
const expectedOrigin = "https://voiceiotwaiter.web.app";

test("S00 hosted origin and Firebase project match the authorized target", async ({ page }) => {
  await page.goto(`${expectedOrigin}/manager/`);
  await expect(page).toHaveURL(new RegExp(`^${expectedOrigin}/manager/?`));
  const html = await page.content();
  expect(html).toContain("/manager/assets/");

  const requests: string[] = [];
  page.on("request", request => requests.push(request.url()));
  await page.reload();
  await expect(page.getByRole("heading", { name: /Welcome back|ברוכים השבים/ })).toBeVisible();

  const hosts = [...new Set(requests.map(url => {
    try { return new URL(url).host; } catch { return ""; }
  }).filter(Boolean))];
  expect(hosts.some(host => host.includes("localhost") || host.includes("127.0.0.1"))).toBe(false);
  expect(hosts.some(host => host.includes("voiceiotwaiter") || host.includes("googleapis.com") || host.includes("gstatic.com") || host.includes("google.com") || host.includes("recaptcha"))).toBe(true);

  const bundle = requests.find(url => url.includes("/manager/assets/") && url.endsWith(".js"));
  expect(bundle).toBeTruthy();
  const js = await (await fetch(bundle!)).text();
  expect(js).toContain(expectedProject);
  expect(js).not.toContain("demo-voice-iot-waiter");
  expect(js).toContain("europe-west1");
});

test("S00b guest hosting is served from the same origin", async ({ page }) => {
  await page.goto(`${expectedOrigin}/g/`);
  await expect(page.getByRole("heading", { name: /Welcome|ברוכים הבאים|أهلا/ })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(/not valid|לא תקף|غير صالح/);
});
