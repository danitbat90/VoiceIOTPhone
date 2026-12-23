import { expect, it, vi } from "vitest";
import type { Firestore } from "firebase/firestore";
import { subscribeMenuData } from "./menuOrders";
import { subscribeMenuStock } from "./management";

type Snapshot = { docs: never[]; metadata: { fromCache: boolean; hasPendingWrites: boolean } };
const feeds = vi.hoisted(() => new Map<string, (snap: Snapshot) => void>());
vi.mock("firebase/firestore", async importReal => ({
  ...await importReal<typeof import("firebase/firestore")>(),
  collection: (_db: unknown, name: string) => name,
  where: vi.fn(),
  query: (name: string) => name,
  onSnapshot: (name: string, options: unknown, callback: (snap: Snapshot) => void) => {
    expect(options).toEqual({ includeMetadataChanges: true });
    feeds.set(name, callback);
    return () => feeds.delete(name);
  },
}));

for (const [label, subscribe, count] of [["catalog", subscribeMenuData, 5], ["stock", subscribeMenuStock, 2]] as const) {
  it(label + " publishes only complete server snapshots and blocks pending local writes", () => {
    const live = vi.fn(), data = vi.fn();
    const stop = subscribe({} as Firestore, "r", data, undefined, undefined, live);
    expect(feeds.size).toBe(count);
    const current: Snapshot = { docs: [], metadata: { fromCache: false, hasPendingWrites: false } };
    const [first, ...remaining] = [...feeds.values()];
    first({ docs: [], metadata: { fromCache: true, hasPendingWrites: false } });
    for (const send of remaining) send(current);
    expect(data).not.toHaveBeenCalled();
    expect(live).toHaveBeenLastCalledWith(false);
    first(current);
    expect(data).toHaveBeenCalledTimes(1);
    expect(live).toHaveBeenLastCalledWith(true);
    first({ docs: [], metadata: { fromCache: false, hasPendingWrites: true } });
    expect(live).toHaveBeenLastCalledWith(false);
    expect(data).toHaveBeenCalledTimes(1);
    first(current);
    expect(data).toHaveBeenCalledTimes(2);
    stop();
    expect(feeds.size).toBe(0);
  });
}
