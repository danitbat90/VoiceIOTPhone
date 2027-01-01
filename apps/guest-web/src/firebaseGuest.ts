import { GeminiLiveVoiceProvider, primeGeminiPlaybackContext, type RealtimeClientSecret, type VoiceProviderHandlers } from "@voice-iot-waiter/ai-providers";
import { normalizePaletteId, readStoredLocale } from "@voice-iot-waiter/i18n";
import { signInAnonymously } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { doc, onSnapshot } from "firebase/firestore";
import {
  assistantPayload,
  ensureAnonymousGuest,
  joinPayload,
  mapGuestMenuItem,
  menuPayload,
  type GuestAnswer,
  type GuestJoinResult,
  type GuestTablePreview,
  type GuestEntryServices,
  type GuestMenuResult,
  type GuestCartLine,
  type GuestComplaintInput,
  type GuestOrder,
  type GuestOrderInput,
  type GuestServiceKind,
  type GuestServiceRequestRow,
  type GuestServices,
  type GuestTableBill,
  type GuestTableView,
  type GuestVoiceHandlers,
} from "./entryFlow";
import { getFirebaseAuth, getFirebaseFirestore, getFirebaseFunctions } from "./firebase";

interface JoinWire {
  session?: {
    id?: unknown;
    tableLabel?: unknown;
    restaurantName?: unknown;
    branchName?: unknown;
    themeId?: unknown;
    status?: unknown;
  };
  participant?: { language?: unknown; displayName?: unknown };
  menu?: GuestMenuResult | null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function toJoinResult(data: JoinWire): GuestJoinResult {
  const session = data?.session;
  const id = text(session?.id);
  const status = text(session?.status);
  if (!id || status !== "OPEN") {
    const error = new Error("This table session is not available.");
    (error as Error & { code: string }).code = "functions/failed-precondition";
    throw error;
  }
  const branchName = text(session?.branchName);
  const menu = data.menu && Array.isArray(data.menu.items) ? toMenuResult(data.menu) : undefined;
  return {
    session: {
      id,
      tableLabel: text(session?.tableLabel),
      restaurantName: text(session?.restaurantName),
      branchName: branchName || null,
      themeId: normalizePaletteId(session?.themeId),
      status,
    },
    language: text(data.participant?.language) || undefined,
    displayName: text(data.participant?.displayName) || undefined,
    ...(menu ? { menu } : {}),
  };
}

function toMenuResult(data: GuestMenuResult | null | undefined): GuestMenuResult {
  return {
    restaurantName: text(data?.restaurantName),
    branchName: text(data?.branchName) || null,
    tableLabel: text(data?.tableLabel),
    currency: text(data?.currency) || "ILS",
    themeId: normalizePaletteId(data?.themeId),
    empty: !Array.isArray(data?.items) || data.items.length === 0,
    categories: Array.isArray(data?.categories) ? data.categories : [],
    items: Array.isArray(data?.items) ? data.items.map((item) => mapGuestMenuItem(item)) : [],
    transcriptPrivacy: data?.transcriptPrivacy,
    messages: Array.isArray(data?.messages) ? data.messages : [],
    ...(data?.order ? { order: toOrder(data.order) } : data?.order === null ? { order: null } : {}),
  };
}

function toCartLine(line: Partial<GuestCartLine> | null | undefined): GuestCartLine {
  return {
    lineId: text(line?.lineId),
    menuItemId: text(line?.menuItemId),
    ...(line?.drinkTiming ? { drinkTiming: line.drinkTiming } : {}),
    ...(line?.serviceOrderId ? { serviceOrderId: line.serviceOrderId } : {}),
    ...(line?.shared ? {
      shared: true,
      ...(line.allocationMode === "ALL" || line.allocationMode === "SUBSET"
        ? { allocationMode: line.allocationMode, allocationParticipantIds: line.allocationParticipantIds ?? [] }
        : {}),
    } : {}),
    quantity: Number(line?.quantity ?? 1) || 1,
    modifierOptionIds: Array.isArray(line?.modifierOptionIds) ? line.modifierOptionIds.map((id) => text(id)).filter(Boolean) : [],
    notes: text(line?.notes),
    allergyFlag: line?.allergyFlag === true,
    ...(line?.allergyText ? { allergyText: line.allergyText } : {}),
    guestAllergens: Array.isArray(line?.guestAllergens) ? line.guestAllergens.map((id) => text(id)).filter(Boolean) : [],
  };
}

function toOrder(data: Partial<GuestOrder> | null | undefined): GuestOrder {
  return {
    orderId: text(data?.orderId) || null,
    status: text(data?.status) || "DRAFT",
    currency: text(data?.currency) || "ILS",
    items: Array.isArray(data?.items) ? data.items : [],
    subtotal: Number(data?.subtotal ?? 0) || 0,
    unsentCart: Array.isArray(data?.unsentCart) ? data.unsentCart.map((line) => toCartLine(line)) : undefined,
    ok: data?.ok,
    error: text(data?.error),
  };
}

function toAnswer(data: Partial<GuestAnswer> | null | undefined): GuestAnswer {
  return {
    reply: text(data?.reply),
    quickReplies: Array.isArray(data?.quickReplies) ? data.quickReplies.map(text).filter(Boolean) : undefined,
    addConfirmation: data?.addConfirmation === true,
    groundingStatus: text(data?.groundingStatus),
    menuInformationUnavailable: data?.menuInformationUnavailable === true,
    orderingUnavailable: data?.orderingUnavailable === true,
    assistantUnavailable: data?.assistantUnavailable === true,
    sessionClosed: data?.sessionClosed === true,
    unsentCart: Array.isArray(data?.unsentCart) ? data.unsentCart.map((line) => toCartLine(line)) : undefined,
    orderSubmitted: data?.orderSubmitted === true,
    orderConfirmationRequested: data?.orderConfirmationRequested === true,
  };
}

/** A backend-signed chat turn. Held only in memory for this page. */
interface GuestVoiceTurn {
  id: string;
  issuedAt: number;
  question: string;
  reply: string;
  proof: string;
}

const MAX_VOICE_TURNS = 10;

let activeVoice: GeminiLiveVoiceProvider | null = null;
let speechSource: AudioBufferSourceNode | null = null;
let speechGeneration = 0;

function stopSpeechPlayback() {
  speechGeneration += 1;
  const source = speechSource;
  speechSource = null;
  if (!source) return;
  try { source.stop(); } catch { /* already stopped */ }
  source.disconnect();
}

function wavBytes(audio: string): Uint8Array {
  const binary = atob(audio);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

const LIVE_ORDER_TOOLS = new Set(["add_order_item", "remove_order_item", "update_order_item_quantity", "set_drink_timing", "submit_order"]);

function liveOrderChanged(name: string, data: unknown): boolean {
  if (!LIVE_ORDER_TOOLS.has(name) || !data || typeof data !== "object") return false;
  return (data as { ok?: unknown }).ok !== false;
}

export function createGuestServices(): GuestServices & GuestEntryServices {
  let preparedPlayback: AudioContext | null = null;
  let voiceHistory: { key: string; turns: GuestVoiceTurn[]; latest: GuestVoiceTurn | null } = { key: "", turns: [], latest: null };
  const historyFor = (sessionId: string) => {
    const key = `${getFirebaseAuth().currentUser?.uid ?? ""}:${sessionId}`;
    if (voiceHistory.key !== key) voiceHistory = { key, turns: [], latest: null };
    return voiceHistory;
  };
  const askSigned = async (sessionId: string, message: string, language: string, drinkTiming?: import("./entryFlow").GuestDrinkTiming, idempotencyKey?: string) => {
    const callable = httpsCallable<ReturnType<typeof assistantPayload> & { drinkTiming?: import("./entryFlow").GuestDrinkTiming; idempotencyKey?: string }, GuestAnswer & { voiceTurn?: GuestVoiceTurn }>(getFirebaseFunctions(), "askGuestMenuAssistant");
    const result = await callable({ ...assistantPayload(sessionId, message, language), ...(drinkTiming ? { drinkTiming } : {}), ...(idempotencyKey ? { idempotencyKey } : {}) });
    const history = historyFor(sessionId);
    const turn = result.data?.voiceTurn;
    history.latest = null;
    if (turn && typeof turn.proof === "string") {
      history.latest = turn;
      history.turns = [...history.turns.filter((row) => row.id !== turn.id), turn].slice(-MAX_VOICE_TURNS);
    }
    return { answer: toAnswer(result.data), turn: history.latest };
  };
  return {
    preparePlayback: () => {
      try {
        preparedPlayback ??= new AudioContext({ sampleRate: 24000 });
        primeGeminiPlaybackContext(preparedPlayback);
      } catch {
        // Joining works even when audio playback is unavailable.
      }
    },
    ensureAnonymous: () => ensureAnonymousGuest(getFirebaseAuth(), () => signInAnonymously(getFirebaseAuth())),
    preview: async (publicToken) => {
      const callable = httpsCallable<{ publicToken: string }, GuestTablePreview>(getFirebaseFunctions(), "getGuestTablePreview");
      const data = (await callable({ publicToken })).data;
      return {
        tableLabel: text(data?.tableLabel),
        restaurantName: text(data?.restaurantName),
        logoUrl: typeof data?.logoUrl === "string" ? data.logoUrl : null,
        branchName: text(data?.branchName) || null,
        themeId: normalizePaletteId(data?.themeId),
        ...(typeof data?.voiceEnabled === "boolean" ? { voiceEnabled: data.voiceEnabled } : {}),
        status: data?.status === "CLOSED" ? "CLOSED" : "OPEN",
        joinedGuests: Array.isArray(data?.joinedGuests) ? data.joinedGuests.map((guest) => text(guest)).filter(Boolean) : [],
        ownDisplayName: text(data?.ownDisplayName) || null,
        ...(data?.movedVisit === true ? { movedVisit: true } : {}),
      };
    },
    saveLanguage: async (sessionId, language) => {
      const callable = httpsCallable(getFirebaseFunctions(), "setGuestLanguage");
      await callable({ sessionId, language });
    },
    resumeVisit: async (publicToken) => {
      const callable = httpsCallable<{ publicToken: string; resumeVisit: true }, JoinWire>(getFirebaseFunctions(), "joinOrCreateTableSession");
      return toJoinResult((await callable({ publicToken, resumeVisit: true })).data);
    },
    resumeMovedVisit: async (publicToken) => {
      const callable = httpsCallable<{ publicToken: string; resumeMovedVisit: true }, JoinWire>(getFirebaseFunctions(), "joinOrCreateTableSession");
      const result = await callable({ publicToken, resumeMovedVisit: true });
      return toJoinResult(result.data);
    },
    join: async (publicToken: string, displayName?: string, language = readStoredLocale()) => {
      const callable = httpsCallable<ReturnType<typeof joinPayload> & { language: string }, JoinWire>(getFirebaseFunctions(), "joinOrCreateTableSession");
      const result = await callable({ ...joinPayload(publicToken, displayName), language });
      return toJoinResult(result.data);
    },
    loadMenu: async (sessionId: string, language = readStoredLocale()) => {
      const callable = httpsCallable<ReturnType<typeof menuPayload>, GuestMenuResult>(getFirebaseFunctions(), "getGuestBranchMenu");
      const result = await callable(menuPayload(sessionId, language));
      return toMenuResult(result.data);
    },
    ask: async (sessionId, message, language, drinkTiming, idempotencyKey) =>
      (await askSigned(sessionId, message, language, drinkTiming, idempotencyKey)).answer,
    speakReply: async (sessionId: string) => {
      stopSpeechPlayback();
      const generation = speechGeneration;
      try {
        let playback = preparedPlayback;
        playback ??= new AudioContext({ sampleRate: 24000 });
        preparedPlayback = playback;
        primeGeminiPlaybackContext(playback);
        const callable = httpsCallable<{ sessionId: string; voiceTurn?: GuestVoiceTurn }, { mimeType?: string | null; audio?: string | null }>(getFirebaseFunctions(), "speakGuestMenuReply");
        const voiceTurn = historyFor(sessionId).latest;
        const result = await callable({ sessionId, ...(voiceTurn ? { voiceTurn } : {}) });
        const audio = text(result.data?.audio);
        if (!audio || generation !== speechGeneration) return;
        if (playback.state === "suspended") await playback.resume();
        if (generation !== speechGeneration) return;
        const bytes = wavBytes(audio);
        const copy = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(copy).set(bytes);
        const buffer = await playback.decodeAudioData(copy);
        if (generation !== speechGeneration) return;
        const source = playback.createBufferSource();
        source.buffer = buffer;
        source.connect(playback.destination);
        speechSource = source;
        source.onended = () => {
          if (speechSource === source) speechSource = null;
        };
        source.start();
      } catch {
        // The written reply stays on screen when speech cannot be played.
      }
    },
    stopSpeech: () => { stopSpeechPlayback(); },
    loadOrder: async (sessionId: string) => {
      const callable = httpsCallable<{ sessionId: string }, GuestOrder>(getFirebaseFunctions(), "getGuestTableOrder");
      const result = await callable({ sessionId });
      return toOrder(result.data);
    },
    saveDraftCart: async (sessionId: string, lines: GuestCartLine[]) => {
      const callable = httpsCallable<{ sessionId: string; lines: GuestCartLine[] }, { lines: GuestCartLine[] }>(getFirebaseFunctions(), "saveGuestDraftCart");
      const { data } = await callable({ sessionId, lines });
      // Never confirm an older server's silent downgrade to a personal dish.
      for (const line of lines.filter(row => row.shared)) {
        const saved = data.lines?.find(row => row.lineId === line.lineId);
        if (!saved?.shared || saved.allocationMode !== line.allocationMode ||
          JSON.stringify([...(saved.allocationParticipantIds ?? [])].sort()) !== JSON.stringify([...(line.allocationParticipantIds ?? [])].sort())) {
          throw new Error("Shared draft allocation not confirmed");
        }
      }
    },
    submitOrder: async (sessionId, idempotencyKey, drinkTiming, quantityConfirmed) => {
      const callable = httpsCallable<{ sessionId: string; idempotencyKey: string; drinkTiming?: import("./entryFlow").GuestDrinkTiming; quantityConfirmed?: boolean }, { orderId: string; grossTotalMinor: number }>(getFirebaseFunctions(), "submitGuestOrder");
      const result = await callable({ sessionId, idempotencyKey, ...(drinkTiming ? { drinkTiming } : {}), ...(quantityConfirmed ? { quantityConfirmed } : {}) });
      return result.data;
    },
    loadBill: async (sessionId: string) => {
      const callable = httpsCallable<{ sessionId: string }, GuestTableBill>(getFirebaseFunctions(), "getGuestTableBill");
      const result = await callable({ sessionId });
      // Old servers strip sharing metadata before saving. Never send them shared drafts.
      return { ...result.data, sharedDraftsEnabled: result.data.sharedDraftsEnabled === true };
    },
    loadTableView: async (sessionId: string) => {
      const callable = httpsCallable<{ sessionId: string }, GuestTableView>(getFirebaseFunctions(), "getGuestTableView");
      const result = await callable({ sessionId });
      return result.data;
    },
    subscribeGuestUpdates: (sessionId, onChange) => {
      const ref = doc(getFirebaseFirestore(), "tableSessions", sessionId, "guestUpdates", "current");
      let previous: { menu?: string; bill?: string } | undefined;
      return onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache) {
          previous = undefined;
          onChange("offline");
          return;
        }
        const data = snapshot.data();
        const next = { menu: data?.menu?.valueOf(), bill: data?.bill?.valueOf() };
        if (!previous) onChange("sync");
        else {
          if (previous.menu !== next.menu) onChange("menu");
          if (previous.bill !== next.bill) onChange("bill");
        }
        previous = next;
      }, () => onChange("offline"));
    },
    subscribeTableView: (sessionId, onView, onError) => {
      let disposed = false;
      let retried = false;
      let unsubscribe: (() => void) | undefined;
      const attach = () => {
        if (disposed) return;
        unsubscribe = onSnapshot(
          doc(getFirebaseFirestore(), "tableSessions", sessionId, "guestView", "current"),
          { includeMetadataChanges: true },
          (snapshot) => {
            if (!disposed && !snapshot.metadata.fromCache && snapshot.exists()) onView(snapshot.data() as GuestTableView);
          },
          (error) => {
            // A legacy projection is intentionally unreadable. Ask the scoped
            // server callable to publish the current redacted format and reattach.
            if (disposed) return;
            if (retried || error.code !== "permission-denied") return onError?.();
            retried = true;
            unsubscribe?.();
            const refresh = httpsCallable<{ sessionId: string }, GuestTableView>(getFirebaseFunctions(), "getGuestTableView");
            void refresh({ sessionId }).then(({ data }) => {
              if (disposed) return;
              onView(data);
              attach();
            }).catch(() => { if (!disposed) onError?.(); });
          },
        );
      };
      attach();
      return () => { disposed = true; unsubscribe?.(); };
    },
    setSharedAllocation: async (sessionId, orderId, mode, participantIds, expectedVersion) => {
      const callable = httpsCallable(getFirebaseFunctions(), "setSharedDishAllocation");
      await callable({ sessionId, orderId, mode, participantIds, ...(expectedVersion !== undefined && { expectedVersion }) });
    },
    viewerId: () => getFirebaseAuth().currentUser?.uid ?? null,
    cancelReservation: async (accountId: string) => {
      const callable = httpsCallable(getFirebaseFunctions(), "cancelItemPaymentAccount");
      await callable({ accountId });
    },
    requestPayment: async (sessionId, billAmountMinor, _zero, idempotencyKey, selections) => {
      const callable = httpsCallable(getFirebaseFunctions(), "createGuestPaymentRequest");
      await callable({ sessionId, billAmountMinor, tipAmountMinor: 0, idempotencyKey, ...(selections?.length ? { selections } : {}) });
    },
    cancelCashRequest: async (intentId: string) => {
      const callable = httpsCallable(getFirebaseFunctions(), "cancelGuestPaymentRequest");
      await callable({ intentId });
    },
    payplusCheckout: async input => {
      const callable = httpsCallable<typeof input, {url?: string; paid?: boolean; pending?: boolean; cancelPending?: boolean; released?: boolean}>(getFirebaseFunctions(), "payplusCheckout");
      return (await callable(input)).data;
    },
    completeCheckout: async (sessionId, payment, idempotencyKey) => {
      const callable = httpsCallable<unknown, { paymentId: string }>(getFirebaseFunctions(), "completeGuestCheckout");
      return (await callable({ sessionId, idempotencyKey, ...payment })).data;
    },
    addOrderLine: async (sessionId: string, input: GuestOrderInput) => {
      const callable = httpsCallable<GuestOrderInput & { sessionId: string }, GuestOrder>(getFirebaseFunctions(), "addGuestOrderLine");
      const result = await callable({ sessionId, ...input });
      const order = toOrder(result.data);
      if (order.ok === false) {
        throw Object.assign(new Error(order.error || "The item could not be added."), { code: "functions/failed-precondition" });
      }
      return order;
    },
    startVoice: async (sessionId: string, language: string, handlers: GuestVoiceHandlers) => {
      const microphone = typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia
        ? navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        })
        : Promise.reject(new Error("Microphone is unavailable."));
      let playback = preparedPlayback;
      preparedPlayback = null;
      try {
        playback ??= new AudioContext({ sampleRate: 24000 });
        primeGeminiPlaybackContext(playback);
      } catch {
        playback = null;
      }
      await activeVoice?.stop().catch(() => undefined);
      const provider = new GeminiLiveVoiceProvider({
        preparedAudio: { microphone, playback },
        maySendMicrophone: handlers.maySendMicrophone,
        getClientSecret: async () => {
          const callable = httpsCallable<{ sessionId: string; language: string; voiceTurns?: GuestVoiceTurn[] }, RealtimeClientSecret>(getFirebaseFunctions(), "createGuestLiveVoiceSecret");
          const voiceTurns = historyFor(sessionId).turns;
          const result = await callable({ sessionId, language, ...(voiceTurns.length ? { voiceTurns } : {}) });
          if (result.data.provider !== "GEMINI" || !result.data.clientSecret) {
            throw new Error("Guest voice requires a Gemini Live session.");
          }
          return result.data;
        },
        answerOrderStatus: async (question) => {
          const { answer, turn } = await askSigned(sessionId, question, language);
          if (!turn || turn.reply !== answer.reply) return { reply: "", audio: null };
          try {
            const callable = httpsCallable<{ sessionId: string; voiceTurn: GuestVoiceTurn }, { audio?: string | null }>(getFirebaseFunctions(), "speakGuestMenuReply");
            const audio = text((await callable({ sessionId, voiceTurn: turn })).data?.audio);
            if (!audio) return { reply: turn.reply, audio: null };
            const bytes = wavBytes(audio);
            const copy = new ArrayBuffer(bytes.byteLength);
            new Uint8Array(copy).set(bytes);
            return { reply: turn.reply, audio: copy };
          } catch {
            return { reply: turn.reply, audio: null };
          }
        },
        executeTool: async (input) => {
          const review = input.name === "submit_order" ? handlers.reviewSubmission?.() : undefined;
          if (review?.blocked) {
            handlers.onOrderChanged?.();
            return { ok: false, sentToKitchen: false, instruction: "Nothing sent. Review the cart. Resolve any missing drink timing, then ask the guest to confirm any quantity of four or more with a separate yes or no before the final submission." };
          }
          const callable = httpsCallable(getFirebaseFunctions(), "executeGuestLiveVoiceTool");
          const result = await callable({
            sessionId: input.sessionId,
            name: input.name,
            args: review ? { ...input.args, drinkTiming: review.drinkTiming ?? null, quantityConfirmed: review.quantityConfirmed === true } : input.args,
            voiceTurnId: input.voiceTurnId ?? null,
            callId: input.callId ?? null,
            language,
          });
          if (liveOrderChanged(input.name, result.data)) handlers.onOrderChanged?.();
          return result.data;
        },
      });
      activeVoice = provider;
      provider.setMuted(handlers.initiallyMuted ?? false);
      const bridge: VoiceProviderHandlers = {
        onReady: handlers.onReady,
        onSpeechStarted: handlers.onSpeechStarted,
        onSpeakingChanged: handlers.onSpeakingChanged,
        onAssistantTranscript: handlers.onAssistantTranscript,
        onDishPreview: (preview) => handlers.onDishPreview?.(preview ? { name: preview.name, imageUrl: preview.imageUrl } : null),
        onError: handlers.onError,
        onTranscript: (event) => {
          const text = String(event.text ?? "").trim();
          if (!text || event.provider !== "GEMINI") return;
          // Live owns this turn: it speaks and calls menu tools itself.
          // Typing uses askGuestMenuAssistant and the separate TTS callable.
          handlers.onGuestTranscript?.(text, event.transcriptFinal !== false, event.voiceTurnId);
        },
      };
      await provider.start({ sessionId, language, responseLanguage: language, noiseReduction: "near_field" }, bridge);
    },
    setVoiceMuted: (muted) => { activeVoice?.setMuted(muted); },
    requestService: async (sessionId: string, kind: GuestServiceKind, note?: string, idempotencyKey?: string) => {
      await httpsCallable(getFirebaseFunctions(), "requestGuestService")({ sessionId, kind, note: note ?? "", ...(idempotencyKey ? { idempotencyKey } : {}) });
    },
    requestComplaint: async (sessionId: string, input: GuestComplaintInput, idempotencyKey?: string) => {
      const result = await httpsCallable<unknown, { requestId: string }>(getFirebaseFunctions(), "requestGuestComplaint")({
        sessionId,
        kind: input.kind,
        note: input.note,
        remakeRequested: input.remakeRequested,
        ...(input.remakeDeclined ? { remakeDeclined: true } : {}),
        ...(input.orderId ? { orderId: input.orderId } : {}),
        ...(input.lineId ? { lineId: input.lineId } : {}),
        ...(input.requestId ? { requestId: input.requestId } : {}),
        ...(idempotencyKey ? { idempotencyKey } : {}),
      });
      return result.data;
    },
    cancelService: async (sessionId: string, kind: GuestServiceKind, requestId?: string) => {
      await httpsCallable(getFirebaseFunctions(), "cancelGuestService")({ sessionId, kind, ...(requestId ? { requestId } : {}) });
    },
    subscribeServiceRequests: (sessionId, onRows) => {
      const uid = getFirebaseAuth().currentUser?.uid;
      if (!uid) {
        onRows([]);
        return () => undefined;
      }
      const kinds = new Set(["CUTLERY", "NAPKINS", "WATER", "STAFF", "TAKEAWAY", "HIGH_CHAIR", "BILL", "MISSING_ITEM", "RETURN_DISH", "COLD", "WRONG", "OTHER"]);
      return onSnapshot(
        doc(getFirebaseFirestore(), "tableSessions", sessionId, "participants", uid),
        (snapshot) => {
          const rows = snapshot.data()?.serviceRequests;
          onRows(Array.isArray(rows) ? rows.flatMap((row): GuestServiceRequestRow[] => {
            const kind = String(row?.kind ?? "");
            const status = row?.status === "COMPLETED" ? "COMPLETED" : row?.status === "PENDING" ? "PENDING" : "";
            const requestedAtMs = Number(row?.requestedAtMs ?? 0);
            if (!kinds.has(kind) || !status || !Number.isFinite(requestedAtMs)) return [];
            return [{ requestId: typeof row.requestId === "string" ? row.requestId : undefined, complaint: row.complaint === true, kind: kind as GuestServiceKind, status, requestedAtMs, note: String(row?.note ?? "") }];
          }) : []);
        },
        () => onRows([]),
      );
    },
    stopVoice: async () => {
      const current = activeVoice;
      activeVoice = null;
      await current?.stop();
    },
  };
}
