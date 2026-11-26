export function currentConversationMode(session) {
  return ["AI_ACTIVE", "HUMAN_ACTIVE", "PAUSED"].includes(session?.controlMode)
    ? session.controlMode
    : "AI_ACTIVE";
}

export function isTurnAnchorCurrent(session, run) {
  if (!session || !run || typeof run.anchorMessageId !== "string") return false;
  // Device-triggered turns must still be anchored to the latest guest message.
  if (run.triggerType === "GUEST_MESSAGE") {
    if (session.lastMessageId !== run.anchorMessageId) return false;
    if (session.lastMessageRole !== "GUEST") return false;
    return true;
  }
  // Manager resume may intentionally continue from the latest guest ask even when
  // a newer staff/assistant message is the current lastMessageId.
  if (session.lastMessageId === run.anchorMessageId) return true;
  if (session.lastGuestMessageId === run.anchorMessageId) return true;
  return false;
}

export function isAgentRunCurrent(session, run) {
  if (!session || session.status !== "ACTIVE") return false;
  if (currentConversationMode(session) !== "AI_ACTIVE") return false;
  if (Number(session.controlRevision ?? 0) !== Number(run?.controlRevision ?? -1)) return false;
  if ((session.activeAgentRunId ?? null) !== (run?.runId ?? null)) return false;
  return isTurnAnchorCurrent(session, run);
}
