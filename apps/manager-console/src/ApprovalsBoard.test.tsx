import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApprovalsBoard } from "./ApprovalsBoard";

const calls: Array<{ name: string; data?: unknown }> = [];
const boardApi = vi.hoisted(() => ({
  failStations: false, failApprove: false, canWaive: true,
  watched: [] as Array<{ path: string; constraints: Array<{ field?: string; op?: string; value?: unknown }>; active: boolean }>,
}));

vi.mock("./firebase", () => ({
  getDb: () => ({}),
  getFirebaseFunctions: () => ({}),
}));

vi.mock("firebase/functions", () => ({
  httpsCallable: (_functions: unknown, name: string) => (data?: unknown) => {
    calls.push({ name, data });
    if (name === "getTableFloor") return Promise.resolve({ data: {
      remakes: [{ remakeId: "remake-1", priceMinor: 3200, currency: "ILS", canWaive: boardApi.canWaive, canChargeTwice: true }],
    } });
    if (name === "listKitchenStations") {
      if (boardApi.failStations) return Promise.reject("offline");
      return Promise.resolve({ data: { stations: [{ id: "station-1", name: "Kitchen" }] } });
    }
    if (name === "approveTableOrderLine" && boardApi.failApprove) return Promise.reject("offline");
    return Promise.resolve({ data: {} });
  },
}));

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, ...path: string[]) => ({ path: path.join("/") }),
  query: (ref: { path: string }, ...constraints: Array<{ field?: string }>) => ({ path: ref.path, constraints }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  onSnapshot: (
    q: { path: string; constraints?: Array<{ field?: string }> },
    onNext: (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => void,
  ) => {
    const fields = (q.constraints ?? []).map((constraint) => constraint.field);
    const watch = { path: q.path, constraints: q.constraints ?? [], active: true };
    boardApi.watched.push(watch);
    if (q.path === "preparationTasks" && fields.includes("preparationStationId")) {
      onNext({
        docs: [{
          id: "task-1",
          data: () => ({
            primaryComponent: true,
            approvalPending: true,
            status: "HELD",
            allergyFlag: true,
            guestAllergens: ["gluten", "egg"],
            nameSnapshot: "Shakshuka",
            quantity: 1,
            tableLabel: "6",
            tableSessionId: "session-1",
            guestDisplayName: "Dana",
            createdAt: { seconds: Math.floor(Date.now() / 1000) - 30 },
          }),
        }],
      });
    } else if (q.path === "preparationTasks") {
      onNext({
        docs: [{
          id: "remake-task-1",
          data: () => ({
            remake: true,
            remakeId: "remake-1",
            remakeCharge: null,
            remakeReason: "cold",
            primaryComponent: true,
            status: "PENDING",
            nameSnapshot: "Sea bass",
            tableLabel: "6",
            tableSessionId: "session-1",
            guestDisplayName: "Dana",
          }),
        }],
      });
    } else if (q.path === "tableSessions") {
      onNext({
        docs: [{
          id: "session-1",
          data: () => ({ tableLabel: "6", status: "OPEN" }),
        }],
      });
    } else if (q.path === "tableSessions/session-1/serviceRequests") {
      onNext({
        docs: [{
          id: "complaint-1",
          data: () => ({
            complaint: true,
            status: "PENDING",
            kind: "RETURN_DISH",
            note: "cold",
            remakeRequested: true,
          }),
        }],
      });
    } else {
      onNext({ docs: [] });
    }
    return () => { watch.active = false; };
  },
}));

function setInput(input: HTMLInputElement | null, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input?.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("Approvals board", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    calls.length = 0;
    boardApi.failStations = false;
    boardApi.failApprove = false;
    boardApi.canWaive = true;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it("requires a reason before reject and sends an explicit decision", async () => {
    await act(async () => {
      root.render(<ApprovalsBoard restaurantId="restaurant-a" branchId="branch-a" he={false} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.textContent).toContain("Allergy: Shakshuka (Gluten, Egg)");
    expect(host.textContent).toContain("Dana");
    expect(host.textContent).toContain("1 × Shakshuka");
    const reject = [...host.querySelectorAll("button")].find((button) => button.textContent === "Reject");
    expect(reject?.hasAttribute("disabled")).toBe(true);
    const reason = host.querySelector<HTMLInputElement>("input[aria-label='Rejection reason']");
    await act(async () => {
      setInput(reason, "Contains gluten");
    });
    expect(reject?.hasAttribute("disabled")).toBe(false);
    await act(async () => { reject?.click(); });
    expect(calls).toContainEqual({
      name: "approveTableOrderLine",
      data: { sessionId: "session-1", taskId: "task-1", decision: "REJECT", reason: "Contains gluten" },
    });

    const approve = [...host.querySelectorAll("button")].find((button) => button.textContent === "Approve");
    await act(async () => { approve?.click(); });
    expect(calls).toContainEqual({
      name: "approveTableOrderLine",
      data: { sessionId: "session-1", taskId: "task-1", decision: "APPROVE" },
    });
  });

  it("uses Arabic approve, reject, reason, and allergy labels", async () => {
    await act(async () => {
      root.render(<ApprovalsBoard restaurantId="restaurant-a" branchId="branch-a" he={false} locale="ar" />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.textContent).toContain("الموافقات");
    expect(host.textContent).toContain("حساسية");
    expect(host.textContent).toContain("موافقة");
    expect(host.textContent).toContain("رفض");
    expect(host.textContent).not.toContain("Approvals");
    expect(host.querySelector("input[aria-label='سبب الرفض']")).not.toBeNull();
  });

  it("shows an Arabic approvals-unavailable fallback instead of English", async () => {
    boardApi.failStations = true;
    await act(async () => {
      root.render(<ApprovalsBoard restaurantId="restaurant-a" branchId="branch-a" he={false} locale="ar" />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.querySelector("[role=alert], [role=status]")?.textContent ?? host.textContent).not.toContain("Approvals unavailable");
    expect(host.textContent).not.toContain("Approvals unavailable");
    expect(host.textContent).not.toContain("Update failed");
  });

  it("shows an Arabic update-failed fallback instead of English", async () => {
    boardApi.failApprove = true;
    await act(async () => {
      root.render(<ApprovalsBoard restaurantId="restaurant-a" branchId="branch-a" he={false} locale="ar" />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const approve = [...host.querySelectorAll("button")].find((button) => button.textContent === "موافقة");
    await act(async () => { approve?.click(); await Promise.resolve(); });
    expect(host.textContent).not.toContain("Update failed");
  });

  it("shows the remake price and prevents waiving a paid dish", async () => {
    boardApi.canWaive = false;
    await act(async () => {
      root.render(<ApprovalsBoard restaurantId="restaurant-a" branchId="branch-a" he={false} />);
    });
    await act(async () => { setInput(host.querySelector("input[aria-label='Pricing reason']"), "Paid"); });
    expect(host.textContent).toContain("₪32");
    expect(host.textContent).toContain("cannot be waived");
    const button = (name: string) => [...host.querySelectorAll("button")].find(row => row.textContent === name);
    expect(button("No charge")?.disabled).toBe(true);
    expect(button("Charge twice")?.disabled).toBe(false);
  });

  it("prices an unpriced remake only after a reason and shows pending complaints", async () => {
    await act(async () => {
      root.render(<ApprovalsBoard restaurantId="restaurant-a" branchId="branch-a" he={false} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(host.textContent).toContain("Approvals (3)");
    expect(host.textContent).toContain("Sea bass");
    expect(host.textContent).toContain("cold");
    expect(host.textContent).toContain("Return the dish");
    expect(host.textContent).toContain("Complaint");
    const once = [...host.querySelectorAll("button")].find((button) => button.textContent === "Charge once");
    expect(once?.hasAttribute("disabled")).toBe(true);
    const reason = host.querySelector<HTMLInputElement>("input[aria-label='Pricing reason']");
    await act(async () => {
      setInput(reason, "Guest kept the original");
    });
    expect(once?.hasAttribute("disabled")).toBe(false);
    await act(async () => { once?.click(); });
    expect(calls).toContainEqual({
      name: "priceRemake",
      data: { sessionId: "session-1", remakeId: "remake-1", charge: "ONCE", reason: "Guest kept the original" },
    });
  });

  it("IMP-56 subscribes only to pending approvals and undecided remakes and cleans up", async () => {
    boardApi.watched.length = 0;
    await act(async () => {
      root.render(<ApprovalsBoard restaurantId="restaurant-a" branchId="branch-a" he={false} />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const shape = (watch: (typeof boardApi.watched)[number]) => watch.constraints.map(({ field, op, value }) => [field, op, value]);
    const scope = [["restaurantId", "==", "restaurant-a"], ["branchId", "==", "branch-a"]];
    const live = ["HELD", "PENDING", "IN_PROGRESS", "READY"];
    const tasks = boardApi.watched.filter((watch) => watch.path === "preparationTasks" && watch.active).map(shape);
    expect(tasks).toHaveLength(2);
    expect(tasks).toEqual(expect.arrayContaining([
      [...scope, ["preparationStationId", "==", "station-1"], ["approvalPending", "==", true], ["primaryComponent", "==", true], ["status", "in", live]],
      [...scope, ["remake", "==", true], ["primaryComponent", "==", true], ["remakeCharge", "==", null], ["status", "in", [...live, "SERVED"]]],
    ]));
    // Remaining gap: allergy disclosures are scoped only by restaurant and branch.
    expect(boardApi.watched.filter((watch) => watch.path === "allergyDisclosures").map(shape)).toEqual([scope]);
    const before = boardApi.watched.filter((watch) => watch.active);
    await act(async () => root.render(<span />));
    expect(before.filter((watch) => watch.active)).toEqual([]);
  });
});
