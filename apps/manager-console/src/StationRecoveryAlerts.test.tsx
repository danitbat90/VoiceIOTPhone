import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { StationRecoveryAlerts } from "./StationRecoveryAlerts";

const api = vi.hoisted(() => ({ list: vi.fn() }));
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: () => api.list,
}));

it("retries station status in the active locale after a failed poll", async () => {
  api.list.mockRejectedValueOnce(new Error("offline")).mockResolvedValue({
    data: { devices: [{ id: "one", mode: "KITCHEN", stationId: "k", online: false, lastSeenMs: 1_700_000_000_000 }] },
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<StationRecoveryAlerts restaurantId="r" branchId="b" locale="he" />); });
    expect(host.textContent).toContain("מצב התחנות לא זמין");
    const retry = [...host.querySelectorAll("button")].find((button) => button.textContent === "נסו עכשיו");
    await act(async () => { retry?.click(); });
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain("תחנה מנותקת");
    expect(host.textContent).toContain("מטבח");
    expect(host.querySelector(".station-recovery")?.getAttribute("dir")).toBe("rtl");
  } finally {
    act(() => root.unmount());
  }
});
