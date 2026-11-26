import {
  appendFinalVoiceGuestMessage,
  appendGuestConversationMessage,
  isFinalVoiceTranscript,
  isVoiceTranscriptScrubbed,
  requestGuestAgentTurn,
  createConversationSession,
  getDeviceEnrollment,
  getManagedDevice,
  markDeviceSeen,
  redeemDeviceBrowserHandoff,
  requestDeviceEnrollment,
  subscribePublicConversationMessages,
  subscribeDeviceConversationSessions,
  subscribeDeviceEnrollment,
  subscribeManagedDevice,
  subscribeOrderDraft,
  type ConversationMessage,
  type ConversationSession,
  type ManagedDevice,
  type OrderDraft,
} from "@voice-iot-waiter/firebase-data";
import { LanguageSwitcher, ThemeToggle, useI18n } from "@voice-iot-waiter/i18n";
import { onAuthStateChanged, signInAnonymously, signInWithCustomToken } from "firebase/auth";
import { useEffect, useRef, useState } from "react";
import type { VoiceDishPreview } from "@voice-iot-waiter/ai-providers";
import { GaiaLiveVoice } from "./GaiaLiveVoice";
import { createDeviceVoiceProvider } from "./voice";
import { canStartTextTurn, selectActiveConversationId } from "./conversationLifecycle";
import { shouldRestartDeviceSession } from "./deviceAuth";
import { getDb, getFirebaseAuth, getFirebaseFunctions, initFirebase } from "./firebase";
import { clearHandoffFromLocation, notifyGaiaShell, shellOwnsHeartbeat } from "./shellBridge";

function stopLocalWaitFiller() {
  if (typeof window !== "undefined") window.speechSynthesis?.cancel();
}

function speakLocalWaitFiller(language?: string | null) {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  const lang = String(language ?? "he").toLowerCase();
  const text = lang.startsWith("ru") ? "Один момент." : lang.startsWith("en") ? "One moment." : "רגע אחד.";
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang.startsWith("ru") ? "ru-RU" : lang.startsWith("en") ? "en-US" : "he-IL";
  stopLocalWaitFiller();
  window.speechSynthesis.speak(utterance);
}

async function sendGuestTurnAndProcess(input: Parameters<typeof appendGuestConversationMessage>[1]) {
  const messageId = await appendGuestConversationMessage(getDb(), input);
  try {
    await requestGuestAgentTurn(getFirebaseFunctions(), {
      sessionId: input.sessionId,
      messageId,
    });
    return { messageId, gatewayWarning: null };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown callable error";
    return {
      messageId,
      gatewayWarning: `The message was saved, but the AI gateway call failed: ${detail}`,
    };
  }
}

function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 40 40" aria-hidden>
      <circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M12 22c0-4.4 3.6-8 8-8s8 3.6 8 8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path d="M10 22h20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M14 26h12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M20 10v3M16 11.5c1.2-1 2.6-1.5 4-1.5s2.8.5 4 1.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg className="mic-icon" viewBox="0 0 24 24" aria-hidden>
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path
        d="M6 11a6 6 0 0 0 12 0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M12 17v3M9 20h6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function App() {
  const { t, locale } = useI18n();
  const tRef = useRef(t);
  tRef.current = t;
  const [ready, setReady] = useState(false);
  const [device, setDevice] = useState<ManagedDevice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [conversationMode, setConversationMode] = useState<"TEXT" | "LIVE_VOICE">(
    () => (shellOwnsHeartbeat() ? "LIVE_VOICE" : "TEXT"),
  );
  const [showOrder, setShowOrder] = useState(false);
  const [conversationSessions, setConversationSessions] = useState<ConversationSession[]>([]);
  const [conversationSessionsReady, setConversationSessionsReady] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationMessages, setConversationMessages] = useState<ConversationMessage[]>([]);
  const [conversationOrder, setConversationOrder] = useState<OrderDraft | null>(null);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [voiceState, setVoiceState] = useState<"IDLE" | "CONNECTING" | "LISTENING" | "SPEAKING" | "ERROR">("IDLE");
  const [voiceUiLanguage, setVoiceUiLanguage] = useState<string>(locale);
  const [assistantCaption, setAssistantCaption] = useState<string | null>(null);
  const [dishPreview, setDishPreview] = useState<VoiceDishPreview | null>(null);
  const voiceStateRef = useRef(voiceState);
  voiceStateRef.current = voiceState;
  const voiceProviderRef = useRef<ReturnType<typeof createDeviceVoiceProvider> | null>(null);
  const lastSpokenMessageRef = useRef<string | null>(null);
  const lastCommandRef = useRef<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const ensureConversationRef = useRef<Promise<string> | null>(null);
  const interactionLockRef = useRef(false);
  const forceNewConversationRef = useRef(false);
  const voiceGenerationRef = useRef(0);
  const deviceRef = useRef(device);
  const localeRef = useRef(locale);
  const conversationSessionsRef = useRef(conversationSessions);
  const conversationSessionsReadyRef = useRef(conversationSessionsReady);
  const conversationIdRef = useRef(conversationId);
  const activeConversation = conversationSessions.find((session) => session.id === conversationId) ?? null;
  const activeConversationRef = useRef(activeConversation);
  deviceRef.current = device;
  localeRef.current = locale;

  useEffect(() => {
    // Prefer device language (synced from restaurant.voiceStartLanguage) for Live captions.
    const next = device?.language
      || activeConversation?.currentGuestLanguage
      || activeConversation?.language
      || locale;
    if (voiceState === "IDLE" || voiceState === "ERROR") setVoiceUiLanguage(next);
  }, [
    device?.language,
    activeConversation?.currentGuestLanguage,
    activeConversation?.language,
    locale,
    voiceState,
  ]);
  conversationSessionsRef.current = conversationSessions;
  conversationSessionsReadyRef.current = conversationSessionsReady;
  conversationIdRef.current = conversationId;
  activeConversationRef.current = activeConversation;

  useEffect(() => {
    initFirebase();
    const params = new URLSearchParams(window.location.search);
    const deviceId = params.get("deviceId");
    const handoffTicket = params.get("handoff");
    const heartbeatOwnedByShell = shellOwnsHeartbeat();
    let cancelled = false;
    let stopDevice: (() => void) | null = null;
    let stopEnrollment: (() => void) | null = null;
    let heartbeat: number | null = null;
    let connectedDeviceId: string | null = null;
    let connectInFlight: Promise<void> | null = null;
    let handoffInFlight: Promise<void> | null = null;
    let lastTableId: string | null = null;

    const stopLiveDevice = () => {
      stopDevice?.();
      stopDevice = null;
      connectedDeviceId = null;
      if (heartbeat !== null) window.clearInterval(heartbeat);
      heartbeat = null;
    };

    const connectApprovedDevice = (): Promise<void> => {
      if (!deviceId || cancelled || connectedDeviceId === deviceId) return Promise.resolve();
      if (connectInFlight) return connectInFlight;
      connectInFlight = (async () => {
        stopLiveDevice();
        const found = await getManagedDevice(getDb(), deviceId);
        if (!found) throw new Error(tRef.current.device.notSeeded);
        if (cancelled) return;
        connectedDeviceId = found.id;
        lastTableId = found.tableId;
        setDevice(found);
        setReady(found.enabled);
        if (!found.enabled) {
          setError("This device is disabled in the Admin platform.");
          setStatusMessage(null);
          notifyGaiaShell({ type: "DEVICE_DISABLED", deviceId: found.id });
          return;
        }
        setError(null);
        setStatusMessage(null);
        notifyGaiaShell({
          type: "HOSTED_UI_READY",
          deviceId: found.id,
          tableId: found.tableId,
          tableLabel: found.tableLabel,
          configVersion: found.configVersion,
        });
        // Physical shell owns durable heartbeats when heartbeat=shell.
        if (!heartbeatOwnedByShell) {
          await markDeviceSeen(getDb(), found.id);
          if (cancelled) return;
          heartbeat = window.setInterval(() => {
            void markDeviceSeen(getDb(), found.id).catch(() => undefined);
          }, 60_000);
        }
        stopDevice = subscribeManagedDevice(
          getDb(),
          found.id,
          (next) => {
            if (!next) return;
            setDevice(next);
            setReady(next.enabled);
            if (!next.paired || !next.authUid) {
              setReady(false);
              setError("This device was unpaired. Return to QR enrollment on the device shell.");
              notifyGaiaShell({ type: "DEVICE_REVOKED", deviceId: next.id });
              return;
            }
            if (!next.enabled) {
              setError("This device is disabled in the Admin platform.");
              setStatusMessage(null);
              notifyGaiaShell({ type: "DEVICE_DISABLED", deviceId: next.id });
              return;
            }
            setError(null);
            if (lastTableId && lastTableId !== next.tableId) {
              forceNewConversationRef.current = true;
              setConversationId(null);
              setConversationMessages([]);
              setConversationOrder(null);
              notifyGaiaShell({
                type: "TABLE_REASSIGNED",
                deviceId: next.id,
                tableId: next.tableId,
                tableLabel: next.tableLabel,
                configVersion: next.configVersion,
              });
            }
            lastTableId = next.tableId;
            const commandKey = `${next.lastCommand}:${next.lastCommandAt ?? ""}`;
            if (lastCommandRef.current === null) {
              lastCommandRef.current = commandKey;
            } else if (lastCommandRef.current !== commandKey) {
              lastCommandRef.current = commandKey;
              if (next.lastCommand === "RESET") {
                setStatusMessage("Device reset received from Admin.");
                forceNewConversationRef.current = true;
              } else if (next.lastCommand === "TEST") {
                setStatusMessage("Admin test command received successfully.");
                window.setTimeout(() => setStatusMessage(null), 1800);
              }
            }
          },
          (err) => setError(err.message),
        );
      })().finally(() => {
        connectInFlight = null;
      });
      return connectInFlight;
    };

    const redeemHandoffIfNeeded = async (): Promise<boolean> => {
      if (!handoffTicket) return false;
      if (handoffInFlight) {
        await handoffInFlight;
        return true;
      }
      handoffInFlight = (async () => {
        setStatusMessage("Signing in this device to the hosted Gaia UI…");
        setError(null);
        const redeemed = await redeemDeviceBrowserHandoff(getFirebaseFunctions(), handoffTicket);
        clearHandoffFromLocation();
        await signInWithCustomToken(getFirebaseAuth(), redeemed.customToken);
      })().finally(() => {
        handoffInFlight = null;
      });
      await handoffInFlight;
      return true;
    };

    let boundUid: string | null | undefined;
    const stopAuth = onAuthStateChanged(getFirebaseAuth(), async (user) => {
      const nextUid = user?.uid ?? null;
      if (!shouldRestartDeviceSession(boundUid, nextUid)) return;
      boundUid = nextUid;
      stopLiveDevice();
      stopEnrollment?.();
      stopEnrollment = null;
      if (!deviceId) {
        setReady(false);
        setError("No device was selected. Open from Admin (virtual) or the physical shell handoff URL.");
        return;
      }

      if (handoffTicket && !user) {
        try {
          await redeemHandoffIfNeeded();
        } catch (err) {
          if (cancelled) return;
          setReady(false);
          setStatusMessage(null);
          setError(err instanceof Error ? err.message : "Unable to redeem the device browser handoff.");
          notifyGaiaShell({ type: "DEVICE_REVOKED", deviceId });
        }
        return;
      }

      if (!user) {
        if (handoffTicket) return;
        setReady(false);
        setStatusMessage("Creating a secure device identity…");
        setError(null);
        try {
          await signInAnonymously(getFirebaseAuth());
        } catch (err) {
          setError(err instanceof Error ? err.message : "Unable to create a device identity. Enable Anonymous Authentication in Firebase Auth.");
          setStatusMessage(null);
        }
        return;
      }

      try {
        // Unpaired device identities are intentionally denied reads on devices/{id}.
        // A permission / rules evaluation failure here must not block enrollment create.
        let bound: ManagedDevice | null = null;
        try {
          bound = await getManagedDevice(getDb(), deviceId);
        } catch {
          bound = null;
        }
        if (bound?.authUid && bound.authUid === user.uid) {
          // Already the paired device identity (physical handoff or returning session).
          await connectApprovedDevice();
          return;
        }

        let enrollment = await getDeviceEnrollment(getDb(), deviceId, user.uid);
        if (!enrollment) {
          try {
            await requestDeviceEnrollment(getDb(), deviceId, user.uid);
          } catch (err) {
            const detail = err instanceof Error ? err.message : String(err);
            setReady(false);
            setDevice(null);
            setStatusMessage(null);
            setError(
              detail.includes("permission") || detail.includes("PERMISSION") || detail.includes("evaluation error")
                ? "This device is already paired to another simulator session. Unpair it in Admin → Devices, then open the simulator again."
                : (err instanceof Error ? err.message : tRef.current.device.connectFailed),
            );
            return;
          }
          enrollment = await getDeviceEnrollment(getDb(), deviceId, user.uid);
        }
        if (cancelled) return;

        const handleEnrollment = (next: typeof enrollment) => {
          if (!next) return;
          if (next.status === "PENDING") {
            setReady(false);
            setDevice(null);
            setError(null);
            setStatusMessage("Pairing request sent. Approve this device in Admin → Devices.");
            return;
          }
          if (next.status === "REJECTED") {
            setReady(false);
            setDevice(null);
            setStatusMessage(null);
            setError("This device pairing request was rejected. Ask an administrator to open a new device session.");
            return;
          }
          void connectApprovedDevice().catch((err) => {
            setReady(false);
            setError(err instanceof Error ? err.message : tRef.current.device.connectFailed);
          });
        };

        handleEnrollment(enrollment);
        stopEnrollment = subscribeDeviceEnrollment(
          getDb(),
          deviceId,
          user.uid,
          handleEnrollment,
          (err) => setError(err.message),
        );
      } catch (err) {
        if (cancelled) return;
        setReady(false);
        setStatusMessage(null);
        setError(err instanceof Error ? err.message : tRef.current.device.connectFailed);
      }
    });

    const onOffline = () => notifyGaiaShell({ type: "NETWORK_OFFLINE", deviceId });
    const onOnline = () => notifyGaiaShell({ type: "NETWORK_ONLINE", deviceId });
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    return () => {
      cancelled = true;
      stopAuth();
      stopEnrollment?.();
      stopLiveDevice();
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  const conversationDeviceId = device?.id;
  const conversationRestaurantId = device?.restaurantId;
  const conversationBranchId = device?.branchId;
  const conversationTableId = device?.tableId;

  useEffect(() => {
    if (
      !conversationDeviceId
      || !conversationRestaurantId
      || !conversationBranchId
      || !conversationTableId
      || !ready
    ) {
      setConversationSessions([]);
      setConversationId(null);
      setConversationSessionsReady(false);
      return undefined;
    }
    setConversationSessionsReady(false);
    return subscribeDeviceConversationSessions(
      getDb(),
      {
        id: conversationDeviceId,
        restaurantId: conversationRestaurantId,
        branchId: conversationBranchId,
        tableId: conversationTableId,
      },
      (rows) => {
        setConversationSessions(rows);
        const authUid = getFirebaseAuth().currentUser?.uid ?? null;
        setConversationId((current) => {
          if (forceNewConversationRef.current) return null;
          return selectActiveConversationId(current, rows, authUid);
        });
        setConversationSessionsReady(true);
      },
      (err) => {
        setConversationSessionsReady(false);
        setChatError(`Unable to restore conversations: ${err.message}`);
      },
    );
  }, [conversationDeviceId, conversationRestaurantId, conversationBranchId, conversationTableId, ready]);

  useEffect(() => {
    setConversationMessages([]);
    const authUid = getFirebaseAuth().currentUser?.uid;
    if (!conversationId || !authUid) return undefined;
    return subscribePublicConversationMessages(
      getDb(),
      conversationId,
      authUid,
      setConversationMessages,
      (err) => setChatError(err.message),
    );
  }, [conversationId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" });
  }, [conversationMessages.length, activeConversation?.agentStatus]);

  useEffect(() => {
    setConversationOrder(null);
    if (!activeConversation?.orderDraftId) return undefined;
    return subscribeOrderDraft(
      getDb(),
      activeConversation.orderDraftId,
      setConversationOrder,
      (err) => setChatError(err.message),
    );
  }, [activeConversation?.orderDraftId]);

  useEffect(() => () => {
    voiceGenerationRef.current += 1;
    void voiceProviderRef.current?.stop();
    voiceProviderRef.current = null;
  }, []);

  useEffect(() => {
    const provider = voiceProviderRef.current;
    if (!provider?.isConnected() || conversationMessages.length === 0) return;
    const latest = [...conversationMessages].reverse().find((row) => row.role === "ASSISTANT" || row.role === "STAFF");
    if (!latest || lastSpokenMessageRef.current === latest.id) return;
    if (latest.role === "STAFF" && latest.translationStatus === "PENDING") return;
    if (latest.role === "STAFF" && latest.translationStatus === "ERROR"
      && activeConversation?.staffLanguage !== activeConversation?.currentGuestLanguage) return;
    const text = latest.role === "STAFF" ? (latest.guestTranslation?.text || latest.content) : latest.content;
    if (!text.trim()) return;
    lastSpokenMessageRef.current = latest.id;
    stopLocalWaitFiller();
    void provider.speak(text, latest.responseLanguage || activeConversation?.currentGuestLanguage || activeConversation?.language)
      .catch((reason) => {
        setVoiceState("ERROR");
        setChatError(reason instanceof Error ? reason.message : "Unable to play voice response.");
      });
  }, [conversationMessages, activeConversation?.currentGuestLanguage, activeConversation?.staffLanguage, activeConversation?.language]);

  useEffect(() => {
    if (activeConversation?.agentStatus === "ERROR") {
      setChatError("The AI provider could not complete the latest request. Please retry or ask restaurant staff for help.");
    }
  }, [activeConversation?.agentStatus, activeConversation?.id]);

  function ensureConversation(preferredChannel: "TEXT" | "VOICE"): Promise<string> {
    if (ensureConversationRef.current) return ensureConversationRef.current;
    const pending = (async () => {
      const currentDevice = deviceRef.current;
      if (!currentDevice || !ready) throw new Error("Device is not ready.");
      if (!conversationSessionsReadyRef.current) {
        throw new Error("Restoring the active conversation. Please wait a moment.");
      }
      if (!forceNewConversationRef.current && conversationIdRef.current) {
        const authUid = getFirebaseAuth().currentUser?.uid ?? null;
        const stillValid = selectActiveConversationId(
          conversationIdRef.current,
          conversationSessionsRef.current,
          authUid,
        );
        if (stillValid) return stillValid;
        conversationIdRef.current = null;
        setConversationId(null);
      }

      if (!forceNewConversationRef.current) {
        const authUid = getFirebaseAuth().currentUser?.uid ?? null;
        const restoredId = selectActiveConversationId(null, conversationSessionsRef.current, authUid);
        if (restoredId) {
          conversationIdRef.current = restoredId;
          setConversationId(restoredId);
          return restoredId;
        }
      }

      const authUid = getFirebaseAuth().currentUser?.uid;
      if (!authUid) throw new Error("Device is not authenticated.");

      // Devices cannot read restaurants/{id}; Live start language is resolved
      // server-side from restaurant.defaultLanguage for undiverged sessions.
      const sessionId = await createConversationSession(getDb(), {
        restaurantId: currentDevice.restaurantId,
        branchId: currentDevice.branchId,
        tableId: currentDevice.tableId,
        deviceId: currentDevice.id,
        deviceAuthUid: authUid,
        channel: preferredChannel,
        language: currentDevice.language || localeRef.current,
      });
      forceNewConversationRef.current = false;
      conversationIdRef.current = sessionId;
      setConversationId(sessionId);
      return sessionId;
    })();
    ensureConversationRef.current = pending;
    void pending.finally(() => {
      if (ensureConversationRef.current === pending) ensureConversationRef.current = null;
    }).catch(() => undefined);
    return pending;
  }

  async function sendChatMessage(event: React.FormEvent) {
    event.preventDefault();
    const content = chatInput.trim();
    const voiceActive = voiceState !== "IDLE" && voiceState !== "ERROR";
    if (!canStartTextTurn({
      deviceReady: Boolean(device && ready),
      sessionsReady: conversationSessionsReady,
      busy: chatBusy || interactionLockRef.current,
      voiceActive,
      hasContent: Boolean(content),
    })) return;
    interactionLockRef.current = true;
    setChatBusy(true);
    setChatError(null);
    try {
      const sessionId = await ensureConversation("TEXT");
      const result = await sendGuestTurnAndProcess({
        sessionId,
        deviceId: deviceRef.current!.id,
        channel: "TEXT",
        content,
      });
      setChatInput("");
      if (result.gatewayWarning) setChatError(result.gatewayWarning);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Unable to send message.");
    } finally {
      interactionLockRef.current = false;
      setChatBusy(false);
    }
  }

  function voiceSessionOpen() {
    const state = voiceStateRef.current;
    return state === "CONNECTING" || state === "LISTENING" || state === "SPEAKING" || Boolean(voiceProviderRef.current?.isConnected());
  }

  async function stopVoice() {
    const generation = voiceGenerationRef.current + 1;
    voiceGenerationRef.current = generation;
    interactionLockRef.current = false;
    const provider = voiceProviderRef.current;
    voiceProviderRef.current = null;
    voiceStateRef.current = "IDLE";
    setVoiceState("IDLE");
    setDishPreview(null);
    setAssistantCaption(null);
    try {
      await provider?.stop();
    } catch (reason) {
      if (voiceGenerationRef.current !== generation) return;
      setVoiceState("ERROR");
      setChatError(reason instanceof Error ? reason.message : "Unable to stop voice.");
    }
  }

  async function toggleVoice() {
    if (!device || !ready) return;
    if (voiceSessionOpen()) {
      setChatError(null);
      await stopVoice();
      return;
    }
    if (chatBusy || interactionLockRef.current) return;
    setChatError(null);
    if (!conversationSessionsReady) {
      setChatError("Restoring the active conversation. Please wait a moment.");
      return;
    }
    interactionLockRef.current = true;
    voiceStateRef.current = "CONNECTING";
    setVoiceState("CONNECTING");
    setDishPreview(null);
    setAssistantCaption(null);
    const generation = voiceGenerationRef.current + 1;
    voiceGenerationRef.current = generation;
    try {
      const sessionId = await ensureConversation("VOICE");
      if (voiceGenerationRef.current !== generation) return;
      const provider = createDeviceVoiceProvider();
      voiceProviderRef.current = provider;
      await provider.start({
        sessionId,
        // Hint only for non-locked adapters. Native Live language is locked in the
        // server ephemeral token from restaurant.voiceStartLanguage / sticky session.
        language: activeConversationRef.current?.currentGuestLanguage
          ?? activeConversationRef.current?.language
          ?? localeRef.current
          ?? "he",
        responseLanguage: activeConversationRef.current?.currentGuestLanguage
          ?? activeConversationRef.current?.language
          ?? localeRef.current
          ?? "he",
        noiseReduction: "far_field",
      }, {
        onSessionLanguage: (language) => {
          if (voiceGenerationRef.current === generation) setVoiceUiLanguage(language);
        },
        onReady: () => {
          if (voiceGenerationRef.current === generation) setVoiceState("LISTENING");
        },
        onSpeechStarted: () => {
          if (voiceGenerationRef.current !== generation) return;
          stopLocalWaitFiller();
          provider.interrupt();
          setAssistantCaption(null);
          setVoiceState("LISTENING");
        },
        onSpeakingChanged: (speaking) => {
          if (voiceGenerationRef.current !== generation) return;
          if (!speaking) setAssistantCaption(null);
          setVoiceState(speaking ? "SPEAKING" : "LISTENING");
        },
        onAssistantTranscript: (text) => {
          if (voiceGenerationRef.current === generation) setAssistantCaption(text);
        },
        onDishPreview: (preview) => {
          if (voiceGenerationRef.current === generation) setDishPreview(preview);
        },
        onTranscript: async (transcript) => {
          if (voiceGenerationRef.current !== generation || voiceProviderRef.current !== provider) return;
          // Spoken questions use the same Agent Gateway as text. Gemini Live only
          // transcribes and speaks the approved reply; its own answer is not played.
          if (!isFinalVoiceTranscript(transcript)) {
            console.info("voiceTurnPartialIgnored", { sessionId, provider: transcript.provider });
            return;
          }
          try {
            const persisted = await appendFinalVoiceGuestMessage(getDb(), {
              sessionId,
              deviceId: deviceRef.current?.id ?? device.id,
              content: transcript.text,
              originalLanguage: transcript.language ?? null,
              voice: {
                provider: transcript.provider,
                providerItemId: transcript.providerItemId ?? null,
                voiceTurnId: transcript.voiceTurnId ?? transcript.providerItemId ?? null,
                transcriptFinal: true,
              },
            });
            if (persisted.created) {
              speakLocalWaitFiller(
                transcript.language
                || activeConversationRef.current?.currentGuestLanguage
                || localeRef.current,
              );
            }
            // The guest is done speaking. Release the mic and the text field
            // before the gateway reply, which can take several seconds.
            if (voiceGenerationRef.current === generation && voiceProviderRef.current === provider) {
              await stopVoice();
            }
            await requestGuestAgentTurn(getFirebaseFunctions(), { sessionId, messageId: persisted.messageId });
          } catch (reason) {
            stopLocalWaitFiller();
            setChatError(reason instanceof Error ? reason.message : "Unable to process the voice request.");
          }
        },
        onError: (reason) => {
          if (voiceGenerationRef.current !== generation) return;
          setVoiceState("ERROR");
          setChatError(`Voice provider error: ${reason.message}`);
        },
      });
    } catch (reason) {
      if (voiceGenerationRef.current !== generation) return;
      voiceGenerationRef.current += 1;
      await voiceProviderRef.current?.stop().catch(() => undefined);
      voiceProviderRef.current = null;
      setVoiceState("ERROR");
      setChatError(reason instanceof Error ? reason.message : "Unable to start voice.");
    } finally {
      if (voiceGenerationRef.current === generation) interactionLockRef.current = false;
    }
  }

  const tableLabel = device?.tableLabel ?? "…";
  const he = locale === "he";
  const voiceActive = voiceState !== "IDLE" && voiceState !== "ERROR";
  const voiceStopAvailable = voiceState === "CONNECTING" || voiceState === "LISTENING" || voiceState === "SPEAKING";
  const conversationInteractive = ready && conversationSessionsReady;
  const composerStatus = !ready
    ? (statusMessage ?? (he ? "מחבר את המכשיר…" : "Connecting device…"))
    : !conversationSessionsReady
      ? (he ? "משחזר שיחה פעילה…" : "Restoring active conversation…")
      : voiceActive
        ? (he ? "קלט טקסט מושבת בזמן שיחה קולית" : "Text input is disabled during voice mode")
        : null;
  const agentStatusText = activeConversation?.controlMode === "HUMAN_ACTIVE"
    ? (he ? "איש צוות מטפל בשיחה כרגע" : "A team member is handling the conversation")
    : activeConversation?.controlMode === "PAUSED"
      ? (he ? "הסוכן מושהה זמנית" : "The AI waiter is temporarily paused")
      : !activeConversation || activeConversation.agentStatus === "IDLE"
        ? (he ? "מוכן לשיחה" : "Ready to chat")
        : activeConversation.agentStatus === "WAITING"
          ? (he ? "ההודעה נשלחה לסוכן" : "Message queued for the agent")
          : activeConversation.agentStatus === "RESPONDING"
            ? (he ? "הסוכן מעבד את הבקשה" : "Agent is processing the request")
            : activeConversation.agentStatus === "NEEDS_HUMAN"
              ? (he ? "איש צוות נדרש לשיחה" : "A team member is needed")
              : (he ? "שגיאת סוכן — אפשר לקבל עזרה מהצוות" : "Agent error — staff can help");
  const liveVoice = conversationMode === "LIVE_VOICE";
  const liveVisual = voiceState === "LISTENING"
    ? "listening"
    : voiceState === "SPEAKING"
      ? "speaking"
      : voiceState === "CONNECTING"
        ? "thinking"
        : voiceState === "ERROR"
          ? "unavailable"
          : "idle";

  return (
    <div className={`shell gaia-shell ${liveVoice ? "is-live-voice" : "is-text-mode"}`}>
      {liveVoice && (
        <GaiaLiveVoice
          language={voiceUiLanguage}
          spokenCaption={assistantCaption}
          visual={liveVisual}
          dishPreview={dishPreview}
          canStart={conversationInteractive && !(chatBusy && !voiceStopAvailable)}
          onStart={() => void toggleVoice()}
          onStop={() => void toggleVoice()}
        />
      )}

      <header className="top">
        <div className="brand-row">
          <BrandMark />
          <div className="gaia-brand-copy">
            <h1 className="brand">GAIA</h1>
            <span>{he ? "חוויית אירוח חכמה" : "A new dining experience"}</span>
          </div>
        </div>
        <div className="top-actions">
          {!liveVoice && (
            <>
              <ThemeToggle />
              <LanguageSwitcher />
            </>
          )}
          <button className="gaia-order-toggle" type="button" onClick={() => setShowOrder((open) => !open)} aria-expanded={showOrder} aria-label={he ? "הצגת ההזמנה" : "Show order"}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4h2l2.2 11h10.9L21 7H6"/><circle cx="9" cy="19" r="1"/><circle cx="17" cy="19" r="1"/></svg>
            <b>{conversationOrder?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0}</b>
          </button>
          <div className="conversation-mode-switch">
            {conversationMode === "LIVE_VOICE" ? (
              <button
                type="button"
                disabled={voiceActive}
                onClick={() => setConversationMode("TEXT")}
                aria-label={he ? "מעבר לשיחה בטקסט" : "Switch to text conversation"}
              >
                <span aria-hidden="true">✎</span>
                <span>{he ? "מעבר לטקסט" : "Switch to text"}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={voiceActive}
                onClick={() => {
                  setConversationMode("LIVE_VOICE");
                  // Entering voice mode should open the Live session so GAIA
                  // greets first instead of waiting for a second tap.
                  void toggleVoice();
                }}
                aria-label={he ? "מעבר לשיחה קולית" : "Switch to voice conversation"}
              >
                <MicIcon />
                <span>{he ? "מעבר לשיחה קולית" : "Switch to voice"}</span>
              </button>
            )}
          </div>
          <div className="table-badge" data-testid="dev-identity">
            {t.common.tableWithLabel(tableLabel)}
          </div>
        </div>
      </header>

      {(error || statusMessage) && (
        <div className={`device-status-banner ${error ? "is-error" : ""}`} role={error ? "alert" : "status"} data-testid={error ? "device-error" : "device-status"}>
          {error ?? statusMessage}
        </div>
      )}

      <main className="waiter-stage">
        <section className="waiter-chat-card">
          <div className="waiter-chat-heading">
            <div className="waiter-avatar"><BrandMark /></div>
            <div>
              <h2>{he ? "המלצר החכם שלך" : "Your AI waiter"}</h2>
              <p>
                <span className={`agent-live-dot ${activeConversation?.agentStatus === "ERROR" ? "error" : ""}`} />
                {agentStatusText}
              </p>
            </div>
          </div>

          {conversationMode === "TEXT" && <div className="waiter-messages" aria-live="polite">
            {conversationMessages.length === 0 && (
              <article className="waiter-message assistant greeting">
                <div className="message-avatar"><BrandMark /></div>
                <div>
                  <span className="message-author">AI Waiter · {he ? "ברכת פתיחה" : "welcome preview"}</span>
                  <p>{he ? "היי 👋 אני כאן כדי לעזור עם התפריט, ההזמנה ובקשות שירות. מה תרצו היום?" : "Hi 👋 I’m here to help with the menu, your order, and service requests. What would you like today?"}</p>
                </div>
              </article>
            )}
            {conversationMessages.map((chatMessage) => {
              const guest = chatMessage.role === "GUEST";
              const assistant = chatMessage.role === "ASSISTANT";
              return (
                <article key={chatMessage.id} className={`waiter-message ${guest ? "guest" : "assistant"}`}>
                  {!guest && <div className="message-avatar"><BrandMark /></div>}
                  <div>
                    <span className="message-author">
                      {guest ? (he ? "אתם" : "You") : assistant ? "AI Waiter" : (he ? "צוות המסעדה" : "Restaurant staff")}
                    </span>
                    <p>{isVoiceTranscriptScrubbed(chatMessage)
                      ? (he ? "הבקשה הקולית טופלה. התמליל לא נשמר." : "Voice request processed. The transcript was not kept.")
                      : (chatMessage.role === "STAFF" && chatMessage.guestTranslation?.text ? chatMessage.guestTranslation.text : chatMessage.originalText || chatMessage.content)}</p>
                    <small className="message-language">{chatMessage.channel === "VOICE" ? "🎤 · " : ""}{(chatMessage.detectedLanguage || chatMessage.originalLanguage || chatMessage.responseLanguage || activeConversation?.currentGuestLanguage || "").toUpperCase()}</small>
                    {chatMessage.role === "STAFF" && chatMessage.translationStatus === "PENDING" ? <small className="message-language">{he ? "מתרגם תשובת צוות…" : "Translating staff reply…"}</small> : null}
                  </div>
                </article>
              );
            })}
            {activeConversation?.controlMode === "AI_ACTIVE" && (activeConversation?.agentStatus === "WAITING" || activeConversation?.agentStatus === "RESPONDING") && (
              <div className="agent-waiting-row">
                <span /><span /><span />
                <small>{activeConversation.agentStatus === "RESPONDING"
                  ? (he ? "Agent Gateway מעבד את ההודעה…" : "Agent Gateway is processing the message…")
                  : (he ? "ממתין ל־AI או לתשובת צוות…" : "Waiting for AI or staff fallback…")}</small>
              </div>
            )}
            <div ref={chatEndRef} aria-hidden />
          </div>}

          {chatError && <div className="chat-error" role="alert">{chatError}</div>}
          {conversationMode === "TEXT" && composerStatus && <div className="composer-status" role="status">{composerStatus}</div>}

          {conversationMode === "TEXT" && <form className="waiter-composer" onSubmit={sendChatMessage}>
            <input
              value={chatInput}
              onChange={(event) => setChatInput(event.target.value)}
              disabled={!conversationInteractive || chatBusy || voiceActive}
              maxLength={4000}
              placeholder={composerStatus ?? (he ? "כתבו לי מה תרצו להזמין או לבקש…" : "Tell me what you’d like to order or request…")}
              aria-label={he ? "הודעה למלצר" : "Message to waiter"}
            />
            <button className="send-chat-button" type="submit" disabled={!conversationInteractive || chatBusy || voiceActive || !chatInput.trim()} aria-label={he ? "שליחה" : "Send"}>
              <span>➜</span>
            </button>
          </form>}
        </section>

        {showOrder && <aside className="guest-order-panel gaia-order-panel">
          <div className="guest-order-heading">
            <div>
              <span className="order-eyebrow">{he ? "ההזמנה שלך" : "YOUR ORDER"}</span>
              <h3>{he ? `שולחן ${tableLabel}` : `Table ${tableLabel}`}</h3>
            </div>
            <button className="gaia-order-close" type="button" onClick={() => setShowOrder(false)} aria-label={he ? "סגירת ההזמנה" : "Close order"}>×</button>
            <span className="order-count">{conversationOrder?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0}</span>
          </div>
          {conversationOrder ? (
            <>
              <div className="guest-order-lines">
                {conversationOrder.items.map((line) => (
                  <div className="guest-order-line" key={line.lineId}>
                    <div>
                      <strong>{line.quantity}× {line.name}</strong>
                      {line.modifiers.length ? <span>{line.modifiers.map((modifier) => modifier.optionName).join(" · ")}</span> : null}
                      {line.specialInstructions && <span>{line.specialInstructions}</span>}
                    </div>
                    <span>{line.lineTotal} {conversationOrder.currency}</span>
                  </div>
                ))}
              </div>
              <div className="guest-order-total"><span>{he ? "סה״כ" : "Subtotal"}</span><strong>{conversationOrder.subtotal} {conversationOrder.currency}</strong></div>
            </>
          ) : (
            <div className="empty-order-state">
              <div className="empty-order-icon">⌁</div>
              <strong>{he ? "ההזמנה עדיין ריקה" : "Your order is empty"}</strong>
              <p>{he ? "מנות ובקשות שירות מהתפריט יופיעו כאן בזמן אמת." : "Menu dishes and service requests will appear here in real time."}</p>
            </div>
          )}
          <div className="guest-order-footer">
            <span>{he ? "Session" : "Session"}</span>
            <code>{conversationId ? conversationId.slice(0, 10) : (he ? "טרם התחילה" : "not started")}</code>
          </div>
        </aside>}
      </main>
    </div>
  );
}
