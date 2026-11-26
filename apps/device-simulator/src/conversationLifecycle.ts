import type { ConversationSession } from "@voice-iot-waiter/firebase-data";

export function selectActiveConversationId(
  currentId: string | null,
  sessions: ConversationSession[],
  deviceAuthUid?: string | null,
): string | null {
  const active = sessions.filter((session) => {
    if (session.status !== "ACTIVE") return false;
    // Guest message writes require session.deviceAuthUid == request.auth.uid.
    // Skip sessions with a missing or previous pairing UID — Live Voice can still
    // open against a stale session, but text mode fails with permission-denied.
    if (deviceAuthUid) {
      if (!session.deviceAuthUid || session.deviceAuthUid !== deviceAuthUid) return false;
    }
    return true;
  });
  if (currentId && active.some((session) => session.id === currentId)) return currentId;
  if (active.length === 0) return null;

  return [...active]
    .sort((left, right) => {
      const leftTime = Date.parse(left.updatedAt || left.createdAt);
      const rightTime = Date.parse(right.updatedAt || right.createdAt);
      return rightTime - leftTime || left.id.localeCompare(right.id);
    })[0]?.id ?? null;
}

export function canStartTextTurn(input: {
  deviceReady: boolean;
  sessionsReady: boolean;
  busy: boolean;
  voiceActive: boolean;
  hasContent: boolean;
}): boolean {
  return input.deviceReady
    && input.sessionsReady
    && !input.busy
    && !input.voiceActive
    && input.hasContent;
}
