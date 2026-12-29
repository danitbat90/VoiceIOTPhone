import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StationPairing, stationLinkUrl, type StationPairingServices } from "./StationPairing";

const SECRET = "a".repeat(64);
const NEXT = "b".repeat(64);

describe("StationPairing", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
  });

  function button(name: string) {
    return [...host.querySelectorAll("button")].find((node) => node.textContent === name);
  }

  async function render(services: Partial<StationPairingServices>, { allowCreate = false, locale = "en", allowReplace = false } = {}) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(<StationPairing allowCreate={allowCreate} allowReplace={allowReplace} restaurantId="restaurant-a" branchId="branch-a" locale={locale} services={{
        origin: "https://voiceiotwaiter.web.app",
        path: "/manager/",
        listStations: async () => [{ id: "grill", name: "Grill" }],
        listDevices: async () => [],
        confirm: () => true,
        createQrSvg: async (url) => `<svg data-url="${url}"></svg>`,
        copyText: vi.fn(async () => undefined),
        openLink: vi.fn(),
        revokeDevice: vi.fn(async () => undefined),
        ...services,
      }} />);
    });
    await act(async () => { button("Manage station tablets")?.click(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
  }

  it("shows Arabic station pairing labels", async () => {
    await render({}, { locale: "ar" });
    expect(host.textContent).toContain("إدارة أجهزة المحطات");
    await act(async () => { button("إدارة أجهزة المحطات")?.click(); });
    await act(async () => { await Promise.resolve(); });
    expect(host.textContent).toContain("إنشاء رابط لمرة واحدة");
  });

  it("creates a branch station and selects it for pairing", async () => {
    const createStation = vi.fn(async () => ({ id: "pastry", name: "Pastry" }));
    await render({ createStation }, { allowCreate: true });
    const input = host.querySelector<HTMLInputElement>("form input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, " Pastry ");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { button("Add station")?.click(); });
    expect(createStation).toHaveBeenCalledWith({ restaurantId: "restaurant-a", branchId: "branch-a", name: "Pastry", stationType: "KITCHEN" });
    expect(host.querySelector<HTMLSelectElement>("label:has(option[value=grill]) select")?.value).toBe("pastry");
  });

  it("builds a station URL without putting the secret on the query string", () => {
    const url = stationLinkUrl("https://voiceiotwaiter.web.app", "/manager/", SECRET);
    expect(url).toBe(`https://voiceiotwaiter.web.app/manager/#station=${SECRET}`);
    expect(url).not.toContain("?station=");
  });

  it("lets a manager copy and open a station link, then replace access", async () => {
    const createInvite = vi.fn(async (input: { replace?: boolean }) => ({ secret: input.replace ? NEXT : SECRET }));
    const copyText = vi.fn(async () => undefined);
    const openLink = vi.fn();
    const confirm = vi.fn(() => true);
    await render({ createInvite, copyText, openLink, confirm, listDevices: async () => [{ id: "device-old", mode: "KITCHEN", stationId: "grill", online: true, lastSeenMs: 1 }] }, { allowReplace: true });
    const station = host.querySelectorAll("select")[1] as HTMLSelectElement;
    await act(async () => {
      station.value = "grill";
      station.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => { button("Create one-time link")?.click(); });
    expect(createInvite).toHaveBeenCalledWith({ restaurantId: "restaurant-a", branchId: "branch-a", mode: "KITCHEN", stationId: "grill" });
    expect(host.querySelector("input")?.getAttribute("value") ?? (host.querySelector("input") as HTMLInputElement).value).toContain(SECRET);
    await act(async () => { button("Copy link")?.click(); });
    expect(copyText).toHaveBeenCalledWith(`https://voiceiotwaiter.web.app/manager/#station=${SECRET}`);
    await act(async () => { button("Open link")?.click(); });
    expect(openLink).toHaveBeenCalledWith(`https://voiceiotwaiter.web.app/manager/#station=${SECRET}`);
    await act(async () => { button("Replace station link")?.click(); });
    expect(confirm).toHaveBeenCalled();
    expect(createInvite).toHaveBeenLastCalledWith({
      restaurantId: "restaurant-a", branchId: "branch-a", mode: "KITCHEN", stationId: "grill", replace: true,
    });
    expect((host.querySelector("input") as HTMLInputElement).value).toContain(NEXT);
    expect(host.textContent).not.toContain(SECRET);
  });

  it("requests an existing reusable station address and rotates it with persistent mode", async () => {
    const createInvite = vi.fn(async (input: { replace?: boolean }) => ({ secret: input.replace ? NEXT : SECRET }));
    await render({ createInvite }, { allowReplace: true });
    const station = host.querySelectorAll("select")[1] as HTMLSelectElement;
    await act(async () => {
      station.value = "grill";
      station.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => { button("Get station link")?.click(); });
    expect(createInvite).toHaveBeenLastCalledWith({
      restaurantId: "restaurant-a", branchId: "branch-a", mode: "KITCHEN", stationId: "grill", persistent: true,
    });
    expect(host.textContent).toContain("Station address, valid until replaced");
    await act(async () => { button("Replace station link")?.click(); });
    expect(createInvite).toHaveBeenLastCalledWith({
      restaurantId: "restaurant-a", branchId: "branch-a", mode: "KITCHEN", stationId: "grill", replace: true, persistent: true,
    });
    expect((host.querySelector("input") as HTMLInputElement).value).toContain(NEXT);
  });
});
