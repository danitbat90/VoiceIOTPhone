import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { StaffOrderEntry } from "./StaffOrderEntry";

const { submit } = vi.hoisted(() => ({ submit: vi.fn() }));
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => async (input: unknown) => {
    if (name === "submitStaffOrder") return submit(input);
    return { data: {
      currency: "ILS",
      participants: submit.mock.calls.length > 1 ? [{
        id: "staff-created-diner", displayName: "Ada", activeFoodCourses: [], canStartMains: false,
      }] : [],
      items: [{ id: "soup", name: "Soup", price: 30, available: true, modifierGroups: [] }],
    } };
  },
}));

it("retries the same order key and keeps the created diner selected", async () => {
  submit.mockRejectedValueOnce(new Error("Disconnected"));
  submit.mockResolvedValueOnce({ data: { participantId: "staff-created-diner" } });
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
  try {
    const onSubmitted = vi.fn(async () => undefined);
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
    act(() => root.unmount());
    host.remove();
  }
});

