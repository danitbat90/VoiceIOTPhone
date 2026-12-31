import { I18nProvider, ThemeProvider } from "@voice-iot-waiter/i18n";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { GuestEntryServices, GuestJoinResult } from "./entryFlow";
import { JoinTableScreen } from "./JoinTableScreen";

const token = "b".repeat(43);
const table = {
  restaurantName: "Harbor House", branchName: "Port Branch", tableLabel: "12",
  status: "OPEN" as const, joinedGuests: ["Dana", "Noam"], ownDisplayName: null, logoUrl: null,
};
const visit: GuestJoinResult = { session: { ...table, id: "session", status: "OPEN" } };
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  localStorage.setItem("voice-iot-locale", "en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function render(publicToken: string | null, overrides: Partial<GuestEntryServices> = {}) {
  const services = {
    ensureAnonymous: vi.fn(async () => undefined),
    preview: vi.fn(async () => table),
    join: vi.fn(async () => visit),
    ...overrides,
  };
  const onJoined = vi.fn();
  await act(async () => {
    root.render(
      <I18nProvider>
        <ThemeProvider>
          <JoinTableScreen publicToken={publicToken} services={services} onJoined={onJoined} />
        </ThemeProvider>
      </I18nProvider>,
    );
  });
  return { services, onJoined };
}

it("IMP-14 retries a failed closed-table preview and shows the form without joining", async () => {
  vi.useFakeTimers();
  try {
    const preview = vi.fn<GuestEntryServices["preview"]>()
      .mockResolvedValueOnce({ ...table, status: "CLOSED", joinedGuests: [] })
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(table);
    const { services, onJoined } = await render(token, { preview });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(host.textContent).toContain("The table is not open yet");
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(host.querySelector("form")).toBeTruthy();
    expect(services.join).not.toHaveBeenCalled();
    expect(onJoined).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("previews the table and only joins after a name is entered and submitted", async () => {
  const { services, onJoined } = await render(token);
  expect(services.preview).toHaveBeenCalledWith(token);
  expect(host.textContent).toContain("Harbor House");
  expect(host.textContent).toContain("Dana");
  expect(host.textContent).toContain("Noam");
  expect(host.querySelectorAll(".guest-join-languages button")).toHaveLength(6);
  expect(host.textContent).toContain("Raw microphone audio is not stored");
  expect(host.textContent).toContain("Transcripts are kept only when the restaurant enables retention");
  expect(host.textContent).toContain("Transcripts are kept only when the restaurant enables retention");
  expect(services.join).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "  Dana  ");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); });
  expect(services.join).toHaveBeenCalledWith(token, "Dana", "en");
  expect(onJoined).toHaveBeenCalledWith(visit);
});

it("resumes a returning guest in the saved language", async () => {
  const saved = { ...visit, displayName: "Dana", language: "fr" };
  const { onJoined, services } = await render(token, {
    preview: async () => ({ ...table, ownDisplayName: "Dana" }),
    resumeVisit: async () => saved,
  });
  expect(onJoined).toHaveBeenCalledWith(saved);
  expect(services.join).not.toHaveBeenCalled();
  expect(localStorage.getItem("voice-iot-locale")).toBe("fr");
});

it.each(["resource-exhausted", "failed-precondition"])("keeps the typed name after %s", async (code) => {
  await render(token, {
    join: async () => { throw { code: "functions/" + code }; },
  });
  const input = host.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Dana");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => { host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); });
  if (code === "resource-exhausted") {
    expect(host.textContent).toContain("This table is full");
  } else {
    await act(async () => { host.querySelector<HTMLButtonElement>(".guest-join-primary")!.click(); });
  }
  expect(host.querySelector("input")?.value).toBe("Dana");
});

it("prefills only the returning guest's own name", async () => {
  const { services } = await render(token, { preview: async () => ({ ...table, ownDisplayName: "Dana" }) });
  expect(host.querySelector("input")?.value).toBe("Dana");
  expect(services.join).not.toHaveBeenCalled();
});

it("localizes the complete join form and sends the selected language", async () => {
  const { services } = await render(token, { preview: async () => ({ ...table, ownDisplayName: "Dana" }) });
  const select = async (language: string) => {
    const button = [...host.querySelectorAll("button")].find((item) => item.textContent === language)!;
    await act(async () => { button.click(); });
  };
  await select("Español");
  expect(host.textContent).toContain("Ya en la mesa");
  expect(host.textContent).toContain("Unirme a la mesa");
  await select("Français");
  expect(host.textContent).toContain("Déjà à table");
  expect(host.textContent).toContain("Rejoindre la table");
  await act(async () => { host.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(); });
  expect(services.join).toHaveBeenCalledWith(token, "Dana", "fr");
});

it("keeps the table identity visible when staff has not opened it", async () => {
  const { services } = await render(token, { preview: async () => ({
    ...table, status: "CLOSED", joinedGuests: [],
  }) });
  expect(host.textContent).toContain("Harbor House");
  expect(host.textContent).toContain("Table 12");
  expect(host.textContent).toContain("The table is not open yet");
  expect(host.querySelector("form")).toBeNull();
  expect(services.join).not.toHaveBeenCalled();
});

it("rejects a malformed link before any Firebase calls", async () => {
  const { services } = await render(null);
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/not valid/i);
  expect(services.ensureAnonymous).not.toHaveBeenCalled();
  expect(services.preview).not.toHaveBeenCalled();
});

it.each([
  ["not-found", "Table entry token is not valid.", /not valid/i],
  ["failed-precondition", "Table entry token is revoked.", /no longer active/i],
  ["failed-precondition", "Table entry token is disabled.", /turned off/i],
  ["failed-precondition", "Please ask staff to open the table.", /not open/i],
])("shows a QR error and blocks joining for %s (%s)", async (code, message, expected) => {
  const { services } = await render(token, {
    preview: async () => { throw Object.assign(new Error(message), { code: `functions/${code}` }); },
  });
  expect(host.querySelector('[role="alert"]')?.textContent).toMatch(expected);
  expect(host.querySelector("form")).toBeNull();
  expect(services.join).not.toHaveBeenCalled();
});

it("applies the restaurant theme from the table preview before join", async () => {
  await render(token, { preview: async () => ({ ...table, themeId: "navy-champagne" }) });
  expect(document.documentElement.dataset.palette).toBe("navy-champagne");
  expect(document.documentElement.style.getPropertyValue("--color-primary").toLowerCase()).toBe("#14283f");
});

it("hides the voice hint when the preview says voice is disabled", async () => {
  await render(token, { preview: async () => ({ ...table, voiceEnabled: false }) });
  expect(host.querySelector(".guest-join-voice")).toBeNull();
  expect(host.textContent).not.toContain("GAIA speaks by default");
});

it("shows private-chat retention copy in every guest language", async () => {
  const copy = {
    en: "Raw microphone audio is not stored",
    he: "אודיו גולמי מהמיקרופון לא נשמר",
    ru: "Сырой звук микрофона не сохраняется",
    ar: "لا يُحفظ صوت الميكروفون الخام",
    es: "El audio del micrófono no se guarda",
    fr: "L’audio brut du micro n’est pas conservé",
  } as const;
  for (const [locale, text] of Object.entries(copy)) {
    localStorage.setItem("voice-iot-locale", locale);
    await render(token);
    expect(host.textContent).toContain(text);
    act(() => root.unmount());
    host.remove();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
});

it("retries a temporary preview failure without joining", async () => {
  const preview = vi.fn(async () => table);
  preview.mockRejectedValueOnce(Object.assign(new Error("unavailable"), { code: "functions/unavailable" }));
  const { services } = await render(token, { preview });
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  await act(async () => { host.querySelector<HTMLButtonElement>(".guest-join-card button")!.click(); });
  expect(preview).toHaveBeenCalledTimes(2);
  expect(host.querySelector("form")).not.toBeNull();
  expect(services.join).not.toHaveBeenCalled();
});

it.each([["en", "ltr"], ["he", "rtl"]])("IMP-57 resumes a moved visit from the original link in %s", async (locale, dir) => {
  localStorage.setItem("voice-iot-locale", locale);
  const moved: GuestJoinResult = { session: { ...table, id: "session", tableLabel: "14", status: "OPEN" } };
  const resumeMovedVisit = vi.fn(async () => moved);
  const { services, onJoined } = await render(token, {
    preview: async () => ({ ...table, tableLabel: "14", ownDisplayName: "Dana", movedVisit: true }),
    resumeMovedVisit,
  });
  expect(host.querySelector("main")?.getAttribute("dir")).toBe(dir);
  expect(resumeMovedVisit).toHaveBeenCalledExactlyOnceWith(token);
  expect(onJoined).toHaveBeenCalledExactlyOnceWith(moved);
  expect(services.join).not.toHaveBeenCalled();
  expect(host.querySelector("form")).toBeNull();
});

it("IMP-57 keeps the normal old-table preview for a phone without a moved visit", async () => {
  const resumeMovedVisit = vi.fn(async () => visit);
  const { onJoined } = await render(token, {
    preview: async () => ({ ...table, status: "CLOSED", joinedGuests: [] }),
    resumeMovedVisit,
  });
  expect(resumeMovedVisit).not.toHaveBeenCalled();
  expect(onJoined).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Table 12");
});

it("IMP-57 shows an error and never falls back to joining when resume is rejected", async () => {
  const { services, onJoined } = await render(token, {
    preview: async () => ({ ...table, movedVisit: true }),
    resumeMovedVisit: async () => {
      throw Object.assign(new Error("This table session is not available to this guest."), { code: "functions/failed-precondition" });
    },
  });
  expect(onJoined).not.toHaveBeenCalled();
  expect(services.join).not.toHaveBeenCalled();
  expect(host.querySelector("form")).toBeNull();
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
});
