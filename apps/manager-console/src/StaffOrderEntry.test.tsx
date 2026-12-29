import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import { StaffOrderEntry } from "./StaffOrderEntry";

const { submit, menuOverride } = vi.hoisted(() => ({ submit: vi.fn(), menuOverride: vi.fn() }));
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async (input: unknown) => {
    if (name === "submitStaffOrder") return submit(input);
    const override = menuOverride();
    return { data: {
      currency: "ILS",
      participants: [
        { id: "first", displayName: "Ben", activeFoodCourses: ["main"] },
        { id: "second", displayName: "Chen", activeFoodCourses: [] },
        ...(submit.mock.calls.length > 1 ? [{ id: "staff-created-diner", displayName: "Ada", activeFoodCourses: [] }] : []),
      ],
      items: [
        { id: "soup", name: "Soup", price: 30, available: true, course: "starter", modifierGroups: [] },
        { id: "juice", name: "Juice", price: 10, isDrink: true, available: true, modifierGroups: [] },
      ],
      ...override,
    } };
  },
}));

beforeEach(() => { submit.mockReset(); menuOverride.mockReset(); });

function setup() {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const click = async (text: string) => {
    const button = Array.from(host.querySelectorAll("button")).find((candidate) => candidate.textContent === text);
    expect(button?.disabled).toBe(false);
    await act(async () => button?.click());
  };
  const change = async (target: HTMLSelectElement | HTMLInputElement, value: string) => {
    const proto = target.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(target, value);
    await act(async () => { target.dispatchEvent(new Event(target.tagName === "SELECT" ? "change" : "input", { bubbles: true })); });
  };
  const onSubmitted = vi.fn(async () => undefined);
  const close = () => { act(() => root.unmount()); host.remove(); };
  const send = () => Array.from(host.querySelectorAll("button")).find((node) => node.textContent === "Confirm and send");
  return { host, root, click, change, onSubmitted, close, send };
}

it("retries the same order key and keeps the created diner selected", async () => {
  submit.mockRejectedValueOnce(new Error("Disconnected"));
  submit.mockResolvedValueOnce({ data: { participantId: "staff-created-diner" } });
  const { host, root, click, change, onSubmitted, close } = setup();
  try {
    await act(async () => { root.render(<StaffOrderEntry sessionId="session-1" locale="en" onSubmitted={onSubmitted} />); });
    await click("Order for a diner without a phone");
    await change(host.querySelector<HTMLInputElement>("input")!, "Ada");
    await change(host.querySelectorAll("select")[1]!, "soup");
    await click("Add to order");
    await click("Confirm and send");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Disconnected");
    await click("Confirm and send");
    expect(submit.mock.calls[1]?.[0]).toEqual(submit.mock.calls[0]?.[0]);
    expect(submit.mock.calls[1]?.[0]).toMatchObject({
      sessionId: "session-1", displayName: "Ada", lines: [{ menuItemId: "soup", quantity: 1 }],
    });
    expect(host.querySelector("select")?.value).toBe("staff-created-diner");
    expect(host.querySelector('[role="status"]')?.textContent).toBe("Order accepted");
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  } finally {
    close();
  }
});

it("isolates drafts and timing by diner and resets them when changing visits", async () => {
  const { host, root, click, change, onSubmitted, close, send } = setup();
  const render = async (sessionId: string) => {
    await act(async () => root.render(<StaffOrderEntry sessionId={sessionId} locale="en" onSubmitted={onSubmitted} />));
    await click("Order for a diner without a phone");
  };
  const select = (index: number) => host.querySelectorAll("select")[index];
  try {
    await render("a");
    await change(select(0), "first");
    await change(select(1), "juice");
    await click("Add to order");
    expect(send()?.disabled).toBe(true);
    expect([...select(2).options].map((option) => option.value)).toEqual(["", "NOW", "WITH_MAINS"]);
    await change(select(2), "WITH_MAINS");
    await change(select(0), "second");
    expect(send()).toBeUndefined();
    await change(select(1), "juice");
    await click("Add to order");
    expect(select(2)).toBeUndefined();
    expect(send()?.disabled).toBe(false);
    await change(select(0), "first");
    expect(select(2).value).toBe("WITH_MAINS");
    await render("b");
    expect(select(0).value).toBe("");
    expect(send()).toBeUndefined();
  } finally {
    close();
  }
});

it("requires explicit timing per mixed drink and diner confirmation above three across repeated lines", async () => {
  const { host, root, click, change, onSubmitted, close, send } = setup();
  submit.mockResolvedValueOnce({ data: { participantId: "first" } });
  const select = (index: number) => host.querySelectorAll("select")[index];
  try {
    await act(async () => root.render(<StaffOrderEntry sessionId="a" locale="en" onSubmitted={onSubmitted} />));
    await click("Order for a diner without a phone");
    await change(select(0), "first");
    await change(select(1), "soup");
    await click("Add to order");
    await change(select(1), "juice");
    await change(host.querySelector<HTMLInputElement>('input[type="number"]')!, "3");
    await click("Add to order");
    await change(select(2), "NOW");
    expect(send()?.disabled).toBe(false);
    await change(select(1), "juice");
    await click("Add to order");
    expect(send()?.disabled).toBe(true);
    await change(select(3), "WITH_STARTERS");
    expect(send()?.disabled).toBe(true);
    await act(async () => host.querySelector<HTMLInputElement>(".staff-quantity-check input")?.click());
    await click("Confirm and send");
    expect(submit.mock.calls[0][0]).toMatchObject({
      participantId: "first", quantityConfirmed: true,
      lines: [{ menuItemId: "soup" }, { quantity: 3, drinkTiming: "NOW" }, { quantity: 1, drinkTiming: "WITH_STARTERS" }],
    });
  } finally {
    close();
  }
});

it("does not send mixed drinks until each drink has an explicit timing", async () => {
  const { host, root, click, change, onSubmitted, close, send } = setup();
  const select = (index: number) => host.querySelectorAll("select")[index];
  try {
    await act(async () => root.render(<StaffOrderEntry sessionId="a" locale="en" onSubmitted={onSubmitted} />));
    await click("Order for a diner without a phone");
    await change(select(0), "first");
    await change(select(1), "soup");
    await click("Add to order");
    await change(select(1), "juice");
    await click("Add to order");
    expect(send()?.disabled).toBe(true);
    expect(host.textContent).toContain("Choose timing");
    await act(async () => send()?.click());
    expect(submit).not.toHaveBeenCalled();
    await change(select(2), "WITH_MAINS");
    expect(send()?.disabled).toBe(false);
    submit.mockResolvedValueOnce({ data: { participantId: "first" } });
    await click("Confirm and send");
    expect(submit.mock.calls[0][0].lines).toEqual([
      expect.objectContaining({ menuItemId: "soup" }),
      expect.objectContaining({ menuItemId: "juice", drinkTiming: "WITH_MAINS" }),
    ]);
    expect(submit.mock.calls[0][0].lines[1].drinkTiming).not.toBe("NOW");
  } finally {
    close();
  }
});

it("offers only drink timing backed by an existing course and explains a stale choice", async () => {
  const { host, root, click, change, onSubmitted, close, send } = setup();
  const select = (index: number) => host.querySelectorAll("select")[index];
  const offered = () => [...select(2).options].map((option) => option.value);
  try {
    await act(async () => root.render(<StaffOrderEntry sessionId="a" locale="en" onSubmitted={onSubmitted} />));
    await click("Order for a diner without a phone");
    await change(select(0), "second");
    await change(select(1), "soup");
    await click("Add to order");
    await change(select(1), "juice");
    await click("Add to order");
    expect(offered()).toEqual(["", "NOW", "WITH_STARTERS"]);
    await change(select(2), "WITH_STARTERS");
    menuOverride.mockReturnValue({ items: [
      { id: "soup", name: "Soup", price: 30, available: true, modifierGroups: [] },
      { id: "juice", name: "Juice", price: 10, isDrink: true, available: true, modifierGroups: [] },
    ] });
    submit.mockRejectedValueOnce(Object.assign(new Error("That course is unavailable. Review drink timing."), { code: "functions/failed-precondition" }));
    await click("Confirm and send");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("The course chosen for this drink is no longer available. Choose another timing.");
    expect(offered()).toEqual(["", "NOW"]);
    expect(send()?.disabled).toBe(true);
    await change(select(0), "first");
    await change(select(1), "soup");
    await click("Add to order");
    await change(select(1), "juice");
    await click("Add to order");
    expect(offered()).toEqual(["", "NOW", "WITH_MAINS"]);
  } finally {
    close();
  }
});

it("shows limited and sold-out stock, hides hidden stock, and rejects aggregate over-stock", async () => {
  menuOverride.mockReturnValue({ items: [
    { id: "soup", name: "Soup", price: 30, available: true, stockStatus: "LIMITED", stockLeft: 2, modifierGroups: [] },
    { id: "juice", name: "Juice", price: 10, available: false, stockStatus: "OUT_OF_STOCK", modifierGroups: [] },
    { id: "hidden", name: "Hidden", price: 10, available: false, stockStatus: "HIDDEN", modifierGroups: [] },
  ] });
  const { host, root, click, change, onSubmitted, close } = setup();
  try {
    await act(async () => root.render(<StaffOrderEntry sessionId="a" locale="en" onSubmitted={onSubmitted} />));
    await click("Order for a diner without a phone");
    await change(host.querySelectorAll("select")[0], "first");
    const itemSelect = host.querySelectorAll("select")[1];
    expect(itemSelect.querySelector<HTMLOptionElement>('[value="juice"]')?.disabled).toBe(true);
    expect(itemSelect.querySelector('[value="hidden"]')).toBeNull();
    expect(itemSelect.textContent).toContain("Remaining: 2");
    await change(itemSelect, "soup");
    await change(host.querySelector<HTMLInputElement>('input[type="number"]')!, "2");
    await click("Add to order");
    await change(itemSelect, "soup");
    const add = [...host.querySelectorAll("button")].find((button) => button.textContent === "Add to order");
    expect(add?.disabled).toBe(true);
  } finally { close(); }
});

it("can retry the same ambiguous order even when its first attempt consumed the entire stock", async () => {
  const offer = { id: "soup", name: "Soup", price: 30, available: true, stockStatus: "LIMITED", stockLeft: 1, modifierGroups: [] };
  menuOverride.mockImplementation(() => ({ items: [submit.mock.calls.length ? { ...offer, available: false, stockStatus: "OUT_OF_STOCK" } : offer] }));
  submit.mockRejectedValueOnce(new Error("Connection lost"));
  submit.mockResolvedValueOnce({ data: { participantId: "first" } });
  const { host, root, click, change, onSubmitted, close, send } = setup();
  try {
    await act(async () => root.render(<StaffOrderEntry sessionId="a" locale="en" onSubmitted={onSubmitted} />));
    await click("Order for a diner without a phone");
    await change(host.querySelectorAll("select")[0], "first");
    await change(host.querySelectorAll("select")[1], "soup");
    await click("Add to order");
    await click("Confirm and send");
    expect(send()?.disabled).toBe(false);
    expect(host.textContent).toContain("The last send result is unknown");
    expect(host.querySelector<HTMLSelectElement>("select")?.disabled).toBe(true);
    await click("Confirm and send");
    expect(submit.mock.calls[1][0]).toEqual(submit.mock.calls[0][0]);
    expect(submit.mock.calls[0][0].lines[0].expectedUnitPriceMinor).toBe(3000);
  } finally { close(); }
});

it("shows Arabic staff order chrome", async () => {
  const { host, root, click, close } = setup();
  try {
    await act(async () => root.render(<StaffOrderEntry sessionId="a" locale="ar" onSubmitted={async () => undefined} />));
    await click("طلب لضيف بلا هاتف");
    expect(host.textContent).toContain("الضيف");
    expect(host.textContent).toContain("الطبق");
    expect(host.textContent).not.toContain("Order for a diner without a phone");
    expect(host.textContent).not.toContain("Diner");
    expect(host.textContent).not.toContain("Menu item");
  } finally { close(); }
});

