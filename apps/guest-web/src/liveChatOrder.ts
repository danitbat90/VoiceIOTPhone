import type { GuestChatMessage } from "./entryFlow";

function liveLine(role: GuestChatMessage["role"], text: string, turn: number): GuestChatMessage {
  return {
    role,
    text,
    liveTurn: turn,
    menuInformationUnavailable: false,
    orderingUnavailable: false,
    assistantUnavailable: false,
  };
}

/** Keep one live exchange in speaking order: the guest line, then Gaia's reply. */
export function placeLiveChatLine(
  current: GuestChatMessage[],
  role: GuestChatMessage["role"],
  text: string,
  turn: number,
): GuestChatMessage[] {
  const line = text.trim();
  if (!line) return current;
  const index = current.findIndex((message) => message.liveTurn === turn && message.role === role);
  if (index >= 0) {
    return current.map((message, messageIndex) => (
      messageIndex === index ? { ...message, text: line } : message
    ));
  }
  const next = liveLine(role, line, turn);
  if (role === "GUEST") {
    const assistantIndex = current.findIndex((message) => message.liveTurn === turn && message.role === "ASSISTANT");
    if (assistantIndex >= 0) {
      return [...current.slice(0, assistantIndex), next, ...current.slice(assistantIndex)];
    }
  }
  return [...current, next];
}
