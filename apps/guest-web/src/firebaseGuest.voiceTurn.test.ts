import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GuestVoiceHandlers } from "./entryFlow";
import { createGuestServices } from "./firebaseGuest";

type ProviderOptions = {
  getClientSecret: () => Promise<unknown>;
  executeTool: (input: { sessionId: string; name: string; args: Record<string, unknown> }) => Promise<unknown>;
  answerOrderStatus: (question: string) => Promise<{ reply: string; audio: ArrayBuffer | null }>;
};

const wire = vi.hoisted(() => ({
  uid: "guest-a",
  calls: [] as Array<{ name: string; data: Record<string, unknown> }>,
  reply: (() => ({})) as (name: string, data: Record<string, unknown>) => unknown,
  provider: null as unknown,
}));

vi.mock("./firebase", () => ({
  getFirebaseAuth: () => ({ currentUser: { uid: wire.uid } }),
  getFirebaseFirestore: () => ({}),
  getFirebaseFunctions: () => ({}),
}));
vi.mock("firebase/functions", () => ({
  httpsCallable: (_client: unknown, name: string) => async (data: Record<string, unknown>) => {
    wire.calls.push({ name, data });
    return { data: wire.reply(name, data) };
  },
}));
vi.mock("@voice-iot-waiter/ai-providers", () => ({
  primeGeminiPlaybackContext: () => undefined,
  GeminiLiveVoiceProvider: class {
    constructor(options: unknown) { wire.provider = options; }
    setMuted() {}
    async start(_config: unknown, handlers: { onError?: (error: Error) => void }) {
      try {
        await (wire.provider as ProviderOptions).getClientSecret();
      } catch (error) {
        handlers.onError?.(error as Error);
        throw error;
      }
    }
    async stop() {}
  },
}));

const turn = (id: string) => ({ id, issuedAt: 1, question: `q-${id}`, reply: `r-${id}`, proof: `proof-${id}` });
const handlers: GuestVoiceHandlers = {};

function last(name: string) {
  return wire.calls.filter((call) => call.name === name).at(-1)?.data;
}

function serve(next: () => ReturnType<typeof turn> | undefined) {
  wire.reply = (name) => {
    if (name === "askGuestMenuAssistant") {
      const voiceTurn = next();
      return { reply: voiceTurn?.reply ?? "unsigned", groundingStatus: "GROUNDED", ...(voiceTurn ? { voiceTurn } : {}) };
    }
    if (name === "createGuestLiveVoiceSecret") return { provider: "GEMINI", clientSecret: "token" };
    if (name === "executeGuestLiveVoiceTool") return { verified: true, items: [] };
    return { mimeType: null, audio: null };
  };
}

describe("IMP-16 client voice turns", () => {
  beforeEach(() => {
    wire.uid = "guest-a";
    wire.calls = [];
    wire.provider = null;
    localStorage.clear();
    sessionStorage.clear();
    vi.stubGlobal("AudioContext", class { state = "running"; });
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [] }) } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, "mediaDevices");
  });

  it("IMP-16 A3 keeps the signed turn in memory and sends it to speech and live voice", async () => {
    const services = createGuestServices();
    serve(() => turn("one"));
    const answer = await services.ask("s1", "q-one", "en");
    expect(answer.reply).toBe("r-one");
    expect(answer).not.toHaveProperty("voiceTurn");
    await services.speakReply!("s1");
    expect(last("speakGuestMenuReply")).toEqual({ sessionId: "s1", voiceTurn: turn("one") });
    await services.startVoice!("s1", "en", handlers);
    expect(last("createGuestLiveVoiceSecret")).toEqual({ sessionId: "s1", language: "en", voiceTurns: [turn("one")] });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
  });

  it("IMP-16 A4 drops the context on reload", async () => {
    serve(() => turn("one"));
    await createGuestServices().ask("s1", "q-one", "en");
    vi.resetModules();
    const reloaded = (await import("./firebaseGuest")).createGuestServices();
    await reloaded.speakReply!("s1");
    expect(last("speakGuestMenuReply")).toEqual({ sessionId: "s1" });
    await reloaded.startVoice!("s1", "en", handlers);
    expect(last("createGuestLiveVoiceSecret")).toEqual({ sessionId: "s1", language: "en" });
  });

  it("IMP-16 A5 swallows a speech failure and keeps the written reply", async () => {
    const services = createGuestServices();
    serve(() => turn("one"));
    const answer = await services.ask("s1", "q-one", "en");
    wire.reply = () => { throw new Error("tts down"); };
    await expect(services.speakReply!("s1")).resolves.toBeUndefined();
    expect(answer.reply).toBe("r-one");
  });

  it("IMP-16 D4 limits, de-duplicates and isolates the held context", async () => {
    const services = createGuestServices();
    for (let index = 0; index < 12; index += 1) {
      serve(() => turn(String(index)));
      await services.ask("s1", `q-${index}`, "en");
    }
    await services.ask("s1", "q-11", "en");
    await services.startVoice!("s1", "en", handlers);
    const held = last("createGuestLiveVoiceSecret")!.voiceTurns as Array<{ id: string }>;
    expect(held.map((row) => row.id)).toEqual(["2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]);
    // An unsigned reply never replays the previous turn as speech.
    serve(() => undefined);
    await services.ask("s1", "long", "en");
    await services.speakReply!("s1");
    expect(last("speakGuestMenuReply")).toEqual({ sessionId: "s1" });
    await services.startVoice!("s2", "en", handlers);
    expect(last("createGuestLiveVoiceSecret")).toEqual({ sessionId: "s2", language: "en" });
    serve(() => turn("again"));
    await services.ask("s1", "q-again", "en");
    wire.uid = "guest-b";
    await services.speakReply!("s1");
    expect(last("speakGuestMenuReply")).toEqual({ sessionId: "s1" });
    await services.startVoice!("s1", "en", handlers);
    expect(last("createGuestLiveVoiceSecret")).toEqual({ sessionId: "s1", language: "en" });
  });

  it("IMP-16 C3 propagates the AI_DISABLED refusal from the live voice callable", async () => {
    const services = createGuestServices();
    wire.reply = () => { throw Object.assign(new Error("AI_DISABLED: The assistant is disabled for this restaurant."), { code: "functions/failed-precondition" }); };
    const onError = vi.fn();
    await expect(services.startVoice!("s1", "en", { onError })).rejects.toThrow(/^AI_DISABLED/);
    expect(onError).toHaveBeenCalled();
  });

  it("IMP-17 F7 answers live order status through typed chat and speaks only the signed reply", async () => {
    const services = createGuestServices();
    serve(() => turn("one"));
    await services.startVoice!("s1", "en", handlers);
    wire.calls = [];
    wire.reply = (name) => name === "askGuestMenuAssistant"
      ? { reply: "r-one", groundingStatus: "GROUNDED", voiceTurn: turn("one") }
      : { mimeType: "audio/wav", audio: "UklGRg==" };
    const provider = wire.provider as ProviderOptions;
    const result = await provider.answerOrderStatus("Where is my order?");
    expect(result.reply).toBe("r-one");
    expect(result.audio?.byteLength).toBe(4);
    expect(wire.calls).toEqual([
      { name: "askGuestMenuAssistant", data: { sessionId: "s1", message: "Where is my order?", language: "en" } },
      { name: "speakGuestMenuReply", data: { sessionId: "s1", voiceTurn: turn("one") } },
    ]);

    wire.calls = [];
    serve(() => undefined);
    expect(await provider.answerOrderStatus("Where is my order?")).toEqual({ reply: "", audio: null });
    expect(wire.calls.map((call) => call.name)).toEqual(["askGuestMenuAssistant"]);
  });
});
