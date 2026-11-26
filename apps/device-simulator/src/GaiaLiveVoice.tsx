import type { VoiceDishPreview } from "@voice-iot-waiter/ai-providers";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { attachGaiaWater, type GaiaWaterHandle } from "./gaiaWater.js";
import {
  arcDisplayText,
  karaokeCaptionLines,
  shortestAngleDelta,
  voiceArcPath,
  voiceCaptionGeometry,
  wrapCaptionLines,
} from "./gaiaVoiceLayout";
import "./gaiaLiveVoice.css";

export type GaiaLiveVisual = "idle" | "listening" | "thinking" | "speaking" | "unavailable";

interface GaiaLiveVoiceProps {
  /** Spoken/UI language for Live Voice chrome (he/en/fr/ru/…). Not the staff console locale. */
  language: string;
  /** Live transcript of what GAIA is currently saying (spoken language). */
  spokenCaption?: string | null;
  visual: GaiaLiveVisual;
  dishPreview: VoiceDishPreview | null;
  canStart: boolean;
  onStart: () => void;
  onStop: () => void;
}

type CaptionLocale = "he" | "en" | "fr" | "ru";

const COPY: Record<CaptionLocale, Record<GaiaLiveVisual, readonly [string, string]>> = {
  en: {
    idle: ["How may I help you?", "Touch to begin"],
    listening: ["I'm listening.", "Go ahead"],
    thinking: ["One moment.", "Thinking"],
    speaking: ["GAIA is speaking", ""],
    unavailable: ["A moment, please.", "Touch to try again"],
  },
  he: {
    idle: ["איך אפשר לעזור?", "געו כדי להתחיל"],
    listening: ["אני מקשיב.", "אפשר לדבר"],
    thinking: ["רגע אחד.", "חושב"],
    speaking: ["GAIA מדברת", ""],
    unavailable: ["רגע, בבקשה.", "געו כדי לנסות שוב"],
  },
  fr: {
    idle: ["Comment puis-je vous aider ?", "Touchez pour commencer"],
    listening: ["Je vous écoute.", "Allez-y"],
    thinking: ["Un instant.", "Je réfléchis"],
    speaking: ["GAIA parle", ""],
    unavailable: ["Un instant, s'il vous plaît.", "Touchez pour réessayer"],
  },
  ru: {
    idle: ["Чем могу помочь?", "Коснитесь, чтобы начать"],
    listening: ["Я слушаю.", "Говорите"],
    thinking: ["Минутку.", "Думаю"],
    speaking: ["GAIA говорит", ""],
    unavailable: ["Минутку, пожалуйста.", "Коснитесь, чтобы повторить"],
  },
};

const BRAND_TAGLINE: Record<CaptionLocale, string> = {
  en: "A new dining experience",
  he: "חוויית אירוח חכמה",
  fr: "Une nouvelle expérience de table",
  ru: "Новый опыт за столом",
};

function normalizeCaptionLocale(language: string | null | undefined): CaptionLocale {
  const code = String(language ?? "he").trim().toLowerCase().split(/[-_]/)[0];
  if (code === "he" || code === "en" || code === "fr" || code === "ru") return code;
  // Prefer Hebrew product default over English when the code is unknown/empty.
  return "he";
}

/** Infer chrome locale from live assistant text so captions follow speech. */
export function inferCaptionLocaleFromText(
  text: string | null | undefined,
  fallback: CaptionLocale,
): CaptionLocale {
  const value = String(text ?? "");
  if (/[\u0590-\u05FF]/.test(value)) return "he";
  if (/[\u0400-\u04FF]/.test(value)) return "ru";
  if (/[A-Za-zÀ-ÿ]/.test(value)) {
    // Latin script: keep configured Live language when it is already Latin (en/fr).
    if (fallback === "fr" || fallback === "en") return fallback;
    return "en";
  }
  return fallback;
}

function isRtlLocale(locale: CaptionLocale): boolean {
  return locale === "he";
}

function measureCaption(value: string): number {
  try {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return value.length * 18;
    // Match the smaller curved subtitle font so more words fit before paging.
    context.font = "38px Georgia, 'Times New Roman', serif";
    return context.measureText(value).width;
  } catch {
    return value.length * 18;
  }
}

function ArcLine({
  id,
  text,
  radius,
  centerY,
  className,
  rtl = false,
}: {
  id: string;
  text: string;
  radius: number;
  centerY: number;
  className: string;
  rtl?: boolean;
}) {
  return (
    <svg viewBox="0 0 1000 1000" className={className} aria-hidden="true">
      <defs>
        <path id={id} d={voiceArcPath(radius, centerY)} />
      </defs>
      <text>
        <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">{arcDisplayText(text, rtl)}</textPath>
      </text>
    </svg>
  );
}

export function GaiaLiveVoice({
  language,
  spokenCaption = null,
  visual,
  dishPreview,
  canStart,
  onStart,
  onStop,
}: GaiaLiveVoiceProps) {
  const captionId = useId().replace(/:/g, "");
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rippleRef = useRef<HTMLDivElement>(null);
  const waterRef = useRef<GaiaWaterHandle | null>(null);
  const angleRef = useRef(0);
  const pressRef = useRef<{ id: number; x: number; y: number; onHalo: boolean } | null>(null);
  const [angle, setAngle] = useState(0);
  const [liquid, setLiquid] = useState(true);
  const [imageReady, setImageReady] = useState(false);
  const configuredLocale = normalizeCaptionLocale(language);
  const captionLocale = inferCaptionLocaleFromText(spokenCaption, configuredLocale);
  const rtl = isRtlLocale(captionLocale) || /[\u0590-\u05FF]/.test(String(spokenCaption ?? ""));
  const active = visual === "listening" || visual === "thinking" || visual === "speaking";
  const showDish = Boolean(dishPreview && active && imageReady);
  const liveSpeech = String(spokenCaption ?? "").trim();
  const [chromeCaption, status] = COPY[captionLocale][visual];
  const showingSpeech = liveSpeech.length > 0;
  // Curved subtitles: smaller type + 3 lines so paging happens less often.
  const speechLines = useMemo(
    () => (showingSpeech ? karaokeCaptionLines(liveSpeech, measureCaption, 440, 3) : []),
    [showingSpeech, liveSpeech],
  );
  const chromeLines = useMemo(
    () => (showingSpeech ? [] : wrapCaptionLines(chromeCaption, measureCaption, 420)),
    [showingSpeech, chromeCaption],
  );
  const lines = showingSpeech ? speechLines : chromeLines;
  const geometry = voiceCaptionGeometry(Math.max(1, lines.length));

  useEffect(() => {
    setImageReady(false);
  }, [dishPreview?.imageUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const surface = surfaceRef.current;
    if (!canvas || !surface) return undefined;
    const water = attachGaiaWater(canvas, surface, rippleRef.current);
    waterRef.current = water;
    return () => {
      water.destroy();
      if (waterRef.current === water) waterRef.current = null;
    };
  }, []);

  useEffect(() => {
    waterRef.current?.setEnabled(liquid);
  }, [liquid]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "d") {
        event.preventDefault();
        setLiquid((on) => !on);
        return;
      }
      if (key === "escape") {
        if (active) onStop();
        return;
      }
      if (key !== " " && key !== "enter") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "SELECT") return;
      event.preventDefault();
      if (!active && canStart) onStart();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [active, canStart, onStart, onStop]);

  function face(target: number) {
    const delta = shortestAngleDelta(angleRef.current, target);
    angleRef.current += delta;
    setAngle(angleRef.current);
    if (Math.abs(delta) > 1) waterRef.current?.turn(delta);
  }

  function beginFromTouch() {
    if (!active && canStart) onStart();
  }

  const ariaIdle = captionLocale === "he"
    ? "GAIA. געו כדי להתחיל שיחה קולית."
    : captionLocale === "fr"
      ? "GAIA. Touchez pour commencer une conversation vocale."
      : captionLocale === "ru"
        ? "GAIA. Коснитесь, чтобы начать голосовой разговор."
        : "GAIA. Touch to begin a voice conversation.";
  const ariaStop = captionLocale === "he"
    ? "עצירת השיחה הקולית"
    : captionLocale === "fr"
      ? "Arrêter la conversation vocale"
      : captionLocale === "ru"
        ? "Остановить голосовой разговор"
        : "Stop voice conversation";
  const ariaStart = captionLocale === "he"
    ? "התחלת שיחה קולית"
    : captionLocale === "fr"
      ? "Démarrer la conversation vocale"
      : captionLocale === "ru"
        ? "Начать голосовой разговор"
        : "Start voice conversation";

  return (
    <div
      className="gaia-live-screen"
      data-state={visual}
      data-language={captionLocale}
      data-liquid={liquid ? "on" : "off"}
      data-item-ready={showDish ? "true" : "false"}
      tabIndex={0}
      role="group"
      aria-label={ariaIdle}
      onPointerDown={(event) => {
        if (event.button !== 0 || !event.isPrimary) return;
        const box = event.currentTarget.getBoundingClientRect();
        const dx = event.clientX - box.left - box.width / 2;
        const dy = event.clientY - box.top - box.height / 2;
        if (Math.hypot(dx, dy) > box.width / 2) return;
        if (dx !== 0 || dy !== 0) face((Math.atan2(-dx, dy) * 180) / Math.PI);
        waterRef.current?.tap((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
        pressRef.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          onHalo: Boolean((event.target as HTMLElement).closest(".gaia-live-halo")),
        };
      }}
      onPointerUp={(event) => {
        const press = pressRef.current;
        if (!press || press.id !== event.pointerId) return;
        pressRef.current = null;
        if (Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 30) return;
        if (press.onHalo) return;
        if (visual === "idle" || visual === "unavailable") beginFromTouch();
      }}
      onPointerCancel={() => { pressRef.current = null; }}
    >
      <div className="gaia-liquid" ref={surfaceRef} aria-hidden="true">
        <canvas ref={canvasRef} />
        <div className="gaia-ripple" ref={rippleRef} />
      </div>
      <div className="gaia-orientation" style={{ transform: `rotate(${angle}deg)` }}>
        <div className="gaia-live-brand">
          <strong>GAIA</strong>
          <span>{BRAND_TAGLINE[captionLocale]}</span>
        </div>
        <button
          className="gaia-live-halo"
          type="button"
          disabled={!canStart && !active}
          aria-label={active ? ariaStop : ariaStart}
          onClick={() => { if (active) onStop(); else beginFromTouch(); }}
        >
          <span className="gaia-live-ring" />
          <span className="gaia-live-orbit" />
          {dishPreview ? (
            <div className="gaia-menu-preview" aria-hidden={!showDish}>
              <img
                src={dishPreview.imageUrl}
                alt={dishPreview.name}
                decoding="async"
                onLoad={() => setImageReady(true)}
                onError={() => setImageReady(false)}
              />
            </div>
          ) : null}
          <span className={`gaia-live-icon${visual === "idle" ? " active" : ""}`} data-icon="idle">
            <svg viewBox="0 0 100 100"><path fill="currentColor" d="M48 62C25 62 13 45 12 24c21 2 38 13 36 38Z"/><path fill="currentColor" d="M52 55C51 31 69 17 90 14c-2 22-15 40-38 41Z"/><path d="M49 82c1-20 5-35 22-49M49 69C43 55 34 43 24 35" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round"/></svg>
          </span>
          <span className={`gaia-live-icon${visual === "listening" ? " active" : ""}`} data-icon="listening">
            <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><rect x="38" y="15" width="24" height="46" rx="12"/><path d="M25 48v6a25 25 0 0 0 50 0v-6M50 79v12M38 91h24"/></svg>
          </span>
          <span className={`gaia-live-icon gaia-live-dots${visual === "thinking" ? " active" : ""}`} data-icon="thinking"><i /><i /><i /></span>
          <span className={`gaia-live-icon gaia-live-wave${visual === "speaking" ? " active" : ""}`} data-icon="speaking"><i /><i /><i /><i /><i /><i /><i /></span>
          <span className={`gaia-live-icon${visual === "unavailable" ? " active" : ""}`} data-icon="unavailable">
            <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M35 34v32M65 34v32"/></svg>
          </span>
        </button>
        <section className="gaia-live-copy" aria-live="polite" aria-atomic="true" lang={captionLocale}>
          <span className="sr-only">{[showingSpeech ? speechLines.join(" ") : chromeCaption, showingSpeech ? "" : status].filter(Boolean).join(". ")}</span>
          {lines.map((line, index) => (
            <ArcLine
              key={`${showingSpeech ? "speech" : "chrome"}-${index}-${line}`}
              id={`${captionId}-caption-${index}`}
              className="gaia-caption-arc"
              text={line}
              radius={geometry.firstRadius + index * geometry.lineSpacing}
              centerY={geometry.centerY}
              rtl={rtl}
            />
          ))}
          {!showingSpeech && status ? (
            <ArcLine
              id={`${captionId}-status`}
              className="gaia-status-arc"
              text={status}
              radius={geometry.statusRadius}
              centerY={geometry.centerY}
              rtl={rtl}
            />
          ) : null}
        </section>
        <div className="gaia-touch-cue" aria-hidden="true" />
      </div>
    </div>
  );
}
