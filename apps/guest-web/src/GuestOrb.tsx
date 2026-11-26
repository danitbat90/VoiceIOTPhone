import type { GuestVoiceVisual } from "./entryFlow";

const COPY: Record<string, Record<GuestVoiceVisual, string>> = {
  en: {
    idle: "How may I help you?",
    listening: "Live voice is connected. You can speak.",
    thinking: "Connecting the live voice…",
    speaking: "The waiter is speaking",
    unavailable: "Live voice did not connect.",
  },
  he: {
    idle: "איך אפשר לעזור?",
    listening: "השיחה הקולית מחוברת. אפשר לדבר.",
    thinking: "מתחברים לשיחה הקולית…",
    speaking: "המלצר מדבר",
    unavailable: "השיחה הקולית לא התחברה.",
  },
  ru: {
    idle: "Чем могу помочь?",
    listening: "Я слушаю.",
    thinking: "Подключаем живой голос…",
    speaking: "Официант говорит",
    unavailable: "Живой голос не подключился.",
  },
};

export function GuestOrb({
  visual,
  language,
  caption,
  canStart,
  onStart,
  onStop,
}: {
  visual: GuestVoiceVisual;
  language: string;
  caption?: string | null;
  canStart: boolean;
  onStart: () => void;
  onStop: () => void;
}) {
  const code = language.toLowerCase().startsWith("he") ? "he" : language.toLowerCase().startsWith("ru") ? "ru" : "en";
  const label = String(caption ?? "").trim() || COPY[code][visual];
  const active = visual === "listening" || visual === "thinking" || visual === "speaking";
  return (
    <div className="guest-orb" data-state={visual}>
      <button
        type="button"
        className="guest-orb-halo"
        aria-pressed={active}
        disabled={!canStart && !active}
        onClick={() => { if (active) onStop(); else if (canStart) onStart(); }}
      >
        {visual === "thinking" ? (
          <span className="guest-orb-dots" aria-hidden="true"><i /><i /><i /></span>
        ) : visual === "speaking" ? (
          <span className="guest-orb-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
        ) : (
          <span className="guest-orb-icon" aria-hidden="true">
            {visual === "listening" ? (
              <svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><rect x="38" y="15" width="24" height="46" rx="12"/><path d="M25 48v6a25 25 0 0 0 50 0v-6M50 79v12M38 91h24"/></svg>
            ) : (
              <svg viewBox="0 0 100 100"><path fill="currentColor" d="M48 62C25 62 13 45 12 24c21 2 38 13 36 38Z"/><path fill="currentColor" d="M52 55C51 31 69 17 90 14c-2 22-15 40-38 41Z"/><path d="M49 82c1-20 5-35 22-49M49 69C43 55 34 43 24 35" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round"/></svg>
            )}
          </span>
        )}
      </button>
      <p className="guest-orb-caption" role="status">{label}</p>
    </div>
  );
}
