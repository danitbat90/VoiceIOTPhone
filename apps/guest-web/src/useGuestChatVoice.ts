import { useEffect, useRef, useState } from "react";
import { useI18n } from "@voice-iot-waiter/i18n";
import { isPrivateLanHostname } from "@voice-iot-waiter/firebase-data/emulatorHost";
import type { GuestChatMessage, GuestJoinResult, GuestServices, GuestVoiceHandlers, GuestVoiceVisual } from "./entryFlow";

export function useGuestChatVoice({ services, setOrderError, setChatOpen, rememberLiveLine, refreshVisit, reviewSubmission }: {
  services: GuestServices;
  setOrderError: (error: string | null) => void;
  setChatOpen: (open: boolean) => void;
  rememberLiveLine: (role: GuestChatMessage["role"], text: string, turn: number, final?: boolean, turnId?: string | null) => void;
  refreshVisit: (sessionId: string) => Promise<unknown>;
  reviewSubmission: NonNullable<GuestVoiceHandlers["reviewSubmission"]>;
}) {
  const { t, locale } = useI18n();
  const [voiceVisual, setVoiceVisual] = useState<GuestVoiceVisual>("idle");
  const [voiceCaption, setVoiceCaption] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [held, setHeld] = useState(false);
  const holding = useRef(false);
  const starting = useRef(false);
  const mutedRef = useRef(false);
  const voiceTurnRef = useRef(0);
  /** Bumps when text (or an explicit stop) should abandon an in-flight live session. */
  const voiceEpoch = useRef(0);
  /** One hold is one exchange. Echo during the reply must not open a second turn. */
  const utteranceOpenRef = useRef(false);
  const latest = useRef({ rememberLiveLine, reviewSubmission });
  useEffect(() => { latest.current = { rememberLiveLine, reviewSubmission }; });

  function speakAssistant(sessionId: string) {
    if (mutedRef.current) return;
    void services.speakReply?.(sessionId).catch(() => setOrderError(t.guest.voiceFailed));
  }

  function voiceError(error: unknown) {
    if (error instanceof Error && ["NotAllowedError", "PermissionDeniedError"].includes(error.name)) return t.guest.voiceFailed;
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("AI_DISABLED")) return t.guest.assistantUnavailable;
    return message || t.guest.voiceFailed;
  }

  async function stopVoice() {
    voiceEpoch.current += 1;
    holding.current = false;
    utteranceOpenRef.current = false;
    setHeld(false);
    services.stopSpeech?.();
    setVoiceVisual("idle");
    setVoiceCaption(null);
    try {
      await services.stopVoice?.();
    } catch (error) {
      setOrderError(error instanceof Error ? error.message : t.guest.voiceFailed);
    }
  }

  async function startVoice(visit: GuestJoinResult, holdToTalk = false) {
    if (starting.current) return;
    if (!services.startVoice) {
      setVoiceVisual("unavailable");
      setVoiceCaption(t.guest.voiceFailed);
      setOrderError(t.guest.voiceFailed);
      return;
    }
    if (typeof window !== "undefined" && window.isSecureContext === false) {
      const phoneUrl = isPrivateLanHostname(window.location.hostname)
        ? `https://${window.location.hostname}:8443${window.location.pathname}${window.location.search}`
        : "";
      const message = phoneUrl ? t.guest.voicePhone(phoneUrl) : t.guest.voiceInsecure;
      setVoiceVisual("unavailable");
      setVoiceCaption(message);
      setOrderError(message);
      return;
    }
    services.stopSpeech?.();
    starting.current = true;
    const epoch = voiceEpoch.current;
    setOrderError(null);
    setVoiceCaption(null);
    setVoiceVisual("thinking");
    setChatOpen(true);
    try {
      await services.startVoice(visit.session.id, locale, {
        maySendMicrophone: holdToTalk ? () => holding.current : undefined,
        initiallyMuted: mutedRef.current,
        onReady: () => setVoiceVisual("listening"),
        onSpeechStarted: () => {
          if (!utteranceOpenRef.current) {
            voiceTurnRef.current += 1;
            utteranceOpenRef.current = true;
          }
          setVoiceCaption(null);
          setVoiceVisual("listening");
        },
        onSpeakingChanged: (speaking) => {
          if (!speaking) utteranceOpenRef.current = false;
          setVoiceVisual(speaking ? "speaking" : "listening");
        },
        onAssistantTranscript: (text) => {
          setVoiceCaption(text);
          if (text && epoch === voiceEpoch.current) latest.current.rememberLiveLine("ASSISTANT", text, voiceTurnRef.current);
        },
        onGuestTranscript: (text, final, turnId) => {
          if (epoch === voiceEpoch.current) latest.current.rememberLiveLine("GUEST", text, voiceTurnRef.current, final, turnId);
        },
        reviewSubmission: () => epoch === voiceEpoch.current ? latest.current.reviewSubmission() : { blocked: true },
        onOrderChanged: () => { void refreshVisit(visit.session.id); },
        onError: (error) => {
          if (epoch !== voiceEpoch.current) return;
          setVoiceVisual("unavailable");
          setOrderError(voiceError(error));
        },
      });
      if (voiceEpoch.current !== epoch) {
        await services.stopVoice?.();
        return;
      }
    } catch (error) {
      holding.current = false;
      setHeld(false);
      setVoiceVisual("unavailable");
      const message = voiceError(error);
      setVoiceCaption(message === t.guest.assistantUnavailable ? message : t.guest.voiceFailed);
      setOrderError(message);
    } finally {
      starting.current = false;
    }
  }


  function setHolding(value: boolean) {
    holding.current = value;
    setHeld(value);
  }

  function toggleMute() {
    const value = !mutedRef.current;
    mutedRef.current = value;
    setMuted(value);
    services.setVoiceMuted?.(value);
    if (value) services.stopSpeech?.();
    else services.preparePlayback?.();
  }

  return { voiceVisual, voiceCaption, muted, held, setHolding, toggleMute, speakAssistant, startVoice, stopVoice };
}
