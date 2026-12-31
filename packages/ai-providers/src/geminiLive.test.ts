import { describe, expect, test, vi } from "vitest";
import {
  BROWSER_SILENCE_TIMER_MS,
  GEMINI_LIVE_VAD_PROFILE,
  GEMINI_LIVE_VAD_PROFILES,
  geminiLiveAutomaticActivityDetection,
} from "../../../functions/providers/realtime/geminiLiveVad.js";
import {
  GeminiLiveVoiceProvider,
  approvedSpeechMatches,
  geminiLiveLockedClientSetup,
  geminiLiveSetup,
  geminiVoiceTurnStorageKey,
  parseGeminiLiveServerMessage,
  resolveLiveLanguagePolicy,
  shouldPlayApprovedAudio,
} from "./geminiLive";

describe("Gemini Live setup", () => {
  test("microphone denial rejects startup without sending an opening turn", async () => {
    const denied = new DOMException("Denied", "NotAllowedError");
    const send = vi.fn();
    const ready = vi.fn();
    class Socket {
      readyState = 1;
      send = send;
      close = vi.fn();
      onopen?: () => void;
      onmessage?: (event: { data: string }) => void;
      constructor() {
        queueMicrotask(() => {
          this.onopen?.();
          this.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });
        });
      }
    }
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("WebSocket", Socket);
    try {
      const provider = new GeminiLiveVoiceProvider({
        preparedAudio: { microphone: Promise.reject(denied) },
        getClientSecret: async () => ({ provider: "GEMINI", clientSecret: "test", model: "test", voice: "test" }),
      });
      await expect(provider.start({ sessionId: "s1" }, { onTranscript: vi.fn(), onReady: ready })).rejects.toBe(denied);
      expect(ready).not.toHaveBeenCalled();
      expect(send).toHaveBeenCalledTimes(1);
      expect(JSON.parse(send.mock.calls[0][0])).toHaveProperty("setup");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("locked Constrained client setup is model-only", () => {
    expect(geminiLiveLockedClientSetup("gemini-3.1-flash-live-preview")).toEqual({
      model: "models/gemini-3.1-flash-live-preview",
    });
    expect(geminiLiveLockedClientSetup("models/gemini-3.1-flash-live-preview")).toEqual({
      model: "models/gemini-3.1-flash-live-preview",
    });
  });

  test("uses the current BidiGenerateContentSetup schema", () => {
    const setup = geminiLiveSetup("gemini-3.1-flash-live-preview", "Aoede", {
      defaultLanguage: "he",
      startLanguage: "he",
    }) as any;
    expect(setup.model).toBe("models/gemini-3.1-flash-live-preview");
    expect(setup.responseModalities).toBeUndefined();
    expect(setup.speechConfig).toBeUndefined();
    expect(setup.generationConfig.responseModalities).toEqual(["AUDIO"]);
    expect(setup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName).toBe("Aoede");
    expect(setup.inputAudioTranscription).toEqual({});
    expect(setup.outputAudioTranscription).toEqual({});
    expect(setup.sessionResumption).toEqual({});
    expect(GEMINI_LIVE_VAD_PROFILE).toBe("experimental");
    expect(BROWSER_SILENCE_TIMER_MS).toBe(650);
    expect(GEMINI_LIVE_VAD_PROFILES.baseline).toMatchObject({
      endOfSpeechSensitivity: "END_SENSITIVITY_LOW",
      silenceDurationMs: 700,
      startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
      prefixPaddingMs: 40,
      disabled: false,
    });
    expect(GEMINI_LIVE_VAD_PROFILES.experimental).toMatchObject({
      endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
      silenceDurationMs: 400,
      startOfSpeechSensitivity: "START_SENSITIVITY_LOW",
      prefixPaddingMs: 40,
      disabled: false,
    });
    expect(setup.realtimeInputConfig.automaticActivityDetection).toEqual(geminiLiveAutomaticActivityDetection());
    expect(setup.realtimeInputConfig.automaticActivityDetection.silenceDurationMs).toBe(400);
    expect(setup.realtimeInputConfig.automaticActivityDetection.endOfSpeechSensitivity).toBe("END_SENSITIVITY_HIGH");
    expect(setup.systemInstruction.parts[0].text).toContain("answer naturally in audio");
    expect(setup.systemInstruction.parts[0].text).not.toContain("ANSWER OWNERSHIP");
    expect(setup.systemInstruction.parts[0].text).not.toContain("Stay silent");
    expect(setup.systemInstruction.parts[0].text).toContain("LANGUAGE STICKINESS");
    expect(setup.systemInstruction.parts[0].text).toContain("Hebrew");
    expect(setup.systemInstruction.parts[0].text).toContain("ONLY when the guest explicitly asks");
    expect(setup.systemInstruction.parts[0].text).not.toContain("[SESSION_START]");
    expect(setup.systemInstruction.parts[0].text).toContain("Wait for the guest to speak");
    expect(setup.systemInstruction.parts[0].text).not.toContain("Speak the guest's language");
    expect(setup.tools).toHaveLength(1);
    expect(setup.tools[0].functionDeclarations.map((tool: { name: string }) => tool.name)).toContain("search_menu_with_details");
    expect(setup.tools[0].functionDeclarations.map((tool: { name: string }) => tool.name)).toContain("search_menu");
    expect(setup.tools[0].functionDeclarations.map((tool: { name: string }) => tool.name)).toContain("add_order_item");
    expect(setup.tools[0].functionDeclarations.map((tool: { name: string }) => tool.name)).toContain("remove_order_item");
    expect(setup.tools[0].functionDeclarations.map((tool: { name: string }) => tool.name)).toContain("update_order_item_quantity");
    expect(setup.tools[0].functionDeclarations.map((tool: { name: string }) => tool.name)).toContain("submit_order");
    expect(setup.tools[0].functionDeclarations.map((tool: { name: string }) => tool.name)).not.toContain("add_item");
    expect(setup.systemInstruction.parts[0].text).toContain("search_menu_with_details");
    expect(setup.systemInstruction.parts[0].text).toContain("add_order_item");
    expect(setup.systemInstruction.parts[0].text).toContain("remove_order_item");
    expect(setup.systemInstruction.parts[0].text).toContain("GROUNDING FAIL-CLOSED");
    expect(setup.systemInstruction.parts[0].text).toContain("not on this restaurant's verified menu");
    expect(setup.systemInstruction.parts[0].text).toContain("two separate tool rounds");
    expect(setup.systemInstruction.parts[0].text).toContain("STAGE A");
    expect(setup.systemInstruction.parts[0].text).toContain("STAGE B");
    expect(setup.systemInstruction.parts[0].text).toContain("same functionCalls batch");
    expect(setup.systemInstruction.parts[0].text).toContain("explicitly confirmed");
    expect(setup.systemInstruction.parts[0].text).toContain("guestConfirmed=true");
    expect(setup.systemInstruction.parts[0].text).toContain("unsent cart");
    expect(setup.systemInstruction.parts[0].text).toContain("sentToKitchen=true");
    expect(setup.systemInstruction.parts[0].text).toContain("REQUIRED_MODIFIER");
    expect(setup.systemInstruction.parts[0].text).toContain("do not say you do not know why");
    const addOrder = setup.tools[0].functionDeclarations.find((tool: { name: string }) => tool.name === "add_order_item");
    expect(addOrder?.description).toContain("same functionCalls batch");
    expect(addOrder?.description).toContain("search_menu_with_details");
    expect(addOrder?.description).toContain("REQUIRED_MODIFIER");
  });

  test("starts in the requested session language", () => {
    expect(resolveLiveLanguagePolicy({
      defaultLanguage: "he",
      startLanguage: "en",
    })).toEqual({
      startLanguage: "en",
      startLanguageName: "English",
    });
  });

  test("accepts French labels and codes for Live start language", () => {
    expect(resolveLiveLanguagePolicy({
      defaultLanguage: "French",
      startLanguage: "français",
    })).toEqual({
      startLanguage: "fr",
      startLanguageName: "French",
    });
  });

  test("parses setupComplete from binary Live frames", async () => {
    const payload = JSON.stringify({ setupComplete: {} });
    const bytes = new TextEncoder().encode(payload);
    const fromBuffer = await parseGeminiLiveServerMessage(bytes.buffer);
    const fromBlob = await parseGeminiLiveServerMessage(new Blob([payload]));
    expect(fromBuffer?.setupComplete).toEqual({});
    expect(fromBlob?.setupComplete).toEqual({});
    expect(await parseGeminiLiveServerMessage("[object Blob]")).toBeNull();
  });

  test("voice-turn replay storage is isolated by conversation session", () => {
    expect(geminiVoiceTurnStorageKey("session-a")).not.toBe(geminiVoiceTurnStorageKey("session-b"));
  });

  test("plays approved audio when Gemini omits the output transcript", () => {
    expect(shouldPlayApprovedAudio("שלום, מה תרצו?", "")).toBe(true);
    expect(shouldPlayApprovedAudio("שלום, מה תרצו?", "   ")).toBe(true);
    expect(approvedSpeechMatches("שלום, מה תרצו?", "")).toBe(false);
  });

  test("blocks approved audio when the spoken transcript is different", () => {
    expect(shouldPlayApprovedAudio("יש לנו סלמון", "יש לנו המבורגר")).toBe(false);
    expect(shouldPlayApprovedAudio("יש לנו סלמון", "יש לנו סלמון")).toBe(true);
    expect(shouldPlayApprovedAudio("יש לנו סלמון", "יש לנו סלמון והמבורגר")).toBe(false);
    expect(shouldPlayApprovedAudio("", "יש לנו סלמון")).toBe(false);
    expect(shouldPlayApprovedAudio("יש לנו סלמון", "私は動画を投稿していました")).toBe(false);
  });

  test("plays a menu list when Live reads prices as words", () => {
    const approved = "אלה המנות שמצאתי בתפריט המאומת: פילה סלמון רוסטיקו — 129 ₪. לינגוויני סלמון — 99 ₪. רוצים פרטים על אחת מהן?";
    const spoken = "אלה המנות שמצאתי בתפריט המאומת פילה סלמון רוסטיקו מאה עשרים ותשע שקלים לינגוויני סלמון תשעים ותשע שקלים רוצים פרטים על אחת מהן";
    expect(shouldPlayApprovedAudio(approved, spoken)).toBe(true);
  });
});
