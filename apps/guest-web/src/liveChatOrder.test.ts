import { describe, expect, it } from "vitest";
import type { GuestChatMessage } from "./entryFlow";
import { placeLiveChatLine } from "./liveChatOrder";

function line(role: GuestChatMessage["role"], text: string, liveTurn?: number): GuestChatMessage {
  return {
    role,
    text,
    liveTurn,
    menuInformationUnavailable: false,
    orderingUnavailable: false,
    assistantUnavailable: false,
  };
}

describe("placeLiveChatLine", () => {
  it("puts the guest line before the reply when the reply arrived first", () => {
    const welcome = line("ASSISTANT", "ברוכים הבאים", 0);
    const reply = line("ASSISTANT", "אין בעיה, פפסי מקס", 1);
    const placed = placeLiveChatLine([welcome, reply], "GUEST", "אני רוצה להזמין פפסי מקס", 1);
    expect(placed.map((message) => message.text)).toEqual([
      "ברוכים הבאים",
      "אני רוצה להזמין פפסי מקס",
      "אין בעיה, פפסי מקס",
    ]);
  });

  it("keeps the reply after a guest line that was already on screen", () => {
    const welcome = line("ASSISTANT", "ברוכים הבאים", 0);
    const guest = placeLiveChatLine([welcome], "GUEST", "פפסי מקס", 1);
    const placed = placeLiveChatLine(guest, "ASSISTANT", "אין בעיה, פפסי מקס", 1);
    expect(placed.map((message) => message.role)).toEqual(["ASSISTANT", "GUEST", "ASSISTANT"]);
  });

  it("replaces a live line in place when the transcript is corrected", () => {
    const welcome = line("ASSISTANT", "ברוכים הבאים", 0);
    const heard = placeLiveChatLine([welcome], "GUEST", "CineMax", 1);
    const placed = placeLiveChatLine(heard, "GUEST", "אני רוצה להזמין פפסי מקס", 1);
    expect(placed.map((message) => message.text)).toEqual([
      "ברוכים הבאים",
      "אני רוצה להזמין פפסי מקס",
    ]);
  });
});
