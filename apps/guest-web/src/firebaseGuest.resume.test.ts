import { expect, it, vi } from "vitest";
import { createGuestServices } from "./firebaseGuest";

const calls = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("./firebase", () => ({ getFirebaseAuth: () => ({}), getFirebaseFirestore: () => ({}), getFirebaseFunctions: () => ({}) }));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => (data: unknown) => calls.call(name, data),
}));

it("IMP-57 maps the moved-visit preview and sends only the resume flag", async () => {
  const services = createGuestServices();
  calls.call.mockResolvedValueOnce({ data: { tableLabel: "14", status: "OPEN", movedVisit: true } });
  expect(await services.preview("token")).toMatchObject({ tableLabel: "14", movedVisit: true });
  calls.call.mockResolvedValueOnce({ data: { tableLabel: "12", status: "CLOSED", movedVisit: "true" } });
  expect(await services.preview("token")).not.toHaveProperty("movedVisit");
  calls.call.mockResolvedValueOnce({ data: { session: { id: "s1", tableLabel: "14", status: "OPEN" }, participant: { displayName: "Dana" } } });
  const visit = await services.resumeMovedVisit!("token");
  expect(calls.call).toHaveBeenLastCalledWith("joinOrCreateTableSession", { publicToken: "token", resumeMovedVisit: true });
  expect(visit).toMatchObject({ session: { id: "s1", tableLabel: "14" }, displayName: "Dana" });
});
