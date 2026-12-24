import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { BranchProfile } from "@voice-iot-waiter/firebase-data";
import { BranchServiceRouting } from "./BranchServiceRouting";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}) }));
vi.mock("firebase/functions", () => ({ httpsCallable: () => invoke }));

it("loads only the selected branch and saves its custom route independently", async () => {
  invoke.mockImplementation(async input => ({ data: {
    stations: [{ id: "grill", name: "Grill" }],
    routes: input.routes ?? {},
  } }));
  const branches = [{ id: "north", name: "North" }, { id: "south", name: "South" }] as BranchProfile[];
  const host = document.createElement("div");
  const root = createRoot(host);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  try {
    await act(async () => root.render(<BranchServiceRouting restaurantId="r" branches={branches} locale="en" offline={false} />));
    expect(invoke).toHaveBeenCalledWith({ restaurantId: "r", branchId: "north" });
    const selects = host.querySelectorAll("select");
    await act(async () => {
      selects[0].value = "south";
      selects[0].dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(invoke).toHaveBeenCalledWith({ restaurantId: "r", branchId: "south" });
    const water = host.querySelectorAll("select")[1];
    await act(async () => {
      water.value = "grill";
      water.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await act(async () => host.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    expect(invoke).toHaveBeenCalledWith({ restaurantId: "r", branchId: "south", routes: { WATER: "grill" } });
    expect(host.textContent).toContain("Branch routes saved");
  } finally { act(() => root.unmount()); vi.unstubAllGlobals(); }
});
