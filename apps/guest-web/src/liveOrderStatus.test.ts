import { GeminiLiveVoiceProvider } from "@voice-iot-waiter/ai-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Internals = {
  ws: unknown;
  sessionId: string;
  language: string;
  handlers: unknown;
  outputContext: unknown;
  connected: boolean;
  handleServerMessage: (message: unknown) => void;
  queuePcmAudio: (chunk: string) => void;
};

const CASES = [
  { language: "en", recognized: "Is my food ready?", ambiguous: "Is everything I sent on track?", canonical: "Where is my order?",
    claim: "Your soup is ready.", reply: "Here is where your order stands:\n• Soup × 1 — sent",
    cart: "What's in my cart?", cartReply: "You have one Bread in your cart. Your order is ready to send.",
    menu: "Is that one served warm?", menuReply: "The Hummus is served with warm pita.",
    sent: "Your order was sent to the kitchen.", unavailable: "I cannot verify your order status right now." },
  { language: "he", recognized: "איפה ההזמנה שלי?", ambiguous: "האם הכל מתקדם עם מה ששלחתי?", canonical: "איפה ההזמנה שלי?",
    claim: "המרק שלכם מוכן.", reply: "זה המצב של ההזמנה שלכם:\n• מרק × 1 — נשלח",
    cart: "מה בעגלה?", cartReply: "בחרתם לחם אחד. הוא בעגלה ועדיין לא נשלח. ההזמנה מוכנה לשליחה.",
    menu: "זה מגיע חם?", menuReply: "החומוס מוגש עם פיתה חמה.",
    sent: "ההזמנה שלכם נשלחה למטבח.", unavailable: "אין לי אפשרות לאמת כרגע את מצב ההזמנה." },
];

function live(language: string, answer: (question: string) => Promise<{ reply: string; audio: ArrayBuffer | null }>) {
  const answerOrderStatus = vi.fn(answer);
  const executeTool = vi.fn(async ({ name }: { name: string }) => ({ ok: true, sentToKitchen: name === "submit_order" }));
  const provider = new GeminiLiveVoiceProvider({ getClientSecret: async () => { throw new Error("unused"); }, executeTool, answerOrderStatus, storage: null });
  const inner = provider as unknown as Internals;
  const sent: Array<Record<string, unknown>> = [];
  const played: unknown[] = [];
  const captions: Array<string | null> = [];
  const liveAudio: string[] = [];
  inner.ws = { readyState: WebSocket.OPEN, send: (data: string) => sent.push(JSON.parse(data)), close: () => undefined };
  inner.sessionId = "s1";
  inner.language = language;
  inner.connected = true;
  inner.handlers = { onTranscript: () => undefined, onAssistantTranscript: (text: string | null) => captions.push(text) };
  inner.outputContext = {
    currentTime: 0, destination: {}, close: async () => undefined, resume: async () => undefined,
    createOscillator: () => ({ frequency: { value: 0 }, connect: () => undefined, start: () => undefined, stop: () => undefined, disconnect: () => undefined }),
    decodeAudioData: async (audio: ArrayBuffer) => ({ duration: 1, audio }),
    createGain: () => ({ gain: { value: 1 }, connect: () => undefined, disconnect: () => undefined }),
    createBufferSource: () => {
      const source = { buffer: null as unknown, connect: () => undefined, stop: () => undefined, start: () => played.push(source.buffer) };
      return source;
    },
  };
  inner.queuePcmAudio = (chunk) => { liveAudio.push(chunk); };
  const content = (serverContent: Record<string, unknown>) => inner.handleServerMessage({ serverContent });
  const tool = async (name: string) => {
    inner.handleServerMessage({ toolCall: { functionCalls: [{ id: "c1", name, args: {} }] } });
    await flush();
  };
  const speak = (text: string) => {
    content({ outputTranscription: { text }, modelTurn: { parts: [{ inlineData: { data: "AAAA" } }] } });
    content({ generationComplete: true });
    content({ turnComplete: true });
  };
  return { provider, answerOrderStatus, executeTool, sent, played, captions, liveAudio, content, tool, speak };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("IMP-17 live voice order status routing", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => undefined);
  });
  afterEach(() => vi.unstubAllGlobals());

  for (const c of CASES) {
    const verified = async () => ({ reply: c.reply, audio: new ArrayBuffer(4) });
    const expectVerified = async (session: ReturnType<typeof live>, question: string) => {
      await flush();
      expect(session.answerOrderStatus).toHaveBeenCalledTimes(1);
      expect(session.answerOrderStatus).toHaveBeenCalledWith(question);
      expect(session.captions).toContain(c.reply);
      expect(session.captions).not.toContain(c.claim);
      expect(session.played).toHaveLength(1);
      await session.provider.stop();
    };

    it(`IMP-17 F21 routes a recognized status question to the verified flow in ${c.language}`, async () => {
      const session = live(c.language, verified);
      session.content({ inputTranscription: { text: c.recognized } });
      session.speak(c.claim);
      expect(session.liveAudio).toEqual([]);
      await expectVerified(session, c.recognized);
    });

    it(`IMP-17 F22 routes an ambiguous status question to the verified flow in ${c.language}`, async () => {
      const session = live(c.language, verified);
      session.content({ inputTranscription: { text: c.ambiguous } });
      await session.tool("get_order_draft");
      session.speak(c.claim);
      expect(session.executeTool).not.toHaveBeenCalled();
      expect(session.liveAudio).toEqual([]);
      await expectVerified(session, c.canonical);
    });

    it(`IMP-17 F23 answers a Live status tool call once through the verified flow in ${c.language}`, async () => {
      const session = live(c.language, verified);
      session.content({ inputTranscription: { text: c.menu } });
      await session.tool("get_submitted_order_status");
      session.speak(c.claim);
      expect(session.executeTool).not.toHaveBeenCalled();
      expect(session.sent).toHaveLength(1);
      expect(session.liveAudio).toEqual([]);
      await expectVerified(session, c.canonical);
    });

    it(`IMP-17 F24 replaces an unprompted Live status claim in ${c.language}`, async () => {
      const session = live(c.language, verified);
      session.content({ inputTranscription: { text: c.menu } });
      session.speak(c.claim);
      expect(session.liveAudio).toEqual([]);
      await expectVerified(session, c.canonical);
    });

    it(`IMP-17 F25 leaves cart, menu and submission replies on Live in ${c.language}`, async () => {
      const session = live(c.language, verified);
      session.content({ inputTranscription: { text: c.cart } });
      await session.tool("get_order_draft");
      session.speak(c.cartReply);
      session.content({ inputTranscription: { text: c.menu } });
      await session.tool("search_menu_with_details");
      session.speak(c.menuReply);
      session.content({ inputTranscription: { text: c.language === "he" ? "כן" : "Yes" } });
      await session.tool("submit_order");
      session.speak(c.sent);
      expect(session.answerOrderStatus).not.toHaveBeenCalled();
      expect(session.executeTool).toHaveBeenCalledTimes(3);
      expect(session.liveAudio).toHaveLength(3);
      await session.provider.stop();
    });

    it(`IMP-17 F26 shows the cannot-verify reply and speaks nothing when the flow fails in ${c.language}`, async () => {
      const session = live(c.language, async () => { throw new Error("down"); });
      session.content({ inputTranscription: { text: c.recognized } });
      session.speak(c.claim);
      await flush();
      expect(session.captions.some((text) => text?.startsWith(c.unavailable))).toBe(true);
      expect(session.played).toEqual([]);
      expect(session.liveAudio).toEqual([]);
      await session.provider.stop();
    });

    it(`IMP-17 F27 returns to ordinary Live replies on the next turn in ${c.language}`, async () => {
      const session = live(c.language, verified);
      session.content({ inputTranscription: { text: c.recognized } });
      session.speak(c.claim);
      await flush();
      session.content({ inputTranscription: { text: c.menu } });
      session.speak(c.menuReply);
      expect(session.liveAudio).toHaveLength(1);
      expect(session.answerOrderStatus).toHaveBeenCalledTimes(1);
      await session.provider.stop();
    });
  }
});
