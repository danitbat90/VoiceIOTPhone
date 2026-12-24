import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ServiceQueue } from "./ServiceQueue";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("./firebase", () => ({ getFirebaseFunctions: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => (input: unknown) => invoke(name, input),
}));

it("shows routed work and uses current server versions for completion and undo", async () => {
  const row = { sessionId: "visit", requestId: "water", table: "17", kind: "WATER", note: "בלי קרח" };
  let version = 0;
  invoke.mockImplementation(async (name: string) => {
    if (name === "stationServiceQueue") return { data: [{ ...row, requestVersion: version, status: version === 1 ? "COMPLETED" : "PENDING" }] };
    version++;
    return { data: {} };
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => { root.render(<ServiceQueue restaurantId="restaurant" branchId="branch" locale="he" />); });
    expect(host.textContent).toContain("17 · מים");
    expect(host.textContent).toContain("בלי קרח");
    expect(host.textContent).toContain("הערה במקור");
    for (const [i, name] of ["completeTableServiceRequest", "recallTableServiceRequest"].entries()) {
      await act(async () => { host.querySelector("button")?.click(); });
      expect(invoke).toHaveBeenCalledWith(name, { sessionId: "visit", requestId: "water", requestVersion: i });
    }
    expect(host.textContent).toContain("סימון כבוצע");
  } finally { act(() => root.unmount()); vi.unstubAllGlobals(); }
});
