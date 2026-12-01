import { useRef, useState } from "react";
import { useI18n } from "@voice-iot-waiter/i18n";
import { isPrivateLanHostname } from "@voice-iot-waiter/firebase-data/emulatorHost";
import type { GuestChatMessage, GuestJoinResult, GuestServices, GuestVoiceVisual } from "./entryFlow";

export function useGuestChatVoice({ services, setOrderError, setChatOpen, rememberLiveLine, refreshVisit }: {
  services: GuestServices;
  setOrderError: (error: string | null) => void;
  setChatOpen: (open: boolean) => void;
  rememberLiveLine: (role: GuestChatMessage["role"], text: string, turn: number) => void;
  refreshVisit: (sessionId: string) => Promise<unknown>;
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

  async function stopVoice() {
    holding.current = false;
    setHeld(false);
    window.speechSynthesis?.cancel();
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
    starting.current = true;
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
          voiceTurnRef.current += 1;
          setVoiceCaption(null);
          setVoiceVisual("listening");
        },
        onSpeakingChanged: (speaking) => setVoiceVisual(speaking ? "speaking" : "listening"),
        onAssistantTranscript: (text) => {
          setVoiceCaption(text);
          if (text) rememberLiveLine("ASSISTANT", text, voiceTurnRef.current);
        },
        onGuestTranscript: (text) => rememberLiveLine("GUEST", text, voiceTurnRef.current),
        onOrderChanged: () => { void refreshVisit(visit.session.id); },
        onError: (error) => {
          setVoiceVisual("unavailable");
          setOrderError(error.message || t.guest.voiceFailed);
        },
      });
    } catch (error) {
      setVoiceVisual("unavailable");
      const message = error instanceof Error && error.message ? error.message : t.guest.voiceFailed;
      setVoiceCaption(t.guest.voiceFailed);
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
    if (value) window.speechSynthesis?.cancel();
  }

  function speakText(text: string) {
    if (mutedRef.current || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== "function" || !text.trim()) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = locale;
      window.speechSynthesis.speak(utterance);
    } catch {
      // The chat reply remains available when the device cannot speak it.
    }
  }

  return { voiceVisual, voiceCaption, muted, held, setHolding, toggleMute, speakText, startVoice, stopVoice };
}
