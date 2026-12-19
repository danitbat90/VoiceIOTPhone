import { describe, expect, it, vi } from "vitest";
import {
  assistantPayload,
  classifyGuestError,
  ensureAnonymousGuest,
  formatMenuPrice,
  guestShellCompact,
  joinPayload,
  mapGuestMenuItem,
  menuPayload,
  publicTokenFromPath,
} from "./entryFlow";

const token = "a".repeat(43);

describe("guest entry flow", () => {
  it("reads only a well-formed table token from the shared /g path", () => {
    expect(publicTokenFromPath(`/g/${token}`)).toBe(token);
    expect(publicTokenFromPath(`/g/${encodeURIComponent(token)}/`)).toBe(token);
    expect(publicTokenFromPath("/g/table-4")).toBeNull();
    expect(publicTokenFromPath("/manager/")).toBeNull();
    expect(publicTokenFromPath("/g/")).toBeNull();
  });

  it("sends only the public token, then only the server session id", () => {
    expect(joinPayload(token)).toEqual({ publicToken: token });
    expect(joinPayload(token, "Dana")).toEqual({ publicToken: token, displayName: "Dana" });
    expect(Object.keys(menuPayload("session-1"))).toEqual(["sessionId"]);
    expect(menuPayload("session-1", "fr")).toEqual({ sessionId: "session-1", language: "fr" });
    expect(assistantPayload("session-1", "Is hummus vegan?", "he")).toEqual({
      sessionId: "session-1",
      message: "Is hummus vegan?",
      language: "he",
    });
    expect(JSON.stringify(assistantPayload("session-1", "hello", "en"))).not.toContain("branchId");
  });

  it("reuses anonymous auth on refresh and does not replace a signed-in browser", async () => {
    const signIn = vi.fn(async () => undefined);
    await expect(ensureAnonymousGuest({
      authStateReady: async () => undefined,
      currentUser: { isAnonymous: true },
    }, signIn)).resolves.toBe("existing");
    expect(signIn).not.toHaveBeenCalled();

    await expect(ensureAnonymousGuest({
      authStateReady: async () => undefined,
      currentUser: null,
    }, signIn)).resolves.toBe("created");
    expect(signIn).toHaveBeenCalledOnce();

    await expect(ensureAnonymousGuest({
      currentUser: { isAnonymous: false },
    }, signIn)).rejects.toMatchObject({ code: "auth/permission-denied" });
    expect(signIn).toHaveBeenCalledOnce();
  });

  it("maps join, menu, and assistant failures to guest-facing notices", () => {
    expect(classifyGuestError({ code: "functions/not-found", message: "Table entry token is not valid." }, "join")).toBe("invalid-token");
    expect(classifyGuestError({ code: "functions/failed-precondition", message: "Table entry token is revoked." }, "join")).toBe("revoked-token");
    expect(classifyGuestError({ code: "functions/failed-precondition", message: "Table entry token is disabled." }, "join")).toBe("disabled-token");
    expect(classifyGuestError({ code: "functions/failed-precondition", message: "This branch is not eligible for guest entry." }, "join")).toBe("ordering-disabled");
    expect(classifyGuestError({ code: "functions/failed-precondition", message: "Please ask staff to open the table." }, "join")).toBe("table-not-open");
    expect(classifyGuestError({ code: "functions/unauthenticated", message: "Guest authentication is required." }, "join")).toBe("auth");
    expect(classifyGuestError({ code: "auth/network-request-failed", message: "network down" }, "join")).toBe("network");
    expect(classifyGuestError(new TypeError("Failed to fetch"), "join")).toBe("network");
    expect(classifyGuestError({ code: "functions/internal", message: "Table entry failed." }, "join")).toBe("table-unavailable");
    expect(classifyGuestError({ code: "functions/failed-precondition", message: "The menu could not be loaded." }, "menu")).toBe("menu-failed");
    expect(classifyGuestError({ code: "functions/unavailable", message: "The menu assistant is unavailable." }, "assistant")).toBe("network");
    expect(classifyGuestError({ code: "functions/internal", message: "secret stack" }, "assistant")).toBe("assistant-unavailable");
    expect(classifyGuestError({ code: "functions/failed-precondition", message: "This table session is not open." }, "assistant")).toBe("session-closed");
    expect(classifyGuestError({ code: "functions/failed-precondition", message: "This table session is not open." }, "menu")).toBe("session-closed");
  });

  it("maps stockStatus and stockLeft onto remainingQuantity", () => {
    const limited = mapGuestMenuItem({
      id: "bread", categoryId: "starters", name: "Bread", description: "", price: 8, currency: "ILS", imageUrl: "",
      available: true, stockStatus: "LIMITED", stockLeft: 2,
    });
    expect(limited.remainingQuantity).toBe(2);
    expect(mapGuestMenuItem({
      id: "soup", categoryId: "starters", name: "Soup", description: "", price: 8, currency: "ILS", imageUrl: "",
      available: true, stockStatus: "OUT_OF_STOCK",
    }).available).toBe(false);
    expect(mapGuestMenuItem({
      id: "secret", categoryId: "starters", name: "Secret", description: "", price: 8, currency: "ILS", imageUrl: "",
      available: true, stockStatus: "HIDDEN",
    }).hidden).toBe(true);
  });

  it("keeps a compact layout at a phone width", () => {
    expect(guestShellCompact(390)).toBe(true);
    expect(guestShellCompact(480)).toBe(true);
    expect(guestShellCompact(1024)).toBe(false);
    expect(formatMenuPrice(32, "ILS", "en")).toContain("32");
    expect(formatMenuPrice(32, "ILS", "es")).toContain("₪");
    expect(formatMenuPrice(32, "ILS", "es")).not.toContain("ILS");
  });
});
