import type { ConversationSession } from "@voice-iot-waiter/firebase-data";
import { describe, expect, it } from "vitest";
import { canStartTextTurn, selectActiveConversationId } from "./conversationLifecycle";

function session(
  id: string,
  status: ConversationSession["status"],
  updatedAt: string,
  deviceAuthUid: string | null = "uid-a",
): ConversationSession {
  return {
    id,
    status,
    updatedAt,
    createdAt: updatedAt,
    deviceAuthUid,
  } as ConversationSession;
}

describe("conversation lifecycle", () => {
  it("restores the newest active session after refresh", () => {
    const sessions = [
      session("closed", "CLOSED", "2026-09-07T12:00:00.000Z"),
      session("older", "ACTIVE", "2026-09-07T12:01:00.000Z"),
      session("newer", "ACTIVE", "2026-09-07T12:02:00.000Z"),
    ];

    expect(selectActiveConversationId(null, sessions, "uid-a")).toBe("newer");
    expect(selectActiveConversationId("older", sessions, "uid-a")).toBe("older");
  });

  it("skips active sessions owned by a previous device auth identity", () => {
    const sessions = [
      session("stale", "ACTIVE", "2026-09-07T12:02:00.000Z", "old-uid"),
      session("fresh", "ACTIVE", "2026-09-07T12:01:00.000Z", "uid-a"),
    ];
    expect(selectActiveConversationId(null, sessions, "uid-a")).toBe("fresh");
    expect(selectActiveConversationId("stale", sessions, "uid-a")).toBe("fresh");
  });

  it("skips active sessions with a missing device auth identity", () => {
    const sessions = [
      session("orphan", "ACTIVE", "2026-09-07T12:02:00.000Z", null),
      session("fresh", "ACTIVE", "2026-09-07T12:01:00.000Z", "uid-a"),
    ];
    expect(selectActiveConversationId(null, sessions, "uid-a")).toBe("fresh");
    expect(selectActiveConversationId("orphan", sessions, "uid-a")).toBe("fresh");
  });

  it("does not allow text before restoration or while voice is active", () => {
    const base = { deviceReady: true, sessionsReady: true, busy: false, voiceActive: false, hasContent: true };
    expect(canStartTextTurn(base)).toBe(true);
    expect(canStartTextTurn({ ...base, sessionsReady: false })).toBe(false);
    expect(canStartTextTurn({ ...base, voiceActive: true })).toBe(false);
    expect(canStartTextTurn({ ...base, busy: true })).toBe(false);
  });
});
