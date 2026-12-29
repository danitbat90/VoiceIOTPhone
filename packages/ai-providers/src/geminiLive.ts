import type {
  RealtimeClientSecret,
  VoiceProvider,
  VoiceProviderHandlers,
  VoiceSessionConfig,
} from "./contracts";
import {
  BROWSER_SILENCE_TIMER_MS,
  GEMINI_LIVE_VAD_PROFILE,
  geminiLiveAutomaticActivityDetection,
} from "../../../functions/providers/realtime/geminiLiveVad.js";
import {
  liveStatusClaim,
  liveStatusQuestion,
  liveStatusRoute,
  liveStatusUnavailable,
  ORDER_STATUS_TOOL,
} from "../../../functions/agent/liveOrderStatus.js";
import { dishPreviewDecisionFromVoiceTool, type DishPreviewDecision } from "./dishPreview";
import { createVoiceLatencyTracker } from "./voiceLatency";
import {
  createVoiceTurnTracker,
  joinGeminiTranscriptParts,
  mergeGeminiLiveCaption,
  parseRecentVoiceTurnState,
  serializeVoiceTurnState,
  subtitleWordCount,
} from "./voiceTurnTracker";

export interface GeminiLiveProviderOptions {
  /**
   * Hold-to-talk gate. While this returns false the provider uploads silence
   * so Gemini's own end-of-speech detection can finish the turn.
   */
  maySendMicrophone?: () => boolean;
  getClientSecret: (input: VoiceSessionConfig) => Promise<RealtimeClientSecret>;
  executeTool?: (input: {
    sessionId: string;
    name: string;
    args: Record<string, unknown>;
    voiceTurnId?: string | null;
    callId?: string | null;
  }) => Promise<unknown>;
  /**
   * Answers order-status questions through the verified typed-chat flow.
   * When set, Live never speaks its own preparation status.
   */
  answerOrderStatus?: (question: string) => Promise<{ reply: string; audio: ArrayBuffer | null }>;
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  now?: () => number;
  replayTurnTtlMs?: number;
  /**
   * Microphone and playback requested during the click, before any network await.
   * Mobile browsers drop the user gesture after the Live token request.
   */
  preparedAudio?: {
    microphone: Promise<MediaStream>;
    playback?: AudioContext | null;
  };
}

type GeminiServerMessage = Record<string, unknown> & {
  setupComplete?: unknown;
  serverContent?: Record<string, unknown>;
  toolCall?: Record<string, unknown>;
  toolCallCancellation?: Record<string, unknown>;
  /** Top-level VAD signal when Gemini Live sends it (ACTIVITY_START / ACTIVITY_END). */
  voiceActivity?: Record<string, unknown>;
};

const GEMINI_REPLAY_TURN_TTL_MS = 5 * 60 * 1000;

export function geminiVoiceTurnStorageKey(sessionId: string): string {
  return `voice-iot:gemini-live-turn:${String(sessionId ?? "").trim()}`;
}

const GEMINI_LIVE_CLIENT_TOOLS = [{
  functionDeclarations: [
    { name: "search_menu_with_details", description: "Preferred for most menu questions. Search the canonical menu and return ranked matches plus full verified detail (price, ingredients, allergens, modifiers, imageUrl) in one call.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" }, maxResults: { type: "INTEGER" } }, required: ["query"] } },
    { name: "search_menu", description: "Lightweight canonical menu search for broad name/price listings. Prefer search_menu_with_details for specific dishes, ingredients, allergens, modifiers, or photos.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" }, maxResults: { type: "INTEGER" } }, required: ["query"] } },
    { name: "get_menu_item", description: "Retrieve verified details for a menu item using its exact menuItemId, including imageUrl when a dish photo is available. Prefer search_menu_with_details for new lookups.", parameters: { type: "OBJECT", properties: { menuItemId: { type: "STRING" } }, required: ["menuItemId"] } },
    { name: "get_restaurant_profile", description: "Retrieve verified restaurant profile facts.", parameters: { type: "OBJECT", properties: {}, required: [] } },
    { name: "get_restaurant_operations", description: "Retrieve verified restaurant operations, hours, ordering state, and wait estimate.", parameters: { type: "OBJECT", properties: {}, required: [] } },
    { name: "get_order_draft", description: "Read the current order draft. This tool cannot change the order.", parameters: { type: "OBJECT", properties: {}, required: [] } },
    { name: "search_knowledge", description: "Search restaurant-provided FAQ, policies, dish stories, and service guidance. Not authoritative for prices, allergens, or availability.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" }, maxResults: { type: "INTEGER" } }, required: ["query"] } },
    {
      name: "add_order_item",
      description: "Add one verified menu item to the unsent cart after explicit guest confirmation. This does not send the dish to the kitchen. Requires menuItemId from a prior menu tool, any required modifierOptionIds, guestConfirmed=true, and guestUtterance. If the tool returns ok=false with REQUIRED_MODIFIER, ask the guest to choose one listed option and call again. Never call this in the same functionCalls batch as search_menu_with_details, search_menu, or get_menu_item.",
      parameters: {
        type: "OBJECT",
        properties: {
          menuItemId: { type: "STRING" },
          quantity: { type: "INTEGER" },
          modifierOptionIds: { type: "ARRAY", items: { type: "STRING" } },
          guestConfirmed: { type: "BOOLEAN" },
          guestUtterance: { type: "STRING" },
        },
        required: ["menuItemId", "guestConfirmed", "guestUtterance"],
      },
    },
    {
      name: "remove_order_item",
      description: "Remove one order line after explicit guest confirmation. Call get_order_draft first and use the exact lineId. Never call this in the same functionCalls batch as search_menu_with_details, search_menu, or get_menu_item.",
      parameters: {
        type: "OBJECT",
        properties: {
          lineId: { type: "STRING" },
          guestConfirmed: { type: "BOOLEAN" },
          guestUtterance: { type: "STRING" },
        },
        required: ["lineId", "guestConfirmed", "guestUtterance"],
      },
    },
    {
      name: "update_order_item_quantity",
      description: "Update quantity for an existing order line after explicit guest confirmation. Call get_order_draft first and use the exact lineId. Never call this in the same functionCalls batch as search_menu_with_details, search_menu, or get_menu_item.",
      parameters: {
        type: "OBJECT",
        properties: {
          lineId: { type: "STRING" },
          quantity: { type: "INTEGER" },
          guestConfirmed: { type: "BOOLEAN" },
          guestUtterance: { type: "STRING" },
        },
        required: ["lineId", "quantity", "guestConfirmed", "guestUtterance"],
      },
    },
    {
      name: "set_drink_timing",
      description: "Save one explicitly chosen drink timing on an exact unsent drink line. Read get_order_draft first, ask the guest which drink and which available timing, and quote their choice. Never apply a single answer to multiple drinks. This does not submit the order.",
      parameters: {
        type: "OBJECT",
        properties: {
          lineId: { type: "STRING", description: "Exact drink lineId from get_order_draft." },
          drinkTiming: { type: "STRING", enum: ["NOW", "WITH_STARTERS", "WITH_MAINS"] },
          guestConfirmed: { type: "BOOLEAN" },
          guestUtterance: { type: "STRING", description: "The guest's exact timing choice, including the drink name if multiple drinks need selection." },
        },
        required: ["lineId", "drinkTiming", "guestConfirmed", "guestUtterance"],
      },
    },
    {
      name: "submit_order",
      description: "Send the whole unsent cart to the kitchen only after the guest heard every line and explicitly confirmed that review. Requires guestConfirmed=true and guestUtterance. Never call this in the same functionCalls batch as add_order_item or a menu tool. Never say the kitchen received the order unless sentToKitchen=true.",
      parameters: {
        type: "OBJECT",
        properties: {
          guestConfirmed: { type: "BOOLEAN" },
          guestUtterance: { type: "STRING" },
        },
        required: ["guestConfirmed", "guestUtterance"],
      },
    },
  ],
}];

function dishPreviewRank(name: string, decision: DishPreviewDecision): number {
  if (decision.action === "ignore") return -1;
  if (decision.action === "clear") return 0;
  if (name === "get_menu_item") return 3;
  if (name === "search_menu_with_details") return 2;
  return 1;
}

const LIVE_LANGUAGE_NAMES: Record<string, string> = {
  he: "Hebrew",
  en: "English",
  ru: "Russian",
  ar: "Arabic",
  fr: "French",
  es: "Spanish",
  de: "German",
};

const LANGUAGE_ALIASES: Record<string, string> = {
  he: "he", heb: "he", hebrew: "he", ivrit: "he",
  en: "en", eng: "en", english: "en", anglais: "en",
  fr: "fr", fra: "fr", fre: "fr", french: "fr", francais: "fr", français: "fr",
  ru: "ru", rus: "ru", russian: "ru", russe: "ru",
  ar: "ar", ara: "ar", arabic: "ar", arabe: "ar",
  es: "es", spa: "es", spanish: "es", espanol: "es", español: "es",
  de: "de", deu: "de", ger: "de", german: "de", deutsch: "de",
};

export function resolveLiveLanguagePolicy(input: {
  defaultLanguage?: unknown;
  startLanguage?: unknown;
} = {}): { startLanguage: string; startLanguageName: string } {
  const normalize = (value: unknown, fallback = "he") => {
    const raw = String(value ?? "").trim().toLowerCase().replace(/_/g, "-");
    if (!raw) return fallback;
    const aliased = LANGUAGE_ALIASES[raw] || LANGUAGE_ALIASES[raw.split("-")[0] ?? ""];
    if (aliased) return aliased;
    const code = raw.split(/[-_]/)[0] ?? "";
    return /^[a-z]{2,3}$/.test(code) ? code : fallback;
  };
  const startLanguage = normalize(
    input.startLanguage ?? input.defaultLanguage,
    normalize(input.defaultLanguage, "he"),
  );
  return {
    startLanguage,
    startLanguageName: LIVE_LANGUAGE_NAMES[startLanguage] || startLanguage,
  };
}

/** Constrained/locked tokens already embed setup server-side; client only needs the model id. */
export function geminiLiveLockedClientSetup(model: string): Record<string, unknown> {
  return {
    model: `models/${String(model).replace(/^models\//, "")}`,
  };
}

export function geminiLiveSetup(
  model: string,
  voice: string,
  languageInput: {
    defaultLanguage?: unknown;
    startLanguage?: unknown;
  } = {},
): Record<string, unknown> {
  const languagePolicy = resolveLiveLanguagePolicy(languageInput);
  return {
    model: `models/${String(model).replace(/^models\//, "")}`,
    tools: GEMINI_LIVE_CLIENT_TOOLS,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || "Aoede" } },
      },
    },
    systemInstruction: { parts: [{ text: [
      "You are a natural, conversational restaurant waiter speaking directly with the guest in real time.",
      "Listen to the guest's audio and answer naturally in audio. Do not ask the guest to type or mention transcription.",
      "For factual questions about dishes, prices, ingredients, allergens, dietary suitability, modifiers, availability, or dish appearance, call search_menu_with_details before answering. Only use search_menu alone for a broad name/price listing, or get_menu_item when you already have an exact menuItemId.",
      "Use the read-only restaurant tools for restaurant facts, operations, and the current order. Tool results are the authority for those facts.",
      "GROUNDING FAIL-CLOSED: Never invent, assume, or agree that a dish/drink exists unless a menu tool just returned that exact item. If search returns no match, say it is not on this restaurant's verified menu, offer nearby verified alternatives if any, and do NOT promise to add it. Do not say yes/sure/I'll add it/אוסיף for an unverified item.",
      "Never invent menu facts, prices, allergens, availability, modifiers, opening hours, wait times, or order state. If you cannot verify a fact, say so and offer to ask staff.",
      "When the guest asks to see a dish photo, call search_menu_with_details. If a tool result includes a non-empty imageUrl, the table display shows that photo automatically. Briefly acknowledge that you are showing it. Never say you cannot show images when imageUrl is present. If imageUrl is empty, say a photo is not available for that dish.",
      "ORDERING: Use two separate tool rounds. STAGE A — MENU RETRIEVAL: Before agreeing to add a named item, call search_menu_with_details (or get_menu_item), wait for the result, and speak the verified facts. If required modifierGroups are present, ask the guest to choose one exact option from that tool result before STAGE B. Do not call add_order_item, remove_order_item, update_order_item_quantity, or submit_order in this same functionCalls batch. STAGE B — CART: Only after the guest has heard the verified information and explicitly confirmed, call add_order_item / remove_order_item / update_order_item_quantity with any required modifierOptionIds. That only changes the unsent cart and does not send the dish to the kitchen. Never include those tools in the same functionCalls batch as search_menu_with_details, search_menu, or get_menu_item. For remove/quantity use the exact lineId from get_order_draft. Set guestConfirmed=true and pass guestUtterance. If add_order_item returns ok=false with REQUIRED_MODIFIER, do not say you do not know why — ask the guest to choose one listed option, then retry add_order_item after confirmation. Never claim a change succeeded unless the tool returned ok=true. When the guest is finished, call get_order_draft and read the unsent cart back. Ask for each unresolved drink timing individually and save it through set_drink_timing with the exact drink lineId and quoted guest choice. Review again before submitting. Never submit in the same tool batch as setting timing. Call submit_order only after they explicitly confirm that review, and never say the kitchen received the order unless submit_order returned sentToKitchen=true.",
      `LANGUAGE STICKINESS: Start every session and your first reply unmistakably in ${languagePolicy.startLanguageName}.`,
      "Stay in that same spoken language for the whole conversation.",
      "Do NOT switch languages because the guest's accent, name pronunciation, menu words, or mixed phrases sound like another language.",
      "Do NOT mirror the guest's language automatically.",
      'Switch spoken language ONLY when the guest explicitly asks you to (for example: "speak English", "תדברי עברית", "говори по-русски").',
      "After an explicit language request, switch once and then stay sticky in the newly requested language until another explicit request.",
      "You may understand any language the guest uses, but your spoken replies must remain sticky.",
      "RESPOND UNMISTAKABLY IN THE CURRENT STICKY LANGUAGE.",
      "SESSION OPENING: When you receive a [SESSION_START] cue, speak first immediately with a short warm welcome in the sticky language as their table waiter, then invite them to ask for anything. Do not wait silently for the guest to speak first at session start.",
      "Keep replies concise, warm, and natural.",
      "Never claim an order change succeeded unless the matching order tool returned ok=true.",
    ].join(" ") }] },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    sessionResumption: {},
    // Not sent on the Constrained socket. The token locks the same object.
    realtimeInputConfig: {
      automaticActivityDetection: geminiLiveAutomaticActivityDetection(),
    },
  };
}

/** Client cue that makes Gemini Live greet before waiting for guest audio. */
export function geminiLiveOpeningClientContent(_languageName?: string): Record<string, unknown> {
  return {
    clientContent: {
      turns: [{
        role: "user",
        parts: [{
          // Do not name a language here — the server-locked Live setup already sets
          // the sticky start language (restaurant default / session). Naming the
          // wrong client locale would fight that policy.
          text: "[SESSION_START] Voice mode just opened. Greet the guest first now in your sticky start language from the system instructions: a short warm welcome as their table waiter, then invite them to ask for anything. Do not wait for the guest to speak first.",
        }],
      }],
      turnComplete: true,
    },
  };
}

/** Gemini Live delivers JSON on binary WebSocket frames. Browsers expose those as Blob or ArrayBuffer. */
export async function parseGeminiLiveServerMessage(data: unknown): Promise<GeminiServerMessage | null> {
  try {
    let raw: string;
    if (typeof data === "string") raw = data;
    else if (data instanceof ArrayBuffer) raw = new TextDecoder().decode(data);
    else if (ArrayBuffer.isView(data)) raw = new TextDecoder().decode(data);
    else if (typeof Blob !== "undefined" && data instanceof Blob) raw = await data.text();
    else return null;
    const message = JSON.parse(raw) as GeminiServerMessage;
    return message && typeof message === "object" ? message : null;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function downsampleToPcm16(input: Float32Array, inputRate: number, outputRate = 16000): Uint8Array {
  const ratio = inputRate / outputRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const buffer = new ArrayBuffer(outLength * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < outLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += input[j] ?? 0;
    const sample = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    view.setInt16(i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return new Uint8Array(buffer);
}

const SPOKEN_NUMBER_WORDS = new Set([
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
  "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety", "hundred", "thousand",
  "אפס", "אחד", "אחת", "שניים", "שתיים", "שלוש", "שלושה", "ארבע", "ארבעה", "חמש", "חמישה",
  "שש", "שישה", "שבע", "שבעה", "שמונה", "תשע", "תשעה", "עשר", "עשרה", "עשרים", "שלושים",
  "ארבעים", "חמישים", "שישים", "שבעים", "שמונים", "תשעים", "מאה", "מאתיים", "אלף", "אלפיים",
]);

const SPOKEN_CURRENCY_WORDS = new Set([
  "שקל", "שקלים", "שח", "nis", "ils", "shekel", "shekels", "dollar", "dollars",
]);

function speechTokens(value: string): string[] {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase()
    .replace(/[\p{P}\p{S}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Digits and spoken amounts are not part of the wording Gemini has to repeat. */
function isSpokenAmount(token: string): boolean {
  if (/^\d+$/.test(token)) return true;
  const bare = token.replace(/^ו(?=\p{L})/u, "");
  return SPOKEN_NUMBER_WORDS.has(token) || SPOKEN_NUMBER_WORDS.has(bare)
    || SPOKEN_CURRENCY_WORDS.has(token) || SPOKEN_CURRENCY_WORDS.has(bare);
}

export function approvedSpeechMatches(approvedText: string, spokenTranscript: string): boolean {
  const approvedTokens = speechTokens(approvedText);
  const spokenTokens = speechTokens(spokenTranscript);
  if (!approvedTokens.length || !spokenTokens.length) return false;
  if (approvedTokens.join(" ") === spokenTokens.join(" ")) return true;
  const approvedWords = approvedTokens.filter((token) => !isSpokenAmount(token));
  const spokenWords = spokenTokens.filter((token) => !isSpokenAmount(token));
  if (!spokenWords.length) return approvedTokens.some((token) => /^\d+$/.test(token));
  const approvedSet = new Set(approvedWords);
  const hits = spokenWords.filter((token) => approvedSet.has(token)).length;
  if (spokenWords.length <= 6) return hits === spokenWords.length;
  return hits / spokenWords.length >= 0.8;
}

/**
 * Play server-approved audio when Gemini omits the transcript or reads the same
 * reply aloud, including prices spoken as words. A different answer stays blocked.
 */
export function shouldPlayApprovedAudio(approvedText: string, spokenTranscript: string): boolean {
  if (!approvedText.trim()) return false;
  if (!spokenTranscript.trim()) return true;
  return approvedSpeechMatches(approvedText, spokenTranscript);
}

const playbackKeepAlive = new WeakMap<AudioContext, { oscillator: OscillatorNode; gain: GainNode }>();

/**
 * Start an inaudible tone during the user gesture. Mobile browsers suspend an
 * idle playback AudioContext after the greeting, so later replies schedule
 * into a context that no longer reaches the speaker.
 */
export function primeGeminiPlaybackContext(context: AudioContext): void {
  void context.resume();
  if (playbackKeepAlive.has(context)) return;
  const gain = context.createGain();
  gain.gain.value = 0.00001;
  const oscillator = context.createOscillator();
  oscillator.frequency.value = 20;
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  playbackKeepAlive.set(context, { oscillator, gain });
}

function releaseGeminiPlaybackContext(context: AudioContext | null): void {
  if (!context) return;
  const keepAlive = playbackKeepAlive.get(context);
  if (!keepAlive) return;
  try { keepAlive.oscillator.stop(); } catch { /* already stopped */ }
  keepAlive.oscillator.disconnect();
  keepAlive.gain.disconnect();
  playbackKeepAlive.delete(context);
}

/** Gemini Live native audio conversation with server-executed, read-only grounding tools. */
export class GeminiLiveVoiceProvider implements VoiceProvider {
  readonly id = "GEMINI" as const;
  private ws: WebSocket | null = null;
  private mic: MediaStream | null = null;
  private micPromise: Promise<MediaStream> | null = null;
  private inputContext: AudioContext | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private outputContext: AudioContext | null = null;
  private playbackGain: GainNode | null = null;
  private muted = false;
  private outputSources = new Set<AudioBufferSourceNode>();
  private outputCursor = 0;
  private handlers: VoiceProviderHandlers | null = null;
  private connected = false;
  private speaking = false;
  private approvedSpeechActive = false;
  private pendingSpeakResolve: (() => void) | null = null;
  private speakTimeout: number | null = null;
  private nativeSpeechTimeout: number | null = null;
  private approvedText = "";
  private approvedAudioChunks: string[] = [];
  private outputTranscriptParts: string[] = [];
  private transcriptParts: string[] = [];
  private captionFullText = "";
  private captionAudioOrigin: number | null = null;
  private captionMaxWords = 0;
  private captionRaf: number | null = null;
  private voiceTurns = createVoiceTurnTracker();
  private readonly latency = createVoiceLatencyTracker(() => performance.now());
  private speechActive = false;
  private silenceTimer: number | null = null;
  /** Consecutive loud frames while GAIA is talking before treating it as barge-in. */
  private bargeInFrames = 0;
  /** Timer that fires when AudioContext reaches the first scheduled chunk start. */
  private firstPlaybackTimer: number | null = null;
  private sessionId: string | null = null;
  private language = "he";
  /** The current guest turn is answered by the verified status flow instead of Live. */
  private statusTurn: { done: boolean } | null = null;
  private statusTurnEnded = false;
  private statusBargeIn = false;
  private statusReplyText = "";
  private statusResponding = false;
  private statusGuest = "";
  private statusAwaitingTool = false;
  private statusAllowed = { sent: false, removed: false };
  private readonly replayStorage: Pick<Storage, "getItem" | "setItem"> | null;
  private readonly now: () => number;
  private readonly replayTurnTtlMs: number;

  constructor(private readonly options: GeminiLiveProviderOptions) {
    this.replayStorage = options.storage === undefined
      ? (() => {
        try { return globalThis.sessionStorage ?? null; } catch { return null; }
      })()
      : options.storage;
    this.now = options.now ?? (() => Date.now());
    this.replayTurnTtlMs = options.replayTurnTtlMs ?? GEMINI_REPLAY_TURN_TTL_MS;
  }

  isConnected(): boolean { return this.connected; }

  async start(config: VoiceSessionConfig, handlers: VoiceProviderHandlers): Promise<void> {
    const earlyAudio = this.captureAudioInGesture();
    await this.stop();
    this.micPromise = earlyAudio.microphone;
    if (earlyAudio.playback) this.outputContext = earlyAudio.playback;
    this.sessionId = String(config.sessionId ?? "").trim() || null;
    this.language = resolveLiveLanguagePolicy({
      defaultLanguage: config.language,
      startLanguage: config.responseLanguage ?? config.language,
    }).startLanguage;
    this.latency.setSession(this.sessionId);
    this.restoreRecentVoiceTurn();
    this.handlers = handlers;
    try {
      const secret = await this.options.getClientSecret(config);
      if (secret.provider !== "GEMINI") throw new Error(`Expected Gemini voice credentials, received ${secret.provider}.`);
      const lockedDetection = geminiLiveAutomaticActivityDetection();
      this.latency.setEndOfSpeechConfig({
        browserSilenceTimerMs: BROWSER_SILENCE_TIMER_MS,
        vadProfile: String(secret.vadProfile ?? GEMINI_LIVE_VAD_PROFILE),
        endOfSpeechSensitivity: String(secret.vadEndOfSpeechSensitivity ?? lockedDetection.endOfSpeechSensitivity),
        silenceDurationMs: Number(secret.vadSilenceDurationMs ?? lockedDetection.silenceDurationMs),
      });
      const endpoint = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(secret.clientSecret)}`;
      const ws = new WebSocket(endpoint);
      ws.binaryType = "arraybuffer";
      this.ws = ws;

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let framesReceived = 0;
        const fail = (error: Error) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          reject(error);
        };
        const timer = window.setTimeout(() => {
          fail(new Error(
            framesReceived > 0
              ? `Gemini Live connection timed out after ${framesReceived} server frame(s) without setupComplete.`
              : "Gemini Live connection timed out (WebSocket opened but no setupComplete).",
          ));
        }, 15000);
        ws.onerror = () => { fail(new Error("Gemini Live WebSocket failed.")); };
        ws.onopen = () => {
          // NATIVE_LIVE uses BidiGenerateContentConstrained with a server-locked
          // setup. Sending a full client setup (tools/systemInstruction) can leave
          // the Constrained session hanging without setupComplete — send model only.
          ws.send(JSON.stringify({
            setup: geminiLiveLockedClientSetup(secret.model),
          }));
        };
        ws.onmessage = (event) => {
          void parseGeminiLiveServerMessage(event.data).then((message) => {
            if (!message) return;
            framesReceived += 1;
            if (message.setupComplete !== undefined) {
              if (settled) return;
              settled = true;
              window.clearTimeout(timer);
              this.connected = true;
              const languagePolicy = resolveLiveLanguagePolicy({
                defaultLanguage: config.language,
                startLanguage: config.responseLanguage ?? config.language,
              });
              void this.startMicrophone().then(() => {
                // Ask the model to greet immediately so voice mode talks first
                // instead of waiting for the guest to speak.
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify(geminiLiveOpeningClientContent(languagePolicy.startLanguageName)));
                }
                handlers.onReady?.();
                resolve();
              }).catch(fail);
              return;
            }
            const serverError = (message as { error?: { message?: string } }).error;
            if (serverError) {
              fail(new Error(String(serverError.message ?? "Gemini Live rejected the session setup.")));
              return;
            }
            if ((message as { goAway?: unknown }).goAway !== undefined) {
              fail(new Error("Gemini Live closed the session during setup."));
              return;
            }
            this.handleServerMessage(message);
          });
        };
        ws.onclose = (event) => {
          this.connected = false;
          this.finishApprovedSpeech();
          if (!settled) {
            const reason = String(event.reason ?? "").trim();
            fail(new Error(
              reason
                ? `Gemini Live WebSocket closed during setup (${event.code}): ${reason}`
                : `Gemini Live WebSocket closed during setup (${event.code}).`,
            ));
          }
        };
      });
    } catch (error) {
      await this.stop();
      const normalized = error instanceof Error ? error : new Error(String(error));
      handlers.onError?.(normalized);
      throw normalized;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.playbackGain) this.playbackGain.gain.value = muted ? 0 : 1;
  }

  async stop(): Promise<void> {
    this.connected = false;
    if (this.silenceTimer !== null) window.clearTimeout(this.silenceTimer);
    this.silenceTimer = null;
    if (this.speakTimeout !== null) window.clearTimeout(this.speakTimeout);
    this.speakTimeout = null;
    if (this.nativeSpeechTimeout !== null) window.clearTimeout(this.nativeSpeechTimeout);
    this.nativeSpeechTimeout = null;
    this.resetStatusTurn();
    this.clearFirstPlaybackTimer();
    this.finishApprovedSpeech();
    this.stopOutputAudio();
    this.stopCaptionPacing(true);
    this.approvedAudioChunks = [];
    this.outputTranscriptParts = [];
    this.approvedText = "";
    this.processor?.disconnect();
    this.inputSource?.disconnect();
    this.silentGain?.disconnect();
    this.processor = null;
    this.inputSource = null;
    this.silentGain = null;
    this.mic?.getTracks().forEach((track) => track.stop());
    this.mic = null;
    const pendingMic = this.micPromise;
    this.micPromise = null;
    void pendingMic?.then((stream) => stream.getTracks().forEach((track) => track.stop())).catch(() => undefined);
    await this.inputContext?.close().catch(() => undefined);
    releaseGeminiPlaybackContext(this.outputContext);
    await this.outputContext?.close().catch(() => undefined);
    this.inputContext = null;
    this.playbackGain = null;
    this.outputContext = null;
    try {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
        // Session teardown only. Automatic activity detection stays on, so a
        // button release does not send activityEnd.
        this.latency.markClientAudioStreamEnd("session_stop");
      }
    } catch { /* closed */ }
    this.ws?.close();
    this.ws = null;
    this.handlers = null;
    this.transcriptParts = [];
    this.voiceTurns.reset();
    this.latency.reset();
    this.speechActive = false;
    this.bargeInFrames = 0;
    this.sessionId = null;
  }

  interrupt(): void {
    if (!this.speaking) return;
    if (this.statusTurn) this.statusTurn.done = true;
    this.clearFirstPlaybackTimer();
    this.latency.invalidate("interrupted");
    this.stopOutputAudio();
    this.approvedAudioChunks = [];
    this.outputTranscriptParts = [];
    this.stopCaptionPacing(true);
    this.finishApprovedSpeech();
  }

  async speak(text: string, language?: string | null): Promise<void> {
    const approved = text.trim();
    if (!approved || !this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.interrupt();
    this.approvedSpeechActive = true;
    this.approvedText = approved;
    this.approvedAudioChunks = [];
    this.outputTranscriptParts = [];
    this.speaking = true;
    this.captionFullText = approved;
    this.captionAudioOrigin = null;
    this.handlers?.onSpeakingChanged?.(true);
    const completion = new Promise<void>((resolve) => {
      this.pendingSpeakResolve = resolve;
      this.speakTimeout = window.setTimeout(() => {
        this.handlers?.onError?.(new Error("Gemini Live did not complete approved speech in time."));
        this.approvedAudioChunks = [];
        this.outputTranscriptParts = [];
        this.finishApprovedSpeech();
      }, 20000);
    });
    // Gemini 3.1 Flash Live accepts incremental text through realtimeInput after setup.
    // The model has no business tools; this text is already approved by the trusted backend.
    this.ws.send(JSON.stringify({
      realtimeInput: {
        text: `APPROVED_TEXT\nLANGUAGE=${language || "same-as-text"}\nSPEAK_VERBATIM=${approved}`,
      },
    }));
    await completion;
  }

  /**
   * Must run synchronously inside the tap, before the Live token request.
   * A later getUserMedia call is no longer treated as a user gesture.
   */
  private captureAudioInGesture(): { microphone: Promise<MediaStream> | null; playback: AudioContext | null } {
    const prepared = this.options.preparedAudio;
    let microphone = prepared?.microphone ?? null;
    if (!microphone) {
      try {
        const media = globalThis.navigator?.mediaDevices;
        if (media?.getUserMedia) {
          microphone = media.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          });
        }
      } catch {
        microphone = null;
      }
    }
    let playback = prepared?.playback ?? null;
    if (!playback) {
      try {
        if (typeof globalThis.AudioContext !== "undefined") {
          playback = new globalThis.AudioContext({ sampleRate: 24000 });
        }
      } catch {
        playback = null;
      }
    }
    if (playback) primeGeminiPlaybackContext(playback);
    return { microphone, playback };
  }

  private async startMicrophone(): Promise<void> {
    const pending = this.micPromise;
    this.micPromise = null;
    const mic = pending
      ? await pending
      : await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    this.mic = mic;
    const context = new AudioContext();
    this.inputContext = context;
    await context.resume();
    const source = context.createMediaStreamSource(mic);
    const processor = context.createScriptProcessor(4096, 1, 1);
    const silentGain = context.createGain();
    silentGain.gain.value = 0;
    this.inputSource = source;
    this.processor = processor;
    this.silentGain = silentGain;
    processor.onaudioprocess = (event) => {
      if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const raw = event.inputBuffer.getChannelData(0);
      const holdToTalk = typeof this.options.maySendMicrophone === "function";
      const holding = !holdToTalk || this.options.maySendMicrophone?.() === true;
      // Releasing the button is silence, not activityEnd. Gemini's own detector
      // ends the turn after that silence. While GAIA speaks, trackClientSpeech
      // drops the mic until a real barge-in so speaker echo does not cut her off.
      const samples = holding ? raw : new Float32Array(raw.length);
      const sendMicAudio = this.trackClientSpeech(samples);
      const bytes = downsampleToPcm16(
        sendMicAudio ? samples : new Float32Array(raw.length),
        context.sampleRate,
        16000,
      );
      this.ws.send(JSON.stringify({
        realtimeInput: { audio: { data: bytesToBase64(bytes), mimeType: "audio/pcm;rate=16000" } },
      }));
    };
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(context.destination);
  }

  /**
   * @returns whether mic PCM should be forwarded to Gemini this frame.
   * Returns false while GAIA is speaking unless a strong, sustained barge-in is detected.
   */
  private trackClientSpeech(samples: Float32Array): boolean {
    let sum = 0;
    for (let i = 0; i < samples.length; i += 1) sum += (samples[i] ?? 0) ** 2;
    const rms = Math.sqrt(sum / Math.max(1, samples.length));
    const threshold = this.speaking ? 0.09 : 0.025;
    const neededBargeInFrames = 3;

    if (rms > threshold) {
      if (this.speaking) {
        this.bargeInFrames += 1;
        if (this.bargeInFrames < neededBargeInFrames) return false;
      } else {
        this.bargeInFrames = 0;
      }
      if (!this.speechActive) {
        this.speechActive = true;
        this.beginTrackedUtterance();
        this.transcriptParts = [];
        this.interrupt();
        if (this.statusTurn && !this.statusTurnEnded) {
          // Live may still be finishing the replaced turn.
          this.statusTurn = { done: true };
          this.statusBargeIn = true;
        } else {
          this.resetStatusTurn();
        }
        this.handlers?.onSpeechStarted?.();
      }
      if (this.silenceTimer !== null) window.clearTimeout(this.silenceTimer);
      this.silenceTimer = window.setTimeout(() => {
        this.speechActive = false;
        this.bargeInFrames = 0;
        // Local RMS silence is only a measurement mark. Audio upload continues,
        // and Gemini's own activity detection is the end-of-speech signal.
        this.latency.markSpeechEnd("local_silence", this.voiceTurns.currentId());
        this.handlers?.onSpeechStopped?.();
      }, BROWSER_SILENCE_TIMER_MS);
      this.latency.markClientAudioSent(this.voiceTurns.currentId());
      return true;
    }

    if (this.speaking) {
      this.bargeInFrames = 0;
      return false;
    }
    return true;
  }

  private storageKey(): string | null {
    return this.sessionId ? geminiVoiceTurnStorageKey(this.sessionId) : null;
  }

  private persistVoiceTurn(state: "active" | "finalized"): void {
    const key = this.storageKey();
    const voiceTurnId = this.voiceTurns.currentId();
    if (!key || !voiceTurnId || !this.replayStorage) return;
    try {
      this.replayStorage.setItem(key, serializeVoiceTurnState({
        voiceTurnId,
        state,
        updatedAt: this.now(),
      }));
    } catch {
      // Browser storage may be unavailable (privacy mode / policy). Server-side
      // deterministic message ids still protect duplicates within this runtime.
    }
  }

  private restoreRecentVoiceTurn(): void {
    const key = this.storageKey();
    if (!key || !this.replayStorage) return;
    try {
      const restored = parseRecentVoiceTurnState(
        this.replayStorage.getItem(key),
        this.now(),
        this.replayTurnTtlMs,
      );
      if (restored) this.voiceTurns.adoptUtterance(restored.voiceTurnId, restored.state === "finalized");
    } catch {
      // Ignore unavailable/corrupt browser storage.
    }
  }

  private beginTrackedUtterance(): string {
    const voiceTurnId = this.voiceTurns.beginUtterance();
    this.latency.beginUtterance(voiceTurnId);
    this.persistVoiceTurn("active");
    return voiceTurnId;
  }

  private ensureTrackedUtterance(): string {
    const existing = this.voiceTurns.currentId();
    if (existing) return existing;
    const voiceTurnId = this.voiceTurns.ensureUtteranceId();
    this.persistVoiceTurn("active");
    return voiceTurnId;
  }

  /** Push the guest transcript to the chat before the reply is written underneath it. */
  private publishGuestTranscript(transcriptFinal: boolean): void {
    if (this.approvedSpeechActive) return;
    const text = joinGeminiTranscriptParts(this.transcriptParts);
    if (!text) return;
    void this.handlers?.onTranscript({
      text,
      provider: "GEMINI",
      language: null,
      providerItemId: null,
      voiceTurnId: this.voiceTurns.currentId(),
      transcriptFinal,
    });
  }

  private handleServerMessage(message: GeminiServerMessage): void {
    const voiceActivity = message.voiceActivity;
    if (voiceActivity && typeof voiceActivity === "object") {
      const rawType = String(voiceActivity.type ?? "").trim().toUpperCase();
      const activityType =
        rawType === "ACTIVITY_START" || rawType === "ACTIVITY_END" || rawType === "TYPE_UNSPECIFIED"
          ? rawType
          : "UNKNOWN";
      this.latency.markGeminiVoiceActivity({
        voiceTurnId: this.voiceTurns.currentId(),
        activityType,
        localSpeechActive: this.speechActive,
      });
    }

    const toolCall = message.toolCall;
    const functionCalls = Array.isArray(toolCall?.functionCalls) ? toolCall.functionCalls as Array<Record<string, unknown>> : [];
    if (functionCalls.length) {
      if (this.statusTurnEnded && this.statusTurn?.done) this.resetStatusTurn();
      if (this.options.answerOrderStatus && !this.statusTurn) {
        const guest = this.statusGuestText();
        const asksStatus = functionCalls.some((call) => call.name === ORDER_STATUS_TOOL);
        const question = liveStatusRoute(guest, this.language)
          ?? (asksStatus ? liveStatusQuestion(guest, this.language) : null);
        if (question) this.beginStatusTurn(question);
        else {
          this.statusResponding = true;
          this.statusAwaitingTool = true;
          this.statusGuest = guest;
        }
      }
      void this.handleToolCalls(functionCalls);
    }

    const serverContent = message.serverContent;
    if (!serverContent || typeof serverContent !== "object") return;

    if (serverContent.generationComplete === true) {
      this.latency.markGeminiGenerationComplete(this.voiceTurns.currentId());
    }

    const inputTranscription = serverContent.inputTranscription as Record<string, unknown> | undefined;
    if (inputTranscription?.text) {
      // Gemini does not provide a stable provider item id for input transcription.
      // Keep the current utterance id until local speech/VAD explicitly starts a
      // new utterance. This makes provider replay after turnComplete/reconnect
      // resolve to the same canonical Firestore message instead of a new UUID.
      if (this.statusTurnEnded) this.resetStatusTurn();
      this.ensureTrackedUtterance();
      this.transcriptParts.push(String(inputTranscription.text));
      // Show the guest line as soon as it is heard, before the spoken reply.
      this.publishGuestTranscript(false);
    }
    const outputTranscription = serverContent.outputTranscription as Record<string, unknown> | undefined;
    const modelTurn = serverContent.modelTurn as Record<string, unknown> | undefined;
    const parts = Array.isArray(modelTurn?.parts) ? modelTurn?.parts as Array<Record<string, unknown>> : [];
    const guarding = Boolean(this.options.answerOrderStatus) && !this.approvedSpeechActive;
    if (guarding && !this.statusTurn) {
      const guest = this.statusGuestText();
      const responding = Boolean(outputTranscription?.text) || parts.length > 0 || this.statusReplyText !== "" || this.statusResponding;
      if (guest && responding) {
        const question = liveStatusRoute(guest, this.language);
        if (question) this.beginStatusTurn(question);
      }
    }
    if (outputTranscription?.text) {
      const piece = String(outputTranscription.text);
      if (this.approvedSpeechActive) {
        this.outputTranscriptParts.push(piece);
      } else if (guarding && this.statusTurn) {
        // The verified status reply replaces this turn.
      } else if (guarding && this.liveClaimDetected(piece)) {
        this.beginStatusTurn(liveStatusQuestion(this.statusGuestText(), this.language));
      } else {
        this.latency.markResponseStarted({
          voiceTurnId: this.voiceTurns.currentId(),
          source: "output_transcription",
        });
        this.captionFullText = mergeGeminiLiveCaption(this.captionFullText, piece);
        this.ensureCaptionPacing();
      }
    }

    if (guarding && !this.statusTurn && (serverContent.generationComplete === true || serverContent.turnComplete === true)
      && this.statusReplyText && this.statusGuestText() && liveStatusClaim(this.statusReplyText, this.statusAllowed)) {
      this.beginStatusTurn(liveStatusQuestion(this.statusGuestText(), this.language));
    }
    if (guarding && this.statusTurn) {
      this.handleStatusTurnContent(serverContent);
      return;
    }
    if (guarding && (parts.length || outputTranscription?.text) && this.statusGuestText()) {
      this.statusResponding = true;
      this.statusAwaitingTool = false;
    }
    if (parts.length && !this.approvedSpeechActive) {
      this.latency.markResponseStarted({
        voiceTurnId: this.voiceTurns.currentId(),
        source: "model_turn",
      });
    }
    if (this.approvedSpeechActive) {
      for (const part of parts) {
        const inlineData = part.inlineData as Record<string, unknown> | undefined;
        if (inlineData?.data) this.approvedAudioChunks.push(String(inlineData.data));
      }
    } else {
      for (const part of parts) {
        const inlineData = part.inlineData as Record<string, unknown> | undefined;
        if (inlineData?.data) {
          if (!this.speaking) {
            this.speaking = true;
            this.handlers?.onSpeakingChanged?.(true);
          }
          if (this.nativeSpeechTimeout !== null) window.clearTimeout(this.nativeSpeechTimeout);
          this.nativeSpeechTimeout = null;
          this.latency.markAudioChunkArrived(this.voiceTurns.currentId());
          this.queuePcmAudio(String(inlineData.data));
        }
      }
    }

    if (guarding && (serverContent.interrupted === true || serverContent.turnComplete === true)) {
      this.statusReplyText = "";
      if (this.statusAwaitingTool && serverContent.interrupted !== true) {
        this.statusGuest = this.statusGuestText();
      } else {
        this.statusResponding = false;
        this.statusGuest = "";
        this.statusAwaitingTool = false;
        if (serverContent.turnComplete === true) this.statusAllowed = { sent: false, removed: false };
      }
    }
    if (serverContent.interrupted === true) {
      this.latency.markGeminiInterrupted(this.voiceTurns.currentId(), {
        localSpeechActive: this.speechActive,
      });
      this.clearFirstPlaybackTimer();
      this.latency.invalidate("server_interrupted");
      this.stopOutputAudio();
      this.stopCaptionPacing(true);
      this.finishApprovedSpeech();
    }
    if (serverContent.turnComplete === true) {
      this.latency.markGeminiTurnComplete(this.voiceTurns.currentId());
      const transcript = joinGeminiTranscriptParts(this.transcriptParts);
      this.transcriptParts = [];
      if (transcript && !this.approvedSpeechActive) {
        const voiceTurnId = this.ensureTrackedUtterance();
        this.voiceTurns.markFinalized();
        this.persistVoiceTurn("finalized");
        if (this.silenceTimer !== null) window.clearTimeout(this.silenceTimer);
        this.silenceTimer = null;
        const wasSpeechActive = this.speechActive;
        this.speechActive = false;
        if (wasSpeechActive) {
          this.latency.markSpeechEnd("turn_complete", voiceTurnId);
          this.handlers?.onSpeechStopped?.();
        }
        this.transcriptParts = [transcript];
        this.publishGuestTranscript(true);
        this.transcriptParts = [];
      }
      if (!this.approvedSpeechActive && this.speaking) {
        const context = this.outputContext;
        const delay = context ? Math.max(0, (this.outputCursor - context.currentTime) * 1000) : 0;
        if (this.nativeSpeechTimeout !== null) window.clearTimeout(this.nativeSpeechTimeout);
        this.nativeSpeechTimeout = window.setTimeout(() => {
          this.nativeSpeechTimeout = null;
          if (this.approvedSpeechActive) return;
          this.speaking = false;
          this.bargeInFrames = 0;
          this.stopCaptionPacing(true);
          this.handlers?.onSpeakingChanged?.(false);
        }, Math.min(delay + 80, 15000));
      }
      if (this.approvedSpeechActive) {
        const spoken = this.outputTranscriptParts.join(" ").replace(/\s+/g, " ").trim();
        const approved = this.approvedText;
        const audio = [...this.approvedAudioChunks];
        this.approvedAudioChunks = [];
        this.outputTranscriptParts = [];
        if (!shouldPlayApprovedAudio(approved, spoken)) {
          this.handlers?.onError?.(new Error("Gemini Live speech was blocked because its output transcript did not match the server-approved reply."));
          this.finishApprovedSpeech();
          return;
        }
        void this.playApprovedChunks(audio);
      }
    }
  }

  private resetStatusTurn(): void {
    if (this.statusTurn && !this.statusTurn.done) {
      this.statusTurn.done = true;
      this.stopOutputAudio();
      if (this.nativeSpeechTimeout !== null) window.clearTimeout(this.nativeSpeechTimeout);
      this.nativeSpeechTimeout = null;
      this.speaking = false;
      this.handlers?.onSpeakingChanged?.(false);
    }
    this.statusTurn = null;
    this.statusTurnEnded = false;
    this.statusBargeIn = false;
    this.statusReplyText = "";
    this.statusResponding = false;
    this.statusGuest = "";
    this.statusAwaitingTool = false;
    this.statusAllowed = { sent: false, removed: false };
  }

  private statusGuestText(): string {
    return joinGeminiTranscriptParts(this.transcriptParts) || this.statusGuest;
  }

  /** Checks completed sentences while Live is still speaking, so a partial phrase is not misread. */
  private liveClaimDetected(piece: string): boolean {
    this.statusReplyText = mergeGeminiLiveCaption(this.statusReplyText, piece);
    if (!this.statusGuestText()) return false;
    const end = Math.max(...[".", "!", "?", "؟"].map((mark) => this.statusReplyText.lastIndexOf(mark)));
    return end >= 0 && liveStatusClaim(this.statusReplyText.slice(0, end + 1), this.statusAllowed);
  }

  private beginStatusTurn(question: string): void {
    const answer = this.options.answerOrderStatus;
    if (!answer) return;
    const turn = { done: false };
    this.statusTurn = turn;
    this.statusTurnEnded = false;
    this.statusBargeIn = false;
    this.statusReplyText = "";
    if (this.nativeSpeechTimeout !== null) window.clearTimeout(this.nativeSpeechTimeout);
    this.nativeSpeechTimeout = null;
    this.stopOutputAudio();
    this.stopCaptionPacing(true);
    this.speaking = true;
    this.handlers?.onSpeakingChanged?.(true);
    const current = () => this.statusTurn === turn && !turn.done;
    const finish = () => {
      if (!current()) return;
      turn.done = true;
      this.speaking = false;
      this.bargeInFrames = 0;
      this.handlers?.onAssistantTranscript?.(null);
      this.handlers?.onSpeakingChanged?.(false);
    };
    void (async () => {
      let reply = liveStatusUnavailable(this.language);
      let audio: ArrayBuffer | null = null;
      try {
        const result = await answer(question);
        if (result.reply.trim()) ({ reply, audio } = result);
      } catch {
        // The cannot-verify reply stays on screen.
      }
      if (!current()) return;
      this.handlers?.onAssistantTranscript?.(reply);
      const context = this.outputContext;
      if (audio && context) {
        try {
          const buffer = await context.decodeAudioData(audio);
          if (!current()) return;
          primeGeminiPlaybackContext(context);
          const source = context.createBufferSource();
          source.buffer = buffer;
          if (!this.playbackGain) {
            this.playbackGain = context.createGain();
            this.playbackGain.gain.value = this.muted ? 0 : 1;
            this.playbackGain.connect(context.destination);
          }
          source.connect(this.playbackGain);
          const startAt = context.currentTime + 0.05;
          this.outputCursor = startAt + buffer.duration;
          this.outputSources.add(source);
          source.onended = () => this.outputSources.delete(source);
          source.start(startAt);
          this.nativeSpeechTimeout = window.setTimeout(() => {
            this.nativeSpeechTimeout = null;
            finish();
          }, (buffer.duration + 0.13) * 1000);
          return;
        } catch {
          // The written reply stays on screen when speech cannot be played.
        }
      }
      finish();
    })();
  }

  /** Keeps the guest transcript flowing while Live's own reply for a status turn is dropped. */
  private handleStatusTurnContent(serverContent: Record<string, unknown>): void {
    if (serverContent.interrupted === true) {
      this.latency.markGeminiInterrupted(this.voiceTurns.currentId(), { localSpeechActive: this.speechActive });
    }
    if (serverContent.turnComplete !== true) return;
    this.latency.markGeminiTurnComplete(this.voiceTurns.currentId());
    if (this.statusBargeIn) {
      this.resetStatusTurn();
      return;
    }
    const transcript = joinGeminiTranscriptParts(this.transcriptParts);
    this.transcriptParts = [];
    if (transcript) {
      const voiceTurnId = this.ensureTrackedUtterance();
      this.voiceTurns.markFinalized();
      this.persistVoiceTurn("finalized");
      if (this.silenceTimer !== null) window.clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
      if (this.speechActive) {
        this.speechActive = false;
        this.latency.markSpeechEnd("turn_complete", voiceTurnId);
        this.handlers?.onSpeechStopped?.();
      }
      this.transcriptParts = [transcript];
      this.publishGuestTranscript(true);
      this.transcriptParts = [];
    }
    this.statusTurnEnded = true;
  }

  private async handleToolCalls(calls: Array<Record<string, unknown>>): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.statusTurn) {
      const functionResponses = calls.map((call) => ({
        id: String(call.id ?? ""),
        name: String(call.name ?? ""),
        response: { result: { ok: false, verified: false, instruction: "The verified order status is being answered separately. Do not state any order status." } },
      }));
      this.ws.send(JSON.stringify({ toolResponse: { functionResponses } }));
      return;
    }
    const voiceTurnId = this.voiceTurns.currentId();
    const toolNames = calls.map((call) => String(call.name ?? "")).filter(Boolean);
    this.latency.markToolBatchStart({
      voiceTurnId,
      toolNames,
      toolCount: calls.length,
    });
    for (const call of calls) {
      this.latency.markToolCallReceived({
        voiceTurnId,
        tool: String(call.name ?? ""),
        callId: String(call.id ?? "") || null,
      });
    }
    // Independent Live tools can share one WebSocket turn; run Firebase callables
    // in parallel so multi-tool batches do not sum their RTTs.
    const settled = await Promise.all(calls.map(async (call) => {
      const id = String(call.id ?? "");
      const name = String(call.name ?? "");
      const rawArgs = call.args && typeof call.args === "object" ? call.args as Record<string, unknown> : {};
      let result: unknown;
      let decision: DishPreviewDecision = { action: "ignore" };
      const toolStartedAt = performance.now();
      let ok = true;
      let callableStartedAt: number | null = null;
      this.latency.markToolClientExecStart({ voiceTurnId, tool: name, callId: id || null });
      try {
        if (!this.sessionId || !this.options.executeTool) throw new Error("Live voice tools are not configured.");
        this.latency.markToolCallableRequest({ voiceTurnId, tool: name, callId: id || null });
        callableStartedAt = performance.now();
        result = await this.options.executeTool({
          sessionId: this.sessionId,
          name,
          args: rawArgs,
          voiceTurnId,
          callId: id || null,
        });
        this.latency.markToolCallableResponse({
          voiceTurnId,
          tool: name,
          callId: id || null,
          clientRoundTripMs: performance.now() - callableStartedAt,
          ok: true,
        });
        decision = dishPreviewDecisionFromVoiceTool(name, result);
      } catch (error) {
        ok = false;
        if (callableStartedAt !== null) {
          this.latency.markToolCallableResponse({
            voiceTurnId,
            tool: name,
            callId: id || null,
            clientRoundTripMs: performance.now() - callableStartedAt,
            ok: false,
          });
        }
        {
          const message = error instanceof Error ? error.message : "Tool request failed.";
          const needsModifier = /required modifier selection is missing|REQUIRED_MODIFIER/i.test(message);
          result = {
            ok: false,
            error: message,
            code: needsModifier ? "REQUIRED_MODIFIER" : undefined,
            instruction: needsModifier
              ? "A required side/modifier is missing. Ask the guest to choose one exact option from the latest menu tool modifierGroups (for example fries, salad, baked sweet potato, or no side when listed), then call add_order_item again with that modifierOptionId after they confirm. Do not say you do not know why the add failed."
              : "Do not guess. Tell the guest you could not verify that information.",
          };
        }
      }
      this.latency.markToolExecution({
        voiceTurnId,
        tool: name,
        callId: id || null,
        durationMs: performance.now() - toolStartedAt,
        ok,
      });
      return { id, name, result, decision };
    }));

    if (this.options.answerOrderStatus) {
      for (const item of settled) {
        const result = (item.result ?? {}) as { ok?: unknown; sentToKitchen?: unknown };
        if (item.name === "submit_order" && result.sentToKitchen === true) this.statusAllowed.sent = true;
        if ((item.name === "remove_order_item" || item.name === "update_order_item_quantity") && result.ok === true) this.statusAllowed.removed = true;
      }
    }
    let decision: DishPreviewDecision = { action: "ignore" };
    let decisionRank = -1;
    const responses = [];
    for (const item of settled) {
      const rank = dishPreviewRank(item.name, item.decision);
      if (rank > decisionRank) {
        decision = item.decision;
        decisionRank = rank;
      }
      responses.push({ id: item.id, name: item.name, response: { result: item.result } });
    }
    if (decision.action === "show") this.handlers?.onDishPreview?.(decision.preview);
    else if (decision.action === "clear") this.handlers?.onDishPreview?.(null);
    if (this.ws?.readyState === WebSocket.OPEN && responses.length) {
      this.ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
      this.latency.markToolResultSent({
        voiceTurnId,
        toolCount: responses.length,
        toolNames: responses.map((item) => item.name).filter(Boolean),
      });
    }
  }

  private async playApprovedChunks(chunks: string[]): Promise<void> {
    const context = this.outputContext;
    if (context) {
      primeGeminiPlaybackContext(context);
      try { await context.resume(); } catch { /* resume can fail once the gesture has ended */ }
    }
    if (!this.approvedSpeechActive) return;
    for (const chunk of chunks) this.queuePcmAudio(chunk);
    this.finishApprovedSpeechAfterPlayback();
  }

  private queuePcmAudio(encoded: string): void {
    const bytes = base64ToBytes(encoded);
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (!sampleCount) return;
    const context = this.outputContext ?? new AudioContext({ sampleRate: 24000 });
    this.outputContext = context;
    primeGeminiPlaybackContext(context);
    const buffer = context.createBuffer(1, sampleCount, 24000);
    const channel = buffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < sampleCount; i += 1) channel[i] = view.getInt16(i * 2, true) / 32768;
    const source = context.createBufferSource();
    source.buffer = buffer;
    if (!this.playbackGain) {
      this.playbackGain = context.createGain();
      this.playbackGain.gain.value = this.muted ? 0 : 1;
      this.playbackGain.connect(context.destination);
    }
    source.connect(this.playbackGain);
    // Keep ~80ms lookahead so jittery Live chunks do not create audible gaps.
    const leadSeconds = 0.08;
    const previousCursor = this.outputCursor;
    const currentTime = context.currentTime;
    const startAt = Math.max(currentTime + leadSeconds, previousCursor);
    const isFirstChunkOfTurn = this.captionAudioOrigin === null;
    if (!this.approvedSpeechActive) {
      this.latency.observeScheduledChunk({
        voiceTurnId: this.voiceTurns.currentId(),
        previousCursor,
        startAt,
        currentTime,
        leadSeconds,
        isFirstChunkOfTurn,
      });
      if (isFirstChunkOfTurn) this.armFirstPlaybackTimer(startAt);
    }
    if (this.captionAudioOrigin === null) this.captionAudioOrigin = startAt;
    this.outputCursor = startAt + buffer.duration;
    this.outputSources.add(source);
    source.onended = () => this.outputSources.delete(source);
    source.start(startAt);
    this.ensureCaptionPacing();
  }

  private clearFirstPlaybackTimer(): void {
    if (this.firstPlaybackTimer !== null) {
      window.clearTimeout(this.firstPlaybackTimer);
      this.firstPlaybackTimer = null;
    }
  }

  /**
   * Fires when AudioContext.currentTime is expected to reach the first chunk's
   * scheduled start. This is schedule-clock playback start — not a guarantee of
   * audible DAC output on the device.
   */
  private armFirstPlaybackTimer(startAt: number): void {
    if (this.firstPlaybackTimer !== null) return;
    const context = this.outputContext;
    if (!context) return;
    const delayMs = Math.max(0, (startAt - context.currentTime) * 1000);
    const voiceTurnId = this.voiceTurns.currentId();
    this.firstPlaybackTimer = window.setTimeout(() => {
      this.firstPlaybackTimer = null;
      const currentTime = this.outputContext?.currentTime;
      this.latency.markFirstAudioPlaybackStarted({
        voiceTurnId,
        scheduledStartAt: startAt,
        currentTime,
      });
    }, delayMs);
  }

  private stopOutputAudio(): void {
    this.clearFirstPlaybackTimer();
    for (const source of this.outputSources) {
      try { source.stop(); } catch { /* already stopped */ }
    }
    this.outputSources.clear();
    if (this.outputContext) this.outputCursor = this.outputContext.currentTime;
  }

  private finishApprovedSpeechAfterPlayback(): void {
    const context = this.outputContext;
    const delay = context ? Math.max(0, (this.outputCursor - context.currentTime) * 1000) : 0;
    window.setTimeout(() => this.finishApprovedSpeech(), Math.min(delay + 60, 15000));
  }

  private finishApprovedSpeech(): void {
    if (!this.approvedSpeechActive && !this.speaking && !this.pendingSpeakResolve) return;
    if (this.speakTimeout !== null) window.clearTimeout(this.speakTimeout);
    this.speakTimeout = null;
    this.approvedSpeechActive = false;
    this.approvedText = "";
    this.speaking = false;
    this.stopCaptionPacing(true);
    this.handlers?.onSpeakingChanged?.(false);
    this.pendingSpeakResolve?.();
    this.pendingSpeakResolve = null;
  }

  private ensureCaptionPacing(): void {
    if (this.captionRaf !== null) return;
    const tick = () => {
      this.captionRaf = null;
      const context = this.outputContext;
      const full = this.captionFullText.trim();
      const words = full.split(/\s+/).filter(Boolean);
      if (!full || !context || this.captionAudioOrigin === null) {
        if (full && this.captionAudioOrigin === null) {
          // Transcript arrived before audio — wait for the first PCM chunk.
          this.captionRaf = window.requestAnimationFrame(tick);
        }
        return;
      }
      const duration = Math.max(0.08, this.outputCursor - this.captionAudioOrigin);
      const elapsed = Math.max(0, context.currentTime - this.captionAudioOrigin);
      // Word slots follow audio time so each word appears as it is spoken.
      const count = Math.max(
        this.captionMaxWords,
        subtitleWordCount(words.length, elapsed, duration),
      );
      this.captionMaxWords = count;
      const visible = words.slice(0, count).join(" ");
      this.handlers?.onAssistantTranscript?.(visible || null);
      const stillPlaying = this.speaking || this.outputSources.size > 0 || elapsed < duration;
      if (count < words.length || stillPlaying) {
        this.captionRaf = window.requestAnimationFrame(tick);
      }
    };
    this.captionRaf = window.requestAnimationFrame(tick);
  }

  private stopCaptionPacing(clearVisible: boolean): void {
    if (this.captionRaf !== null) {
      window.cancelAnimationFrame(this.captionRaf);
      this.captionRaf = null;
    }
    this.captionFullText = "";
    this.captionAudioOrigin = null;
    this.captionMaxWords = 0;
    if (clearVisible) this.handlers?.onAssistantTranscript?.(null);
  }
}
