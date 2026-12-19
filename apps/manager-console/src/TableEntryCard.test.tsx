import type { TableEntryTokenResult, TableProfile, UserProfile } from "@voice-iot-waiter/firebase-data";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { platformLabels } from "./platformLabels";
import { TableEntryCard, type TableEntryServices } from "./TableEntryCard";

const TOKEN = "abcdefghijklmnopqrstuvwxyz0123456789ABCD";
const NEXT = "ZYXWVUTSRQPONMLKJIHGFEDCBA9876543210abcd";
const ORIGIN = "https://voiceiotwaiter.web.app";
const labels = platformLabels("en");

function table(overrides: Partial<TableProfile> = {}): TableProfile {
  return {
    id: "table-4",
    restaurantId: "restaurant-a",
    branchId: "branch-a",
    label: "4",
    active: true,
    area: null,
    posX: null,
    posY: null,
    publicToken: null,
    publicTokenState: null,
    ...overrides,
  };
}

function profile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    uid: "owner-a",
    role: "RESTAURANT_OWNER",
    displayName: "Owner",
    email: "owner@example.com",
    active: true,
    restaurantIds: ["restaurant-a"],
    restaurantId: null,
    branchId: null,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe("TableEntryCard", () => {
  let host: HTMLDivElement;
  let root: Root;

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
  });

  async function renderCard(
    row: TableProfile,
    actor: UserProfile,
    services: Partial<TableEntryServices>,
  ) {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root.render(
        <TableEntryCard
          table={row}
          branchName="Harbor"
          profile={actor}
          labels={labels}
          services={{ origin: ORIGIN, confirm: () => true, print: () => undefined, ...services }}
        />,
      );
    });
  }

  function button(name: string) {
    return [...host.querySelectorAll("button")].find((node) => node.textContent === name);
  }

  it("hides token controls from waiters, kitchen staff, and another branch", async () => {
    const services = { issue: vi.fn(), copyText: vi.fn(), createQrSvg: vi.fn() };
    for (const role of ["WAITER", "KITCHEN_EMPLOYEE", "HOSTESS"]) {
      await renderCard(table(), profile({ role: role as UserProfile["role"], restaurantId: "restaurant-a", branchId: "branch-a" }), services);
      expect(host.textContent).toBe("");
    }
    await renderCard(table(), profile({
      role: "SHIFT_MANAGER",
      restaurantIds: [],
      restaurantId: "restaurant-a",
      branchId: "branch-b",
    }), services);
    expect(host.textContent).toBe("");
    expect(services.issue).not.toHaveBeenCalled();
  });

  it.each(["PLATFORM_ADMIN", "SHIFT_MANAGER"] as const)("keeps seating separate from QR management for %s", async (role) => {
    const services = { issue: vi.fn(), copyText: vi.fn(), createQrSvg: vi.fn() };
    await renderCard(table({ publicToken: TOKEN, publicTokenState: "ACTIVE" }),
      profile({ role, restaurantId: "restaurant-a", branchId: "branch-a" }), services);
    expect(button("Open table for guests")).toBeDefined();
    expect(host.querySelectorAll("button")).toHaveLength(1);
    expect(host.querySelector("a")).toBeNull();
    expect(host.textContent).not.toContain(TOKEN);
    expect(services.createQrSvg).not.toHaveBeenCalled();
  });

  it("does not claim success for an issue response without a usable token", async () => {
    await renderCard(table(), profile(), { issue: async () => ({ tableId: "table-4", publicTokenState: "ACTIVE" }) });
    await act(async () => { button("Create guest link")?.click(); });
    expect(host.querySelector("[role=alert]")?.textContent).toBe(labels.entryFailed);
    expect(host.querySelector("[role=status]")).toBeNull();
    expect(host.querySelector("a")).toBeNull();
  });

  it("issues a link, shows the guest URL and QR, and copies that URL", async () => {
    const issue = vi.fn(async (): Promise<TableEntryTokenResult> => ({
      tableId: "table-4",
      publicToken: TOKEN,
      entryPath: `/g/${TOKEN}`,
      publicTokenState: "ACTIVE",
    }));
    const copyText = vi.fn(async () => undefined);
    const createQrSvg = vi.fn(async (url: string) => `<svg data-url="${url}"></svg>`);
    await renderCard(table(), profile(), { issue, copyText, createQrSvg });
    expect(host.textContent).toContain("No guest link yet");
    await act(async () => { button("Create guest link")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(issue).toHaveBeenCalledTimes(1);
    expect(issue).toHaveBeenCalledWith({ tableId: "table-4", action: "issue" });
    const url = `${ORIGIN}/g/${TOKEN}`;
    expect(host.textContent).toContain(url);
    expect(host.querySelector(".table-entry-qr")?.innerHTML).toContain(url);
    expect(host.querySelector("a[download]")?.getAttribute("download")).toBe("table-4.svg");
    expect(button("QR code for this table · PDF")).toBeDefined();
    expect(host.textContent).not.toContain("table-4");
    await act(async () => { button("Copy link")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(copyText).toHaveBeenCalledWith(url);
    expect(host.textContent).toContain("Link copied.");
  });

  it("disables, enables, revokes, and replaces without a second request while busy", async () => {
    const pending = deferred<TableEntryTokenResult>();
    const issue = vi.fn(() => pending.promise);
    const confirm = vi.fn(() => true);
    await renderCard(table({ publicToken: TOKEN, publicTokenState: "ACTIVE" }), profile(), {
      issue,
      confirm,
      createQrSvg: async (url) => `<svg data-url="${url}"></svg>`,
      copyText: async () => undefined,
    });
    await act(async () => { button("Disable link")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { button("Disable link")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(issue).toHaveBeenCalledTimes(1);
    expect(issue).toHaveBeenCalledWith({ tableId: "table-4", action: "disable" });
    await act(async () => {
      pending.resolve({ tableId: "table-4", publicTokenState: "DISABLED" });
    });
    expect(host.textContent).toContain("Guest link disabled.");

    issue.mockResolvedValueOnce({ tableId: "table-4", publicTokenState: "ACTIVE" });
    await act(async () => { button("Enable link")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(issue).toHaveBeenLastCalledWith({ tableId: "table-4", action: "enable" });

    issue.mockResolvedValueOnce({ tableId: "table-4", publicTokenState: "REVOKED" });
    await act(async () => { button("Revoke link")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(confirm).toHaveBeenCalled();
    expect(issue).toHaveBeenLastCalledWith({ tableId: "table-4", action: "revoke" });
    expect(button("Enable link")).toBeUndefined();

    issue.mockResolvedValueOnce({
      tableId: "table-4",
      publicToken: NEXT,
      entryPath: `/g/${NEXT}`,
      publicTokenState: "ACTIVE",
    });
    await act(async () => { button("Replace guest link")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(issue).toHaveBeenLastCalledWith({ tableId: "table-4", action: "issue" });
    expect(host.textContent).toContain(`${ORIGIN}/g/${NEXT}`);
    expect(host.textContent).toContain("Guest link replaced.");
  });

  it("shows a permission error and does not invent a link", async () => {
    const issue = vi.fn(async () => {
      const error = new Error("Caller cannot manage this table.") as Error & { code: string };
      error.code = "functions/permission-denied";
      throw error;
    });
    await renderCard(table(), profile(), { issue, createQrSvg: vi.fn(), copyText: vi.fn() });
    await act(async () => { button("Create guest link")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(host.querySelector("[role=alert]")?.textContent).toBe(labels.entryDenied);
    expect(host.querySelector(".table-entry-qr")).toBeNull();
  });

  it("opens a table once while the request is in flight and hides the action from a waiter", async () => {
    const pending = deferred<{ sessionId: string; sessionCreated: boolean }>();
    const openTable = vi.fn(() => pending.promise);
    await renderCard(table(), profile({
      role: "SHIFT_MANAGER",
      restaurantIds: [],
      restaurantId: "restaurant-a",
      branchId: "branch-a",
    }), { openTable, issue: vi.fn(), createQrSvg: vi.fn(), copyText: vi.fn() });
    await act(async () => { button("Open table for guests")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(openTable).not.toHaveBeenCalled();
    const limit = host.querySelector('input[name="guestLimit"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(limit, "4");
      limit.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { button("Open table for guests")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { button("Open table for guests")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(openTable).toHaveBeenCalledTimes(1);
    expect(openTable).toHaveBeenCalledWith({ tableId: "table-4", guestLimit: 4 });
    await act(async () => { pending.resolve({ sessionId: "session-1", sessionCreated: true }); });
    expect(host.textContent).toContain("This table is open. Guests can join.");

    openTable.mockResolvedValueOnce({ sessionId: "session-1", sessionCreated: false });
    await act(async () => { button("Open table for guests")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(host.textContent).toContain("This table is already open.");

    await renderCard(table(), profile({ role: "WAITER" as UserProfile["role"], restaurantId: "restaurant-a", branchId: "branch-a" }), { openTable });
    expect(host.textContent).toBe("");
    expect(openTable).toHaveBeenCalledTimes(2);
  });

  it("downloads a table QR PDF and keeps print available for the owner", async () => {
    const downloadPdf = vi.fn();
    const print = vi.fn();
    const buildPdf = vi.fn(async (pages: Array<{ title: string; svg: string }>) => {
      expect(pages[0]?.title).toContain("4");
      expect(pages[0]?.svg).toContain("<svg");
      return new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    });
    await renderCard(table({ publicToken: TOKEN, publicTokenState: "ACTIVE" }), profile(), {
      createQrSvg: async (url) => `<svg data-url="${url}"></svg>`,
      copyText: async () => undefined,
      downloadPdf,
      buildPdf,
      print,
    });
    await act(async () => { await Promise.resolve(); });
    await act(async () => { button("Print QR")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(print).toHaveBeenCalledTimes(1);
    await act(async () => { button("QR code for this table · PDF")?.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(buildPdf).toHaveBeenCalledTimes(1);
    expect(downloadPdf).toHaveBeenCalledWith("table-4.pdf", expect.any(Uint8Array));
  });

  it("hides PDF and SVG export from a shift manager", async () => {
    await renderCard(table({ publicToken: TOKEN, publicTokenState: "ACTIVE" }), profile({
      role: "SHIFT_MANAGER",
      restaurantIds: [],
      restaurantId: "restaurant-a",
      branchId: "branch-a",
    }), { issue: vi.fn(), copyText: vi.fn(), createQrSvg: vi.fn(), downloadPdf: vi.fn(), buildPdf: vi.fn() });
    expect(host.querySelector("a[download]")).toBeNull();
    expect(button("QR code for this table · PDF")).toBeUndefined();
    expect(button("Replace guest link")).toBeUndefined();
  });

  it("uses Russian labels for the same actions", () => {
    expect(platformLabels("ru").entryIssue).toBe("Создать ссылку для гостей");
    expect(platformLabels("he").entryLinks).toBe("קישורי כניסה לאורחים");
  });
});
