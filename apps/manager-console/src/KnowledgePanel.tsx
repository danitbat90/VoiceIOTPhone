import {
  createRestaurantKnowledgeEntry,
  deleteRestaurantKnowledgeEntry,
  saveRestaurantAiConfig,
  requestKnowledgeVectorSync,
  subscribeRestaurantAiConfig,
  subscribeRestaurantKnowledge,
  updateRestaurantKnowledgeEntry,
  type BranchProfile,
  type KnowledgeKind,
  type KnowledgeMode,
  type RestaurantAiConfig,
  type RestaurantKnowledgeEntry,
  type RestaurantProfile,
} from "@voice-iot-waiter/firebase-data";
import type { Locale } from "@voice-iot-waiter/i18n";
import { useEffect, useRef, useState } from "react";
import { getDb } from "./firebase";

interface Props {
  restaurant: RestaurantProfile;
  branches: BranchProfile[];
  locale: Locale;
  actorId?: string;
}

type KnowledgeTab = "ai" | "entries" | "import";

const OPENAI_REALTIME_VOICES = [
  "alloy", "ash", "ballad", "coral", "echo", "marin", "sage", "shimmer", "verse", "cedar",
] as const;

const GEMINI_LIVE_VOICES = [
  { id: "Aoede", hint: "Breezy" },
  { id: "Puck", hint: "Upbeat" },
  { id: "Charon", hint: "Informative" },
  { id: "Kore", hint: "Firm" },
  { id: "Fenrir", hint: "Excitable" },
  { id: "Leda", hint: "Youthful" },
  { id: "Orus", hint: "Firm" },
  { id: "Zephyr", hint: "Bright" },
  { id: "Callirrhoe", hint: "Easy-going" },
  { id: "Autonoe", hint: "Bright" },
  { id: "Enceladus", hint: "Breathy" },
  { id: "Iapetus", hint: "Clear" },
  { id: "Umbriel", hint: "Easy-going" },
  { id: "Algieba", hint: "Smooth" },
  { id: "Despina", hint: "Smooth" },
  { id: "Erinome", hint: "Clear" },
  { id: "Algenib", hint: "Gravelly" },
  { id: "Rasalgethi", hint: "Informative" },
  { id: "Laomedeia", hint: "Upbeat" },
  { id: "Achernar", hint: "Soft" },
  { id: "Alnilam", hint: "Firm" },
  { id: "Schedar", hint: "Even" },
  { id: "Gacrux", hint: "Mature" },
  { id: "Pulcherrima", hint: "Forward" },
  { id: "Achird", hint: "Friendly" },
  { id: "Zubenelgenubi", hint: "Casual" },
  { id: "Vindemiatrix", hint: "Gentle" },
  { id: "Sadachbia", hint: "Lively" },
  { id: "Sadaltager", hint: "Knowledgeable" },
  { id: "Sulafat", hint: "Warm" },
] as const;

const OPENAI_VOICE_SAMPLES: Record<string, string> = {
  alloy: "https://cdn.openai.com/API/docs/audio/alloy.wav",
  ash: "https://cdn.openai.com/API/docs/audio/ash.wav",
  coral: "https://cdn.openai.com/API/docs/audio/coral.wav",
  echo: "https://cdn.openai.com/API/docs/audio/echo.wav",
  sage: "https://cdn.openai.com/API/docs/audio/sage.wav",
  shimmer: "https://cdn.openai.com/API/docs/audio/shimmer.wav",
};

const GEMINI_VOICE_SAMPLE_IDS = [
  "Aoede", "Puck", "Charon", "Kore", "Fenrir", "Leda", "Orus", "Zephyr",
  "Callirrhoe", "Autonoe", "Enceladus", "Iapetus", "Umbriel", "Algieba",
  "Despina", "Erinome", "Algenib",
] as const;

const GEMINI_VOICE_SAMPLES: Record<string, string> = Object.fromEntries(
  GEMINI_VOICE_SAMPLE_IDS.map((id) => [
    id,
    `https://cdn.jsdelivr.net/gh/idvorkin-ai-tools/larry-voice-samples@main/${id}.wav`,
  ]),
);

function kb(locale: Locale, he: string, en: string, ru: string, ar: string): string {
  if (locale === "he") return he;
  if (locale === "ru") return ru;
  if (locale === "ar") return ar;
  return en;
}

function defaultRealtimeVoice(provider: string): string {
  return provider === "GEMINI" ? "Aoede" : "marin";
}

function realtimeVoiceSampleUrl(provider: string, voice: string): string | null {
  if (provider === "OPENAI") return OPENAI_VOICE_SAMPLES[voice] ?? null;
  if (provider === "GEMINI") return GEMINI_VOICE_SAMPLES[voice] ?? null;
  return null;
}

function realtimeVoiceOptions(provider: string, currentVoice: string, locale: Locale): Array<{ id: string; label: string }> {
  const saved = kb(locale, "שמור", "saved", "сохранено", "محفوظ");
  if (provider === "GEMINI") {
    const options: Array<{ id: string; label: string }> = GEMINI_LIVE_VOICES.map((voice) => ({
      id: voice.id,
      label: `${voice.id} · ${voice.hint}`,
    }));
    if (currentVoice && !options.some((option) => option.id === currentVoice)) {
      options.unshift({ id: currentVoice, label: `${currentVoice} · ${saved}` });
    }
    return options;
  }
  if (provider === "OPENAI") {
    const options: Array<{ id: string; label: string }> = OPENAI_REALTIME_VOICES.map((voice) => ({
      id: voice,
      label: voice,
    }));
    if (currentVoice && !options.some((option) => option.id === currentVoice)) {
      options.unshift({ id: currentVoice, label: `${currentVoice} · ${saved}` });
    }
    return options;
  }
  return currentVoice ? [{ id: currentVoice, label: `${currentVoice} · ${saved}` }] : [];
}

const csv = (value: FormDataEntryValue | null) => String(value ?? "")
  .split(",")
  .map((part) => part.trim())
  .filter(Boolean);

type ParsedKnowledgeEntry = {
  title: string;
  content: string;
};

function parseMarkdownKnowledge(markdown: string, untitled: string, untitledSection: string): ParsedKnowledgeEntry[] {
  const text = markdown.replace(/\r\n/g, "\n").trim();
  if (!text) return [];
  const sections = text.split(/^##\s+/m);
  if (sections.length <= 1) {
    return [{
      title: untitled,
      content: text.slice(0, 12000),
    }];
  }
  return sections
    .slice(1)
    .map((section) => {
      const trimmed = section.trim();
      if (!trimmed) return null;
      const newlineIndex = trimmed.indexOf("\n");
      const heading = (newlineIndex >= 0 ? trimmed.slice(0, newlineIndex) : trimmed).trim();
      const body = (newlineIndex >= 0 ? trimmed.slice(newlineIndex + 1) : "").trim();
      if (!body) return null;
      return {
        title: heading.slice(0, 180) || untitledSection,
        content: body.slice(0, 12000),
      };
    })
    .filter((entry): entry is ParsedKnowledgeEntry => entry !== null);
}

function kindLabel(kind: KnowledgeKind, locale: Locale): string {
  const labels: Record<KnowledgeKind, [string, string, string, string]> = {
    FAQ: ["שאלות נפוצות", "FAQ", "Частые вопросы", "أسئلة شائعة"],
    POLICY: ["מדיניות", "Policy", "Политика", "سياسة"],
    DISH_STORY: ["סיפור / רקע על מנה", "Dish story", "История блюда", "قصة الطبق"],
    SERVICE_GUIDE: ["הנחיות שירות", "Service guide", "Руководство по обслуживанию", "دليل الخدمة"],
    GENERAL: ["ידע כללי", "General", "Общие сведения", "عام"],
  };
  const row = labels[kind];
  return kb(locale, row[0], row[1], row[2], row[3]);
}

function knowledgeModeLabel(mode: KnowledgeMode, locale: Locale): string {
  if (mode === "FIRESTORE") return kb(locale, "Firestore בלבד", "Firestore only", "Только Firestore", "Firestore فقط");
  if (mode === "OPENAI_VECTOR") return kb(locale, "Vector RAG בלבד", "Vector RAG only", "Только Vector RAG", "Vector RAG فقط");
  return kb(locale, "Hybrid: Firestore + Vector RAG", "Hybrid: Firestore + Vector RAG", "Гибрид: Firestore + Vector RAG", "هجين: Firestore + Vector RAG");
}

function savedAdapter(locale: Locale): string {
  return kb(locale, "שמור", "saved", "сохранено", "محفوظ");
}

export function KnowledgePanel({ restaurant, branches, locale, actorId = "" }: Props) {
  const [tab, setTab] = useState<KnowledgeTab>("entries");
  const [entries, setEntries] = useState<RestaurantKnowledgeEntry[]>([]);
  const [config, setConfig] = useState<RestaurantAiConfig | null>(null);
  const [voiceProviderDraft, setVoiceProviderDraft] = useState<RestaurantAiConfig["voiceProvider"]>("OPENAI");
  const [realtimeVoiceDraft, setRealtimeVoiceDraft] = useState("marin");
  const [voicePreviewState, setVoicePreviewState] = useState<"idle" | "loading" | "playing" | "missing">("idle");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const voicePreviewRef = useRef<HTMLAudioElement | null>(null);
  const t = (he: string, en: string, ru: string, ar: string) => kb(locale, he, en, ru, ar);

  useEffect(() => {
    setTab("entries");
    setNotice(null);
    setError(null);
  }, [restaurant.id]);

  const savedProvider = config?.voiceProvider;
  const savedVoice = config?.realtimeVoice;
  useEffect(() => {
    if (!savedProvider) return;
    setVoiceProviderDraft(savedProvider);
    setRealtimeVoiceDraft(savedVoice || defaultRealtimeVoice(savedProvider));
    // Sync only when the saved config identity changes, not on every snapshot object.
  }, [config?.restaurantId, config?.updatedAt, savedProvider, savedVoice]);

  useEffect(() => subscribeRestaurantKnowledge(getDb(), restaurant.id, setEntries, (err) => setError(err.message)), [restaurant.id]);
  useEffect(() => subscribeRestaurantAiConfig(getDb(), restaurant.id, setConfig, (err) => setError(err.message)), [restaurant.id]);

  useEffect(() => () => {
    voicePreviewRef.current?.pause();
    voicePreviewRef.current = null;
  }, []);

  const voiceOptions = realtimeVoiceOptions(voiceProviderDraft, realtimeVoiceDraft, locale);
  const voiceSampleUrl = realtimeVoiceSampleUrl(voiceProviderDraft, realtimeVoiceDraft);

  function stopVoicePreview() {
    if (!voicePreviewRef.current) return;
    voicePreviewRef.current.pause();
    voicePreviewRef.current.currentTime = 0;
    voicePreviewRef.current = null;
  }

  async function playVoicePreview(provider: string, voice: string) {
    const sampleUrl = realtimeVoiceSampleUrl(provider, voice);
    stopVoicePreview();
    if (!sampleUrl) {
      setVoicePreviewState("missing");
      return;
    }
    setVoicePreviewState("loading");
    const audio = new Audio(sampleUrl);
    voicePreviewRef.current = audio;
    audio.onended = () => {
      if (voicePreviewRef.current === audio) {
        voicePreviewRef.current = null;
        setVoicePreviewState("idle");
      }
    };
    audio.onerror = () => {
      if (voicePreviewRef.current === audio) {
        voicePreviewRef.current = null;
        setVoicePreviewState("missing");
      }
    };
    try {
      await audio.play();
      if (voicePreviewRef.current === audio) setVoicePreviewState("playing");
    } catch {
      if (voicePreviewRef.current === audio) {
        voicePreviewRef.current = null;
        setVoicePreviewState("idle");
      }
    }
  }

  function selectRealtimeVoice(voice: string) {
    setRealtimeVoiceDraft(voice);
    void playVoicePreview(voiceProviderDraft, voice);
  }

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("לא ניתן לשמור את הגדרות הידע.", "Unable to save knowledge settings.", "Не удалось сохранить настройки знаний.", "تعذر حفظ إعدادات المعرفة."));
    } finally {
      setBusy(false);
    }
  }

  const installed = t("מותקן", "installed", "установлен", "مثبّت");

  return (
    <section className="operations-section knowledge-panel">
      <div className="conversation-console-heading">
        <div>
          <p className="eyebrow">{t("בינה / ידע", "AI / KNOWLEDGE", "ИИ / ЗНАНИЯ", "الذكاء / المعرفة")}</p>
          <h2>{t("מאגר ידע ובקרת AI", "Knowledge Base & AI controls", "База знаний и настройки ИИ", "قاعدة المعرفة وضوابط الذكاء")}</h2>
          <p>{t(
            "מידע זה הוא Advisory בלבד. מחירים, זמינות, מרכיבים, אלרגנים ו־modifiers נלקחים תמיד מהנתונים המובנים ולא מה־RAG.",
            "This knowledge is advisory only. Prices, availability, ingredients, allergens and modifiers always come from structured canonical data, never from RAG.",
            "Эти сведения только рекомендательные. Цены, наличие, состав, аллергены и модификаторы всегда берутся из канонических данных, а не из RAG.",
            "هذه المعرفة إرشادية فقط. الأسعار والتوفر والمكونات ومسببات الحساسية والخيارات تأتي دائماً من البيانات المنظمة وليس من RAG.",
          )}</p>
        </div>
      </div>

      {notice && <div className="notice success">{notice}</div>}
      {error && <div className="notice error">{error}</div>}

      <nav className="tabs" aria-label={t("תצוגות מאגר הידע", "Knowledge Base views", "Разделы базы знаний", "عروض قاعدة المعرفة")}>
        <button type="button" className={tab === "entries" ? "tab is-active" : "tab"} onClick={() => setTab("entries")}>
          {t("פריטי ידע", "Knowledge", "Знания", "المعرفة")}
          <span className="tab-count">{entries.length}</span>
        </button>
        <button type="button" className={tab === "import" ? "tab is-active" : "tab"} onClick={() => setTab("import")}>
          {t("ייבוא", "Import", "Импорт", "استيراد")}
        </button>
        <button type="button" className={tab === "ai" ? "tab is-active" : "tab"} onClick={() => setTab("ai")}>
          {t("בקרת AI", "AI controls", "Настройки ИИ", "ضوابط الذكاء")}
        </button>
      </nav>

      {tab === "ai" && config && (
        <form
          key={`${restaurant.id}-${config.updatedAt}-${config.enabled}-${config.knowledgeMode}`}
          className="operations-form ai-config-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void run(() => saveRestaurantAiConfig(getDb(), restaurant.id, {
              enabled: data.get("enabled") === "on",
              provider: String(data.get("provider") ?? "OPENAI") as RestaurantAiConfig["provider"],
              model: String(data.get("model") ?? "gpt-4.1-mini"),
              temperature: Number(data.get("temperature") ?? 0.1),
              voiceProvider: String(data.get("voiceProvider") ?? "OPENAI") as RestaurantAiConfig["voiceProvider"],
              realtimeModel: String(data.get("realtimeModel") ?? "gpt-realtime"),
              realtimeVoice: String(data.get("realtimeVoice") ?? "marin"),
              transcriptionProvider: String(data.get("transcriptionProvider") ?? "OPENAI") as RestaurantAiConfig["transcriptionProvider"],
              transcriptionModel: String(data.get("transcriptionModel") ?? "gpt-4o-transcribe"),
              ttsProvider: String(data.get("ttsProvider") ?? "OPENAI") as RestaurantAiConfig["ttsProvider"],
              translationProvider: String(data.get("translationProvider") ?? "OPENAI") as RestaurantAiConfig["translationProvider"],
              translationModel: String(data.get("translationModel") ?? "gpt-5-mini"),
              staffLanguage: String(data.get("staffLanguage") ?? restaurant.defaultLanguage),
              autoDetectLanguage: data.get("autoDetectLanguage") === "on",
              autoTranslateForStaff: data.get("autoTranslateForStaff") === "on",
              knowledgeMode: String(data.get("knowledgeMode") ?? "FIRESTORE") as KnowledgeMode,
              maxToolRounds: Number(data.get("maxToolRounds") ?? 4),
            }), t("הגדרות ה־AI נשמרו.", "AI settings saved.", "Настройки ИИ сохранены.", "تم حفظ إعدادات الذكاء."));
          }}
        >
          <div className="knowledge-form-block">
            <h3>{t("סוכן", "Agent", "Агент", "الوكيل")}</h3>
            <label className="checkbox-field"><input name="enabled" type="checkbox" defaultChecked={config.enabled} />{t("הפעלת AI למסעדה", "Enable AI for this restaurant", "Включить ИИ для ресторана", "تفعيل الذكاء لهذا المطعم")}</label>
            <label className="field"><span>{t("ספק הסוכן", "Agent provider", "Провайдер агента", "مزود الوكيل")}</span><select name="provider" defaultValue={config.provider}><option value="OPENAI">OpenAI</option><option value="GEMINI">Gemini · {installed}</option>{config.provider === "ANTHROPIC" ? <option value="ANTHROPIC">Anthropic · {savedAdapter(locale)}</option> : null}{config.provider === "CUSTOM" ? <option value="CUSTOM">{t("מותאם", "Custom", "Свой", "مخصص")} · {savedAdapter(locale)}</option> : null}</select></label>
            <label className="field"><span>{t("מודל", "Model", "Модель", "النموذج")}</span><input name="model" defaultValue={config.model} /></label>
            <label className="field"><span>{t("Temperature (נמוכה בכוונה)", "Temperature (intentionally low)", "Temperature (намеренно низкая)", "درجة الحرارة (منخفضة عمداً)")}</span><input name="temperature" type="number" min="0" max="0.3" step="0.05" defaultValue={config.temperature} /></label>
            <label className="field"><span>{t("מקסימום סבבי כלים", "Max tool rounds", "Макс. циклов инструментов", "الحد الأقصى لجولات الأدوات")}</span><input name="maxToolRounds" type="number" min="1" max="8" defaultValue={config.maxToolRounds} /></label>
          </div>

          <div className="knowledge-form-block">
            <h3>{t("קול ותרגום", "Voice & language", "Голос и язык", "الصوت واللغة")}</h3>
            <div className="knowledge-sync-state"><strong>{t("הפשטת ספקי קול", "Voice provider abstraction", "Абстракция голосовых провайдеров", "تجريد مزودي الصوت")}</strong> · {t("OpenAI Realtime ו־Gemini Live מותקנים. ElevenLabs, Deepgram וספקים נוספים נשמרים כחיבורים עתידיים בלי שינוי לוגיקת העסק.", "OpenAI Realtime and Gemini Live are installed. ElevenLabs, Deepgram and other providers remain future adapters without changing business logic.", "OpenAI Realtime и Gemini Live установлены. ElevenLabs, Deepgram и другие провайдеры остаются будущими адаптерами без изменения бизнес-логики.", "OpenAI Realtime وGemini Live مثبتان. تبقى ElevenLabs وDeepgram ومزودون آخرون محولات مستقبلية دون تغيير منطق العمل.")}</div>
            <label className="field">
              <span>{t("ספק הקול", "Voice provider", "Голосовой провайдер", "مزود الصوت")}</span>
              <select
                name="voiceProvider"
                value={voiceProviderDraft}
                onChange={(event) => {
                  const next = event.target.value as RestaurantAiConfig["voiceProvider"];
                  setVoiceProviderDraft(next);
                  const nextVoices = realtimeVoiceOptions(next, "", locale);
                  const nextVoice = nextVoices.some((option) => option.id === realtimeVoiceDraft)
                    ? realtimeVoiceDraft
                    : defaultRealtimeVoice(next);
                  setRealtimeVoiceDraft(nextVoice);
                  void playVoicePreview(next, nextVoice);
                }}
              >
                <option value="OPENAI">OpenAI Realtime</option>
                {config.voiceProvider === "ELEVENLABS" ? <option value="ELEVENLABS">ElevenLabs · {savedAdapter(locale)}</option> : null}
                {config.voiceProvider === "DEEPGRAM" ? <option value="DEEPGRAM">Deepgram · {savedAdapter(locale)}</option> : null}
                <option value="GEMINI">Gemini Live · {installed}</option>
                {config.voiceProvider === "CUSTOM" ? <option value="CUSTOM">{t("מותאם", "Custom", "Свой", "مخصص")} · {savedAdapter(locale)}</option> : null}
              </select>
            </label>
            <label className="field"><span>{t("מודל השיחה החיה", "Realtime model", "Модель живого диалога", "نموذج المحادثة المباشرة")}</span><input name="realtimeModel" defaultValue={config.realtimeModel} /></label>
            <label className="field">
              <span>{t("קול בשיחה חיה", "Realtime voice", "Голос живого диалога", "صوت المحادثة المباشرة")}</span>
              <div className="voice-picker-row">
                {voiceOptions.length > 0 ? (
                  <select
                    name="realtimeVoice"
                    value={realtimeVoiceDraft}
                    onChange={(event) => selectRealtimeVoice(event.target.value)}
                  >
                    {voiceOptions.map((voice) => (
                      <option key={voice.id} value={voice.id}>{voice.label}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    name="realtimeVoice"
                    value={realtimeVoiceDraft}
                    onChange={(event) => setRealtimeVoiceDraft(event.target.value)}
                    placeholder={t("ספק הקול עדיין לא מותקן", "Voice adapter not installed", "Голосовой адаптер не установлен", "محول الصوت غير مثبت")}
                  />
                )}
                <button
                  type="button"
                  className="secondary-action voice-preview-button"
                  disabled={!voiceSampleUrl || voicePreviewState === "loading"}
                  onClick={() => void playVoicePreview(voiceProviderDraft, realtimeVoiceDraft)}
                >
                  {voicePreviewState === "loading"
                    ? t("טוען…", "Loading…", "Загрузка…", "جارٍ التحميل…")
                    : voicePreviewState === "playing"
                      ? t("מנגן…", "Playing…", "Воспроизведение…", "جارٍ التشغيل…")
                      : t("השמע דוגמה", "Play sample", "Проиграть образец", "تشغيل عينة")}
                </button>
              </div>
              {voicePreviewState === "missing" || (!voiceSampleUrl && voiceOptions.length > 0) ? (
                <span className="muted-copy voice-preview-hint">
                  {t("אין דגימת שמע זמינה לקול הזה עדיין.", "No audio sample is available for this voice yet.", "Для этого голоса пока нет аудиообразца.", "لا تتوفر عينة صوت لهذا الصوت بعد.")}
                </span>
              ) : null}
            </label>
            <label className="field"><span>{t("ספק התמלול", "Transcription provider", "Провайдер расшифровки", "مزود التفريغ")}</span><select name="transcriptionProvider" defaultValue={config.transcriptionProvider}><option value="OPENAI">OpenAI</option>{config.transcriptionProvider === "DEEPGRAM" ? <option value="DEEPGRAM">Deepgram · {savedAdapter(locale)}</option> : null}<option value="GEMINI">Gemini Live · {installed}</option>{config.transcriptionProvider === "CUSTOM" ? <option value="CUSTOM">{t("מותאם", "Custom", "Свой", "مخصص")} · {savedAdapter(locale)}</option> : null}</select></label>
            <label className="field"><span>{t("מודל התמלול", "Transcription model", "Модель расшифровки", "نموذج التفريغ")}</span><input name="transcriptionModel" defaultValue={config.transcriptionModel} /></label>
            <label className="field"><span>{t("ספק ההקראה", "Speech provider", "Провайдер озвучки", "مزود النطق")}</span><select name="ttsProvider" defaultValue={config.ttsProvider}><option value="OPENAI">OpenAI Realtime</option>{config.ttsProvider === "ELEVENLABS" ? <option value="ELEVENLABS">ElevenLabs · {savedAdapter(locale)}</option> : null}{config.ttsProvider === "DEEPGRAM" ? <option value="DEEPGRAM">Deepgram · {savedAdapter(locale)}</option> : null}<option value="GEMINI">Gemini Live · {installed}</option>{config.ttsProvider === "CUSTOM" ? <option value="CUSTOM">{t("מותאם", "Custom", "Свой", "مخصص")} · {savedAdapter(locale)}</option> : null}</select></label>
            <label className="field"><span>{t("ספק התרגום", "Translation provider", "Провайдер перевода", "مزود الترجمة")}</span><select name="translationProvider" defaultValue={config.translationProvider}><option value="OPENAI">OpenAI</option><option value="GEMINI">Gemini · {installed}</option>{config.translationProvider === "CUSTOM" ? <option value="CUSTOM">{t("מותאם", "Custom", "Свой", "مخصص")} · {savedAdapter(locale)}</option> : null}<option value="NONE">{t("ללא", "None", "Нет", "بدون")}</option></select></label>
            <label className="field"><span>{t("מודל התרגום", "Translation model", "Модель перевода", "نموذج الترجمة")}</span><input name="translationModel" defaultValue={config.translationModel} /></label>
            <label className="field"><span>{t("שפת הצוות", "Staff language", "Язык персонала", "لغة الطاقم")}</span><input name="staffLanguage" defaultValue={config.staffLanguage || restaurant.defaultLanguage} maxLength={20} /></label>
            <label className="checkbox-field"><input name="autoDetectLanguage" type="checkbox" defaultChecked={config.autoDetectLanguage} />{t("זיהוי אוטומטי של שפת האורח", "Automatically detect guest language", "Автоматически определять язык гостя", "اكتشاف لغة الضيف تلقائياً")}</label>
            <label className="checkbox-field"><input name="autoTranslateForStaff" type="checkbox" defaultChecked={config.autoTranslateForStaff} />{t("תרגום אוטומטי לצוות", "Automatically translate for staff", "Автоматически переводить для персонала", "الترجمة التلقائية للطاقم")}</label>
          </div>

          <div className="knowledge-form-block">
            <h3>{t("שליפת ידע", "Knowledge retrieval", "Извлечение знаний", "استرجاع المعرفة")}</h3>
            <label className="field"><span>{t("מצב שליפה", "Knowledge retrieval", "Режим извлечения", "وضع الاسترجاع")}</span><select name="knowledgeMode" defaultValue={config.knowledgeMode}><option value="FIRESTORE">{knowledgeModeLabel("FIRESTORE", locale)}</option><option value="HYBRID">{knowledgeModeLabel("HYBRID", locale)}</option><option value="OPENAI_VECTOR">{knowledgeModeLabel("OPENAI_VECTOR", locale)}</option></select></label>
            <div className="knowledge-sync-state">
              <strong>Vector RAG:</strong> {config.vectorStoreId ? `${config.knowledgeSyncStatus} · ${config.vectorStoreId.slice(0, 18)}…` : t("לא סונכרן", "not synced", "не синхронизировано", "غير متزامن")}
              {config.knowledgeSyncError ? <span className="error-inline">{config.knowledgeSyncError}</span> : null}
            </div>
            <div className="knowledge-sync-state">
              <strong>{t("ניסוי חינמי עם Gemini", "Gemini free-tier trial", "Бесплатный пробный режим Gemini", "تجربة Gemini المجانية")}</strong> · {t(
                "ה־preset משתמש ב־Gemini לסוכן, קול ותרגום, וב־Firestore Knowledge בלבד. Vector RAG של OpenAI נשאר כבוי ולכן אינו דורש OpenAI API key.",
                "The preset uses Gemini for the agent, voice and translation with Firestore Knowledge only. OpenAI Vector RAG stays off, so no OpenAI API key is required.",
                "Пресет использует Gemini для агента, голоса и перевода и только знания Firestore. OpenAI Vector RAG остаётся выключенным, поэтому ключ OpenAI не нужен.",
                "يستخدم الإعداد المسبق Gemini للوكيل والصوت والترجمة مع معرفة Firestore فقط. يبقى Vector RAG الخاص بـ OpenAI متوقفاً لذلك لا يلزم مفتاح OpenAI.",
              )}
            </div>
          </div>

          <div className="reply-actions">
            <button type="submit" className="primary-action" disabled={busy}>{t("שמירת הגדרות", "Save AI settings", "Сохранить настройки", "حفظ الإعدادات")}</button>
            <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(
              () => saveRestaurantAiConfig(getDb(), restaurant.id, {
                enabled: true,
                provider: "GEMINI",
                model: "gemini-3.5-flash-lite",
                temperature: 0.1,
                voiceProvider: "GEMINI",
                realtimeModel: "gemini-3.1-flash-live-preview",
                realtimeVoice: "Aoede",
                transcriptionProvider: "GEMINI",
                transcriptionModel: "gemini-3.1-flash-live-preview",
                ttsProvider: "GEMINI",
                translationProvider: "GEMINI",
                translationModel: "gemini-3.5-flash-lite",
                staffLanguage: config.staffLanguage || restaurant.defaultLanguage,
                autoDetectLanguage: true,
                autoTranslateForStaff: true,
                knowledgeMode: "FIRESTORE",
                maxToolRounds: 4,
              }),
              t("Gemini הוגדר לניסוי החינמי. נשאר רק להגדיר GEMINI_API_KEY ב־Firebase Secret Manager.", "Gemini free-tier defaults saved. The remaining step is setting GEMINI_API_KEY in Firebase Secret Manager.", "Сохранены бесплатные настройки Gemini. Осталось задать GEMINI_API_KEY в Firebase Secret Manager.", "تم حفظ إعدادات Gemini المجانية. الخطوة المتبقية هي تعيين GEMINI_API_KEY في Firebase Secret Manager."),
            )}>{t("הגדרות Gemini לניסוי חינמי", "Use Gemini free defaults", "Бесплатные настройки Gemini", "استخدام إعدادات Gemini المجانية")}</button>
            <button type="button" className="secondary-action" disabled={busy || !actorId || entries.length === 0 || config.knowledgeMode === "FIRESTORE"} onClick={() => void run(
              () => requestKnowledgeVectorSync(getDb(), restaurant.id, actorId),
              t("בקשת סנכרון Vector RAG נשלחה. הסטטוס יתעדכן כאן.", "Vector RAG sync requested. Status will update here.", "Запрос синхронизации Vector RAG отправлен. Статус обновится здесь.", "تم إرسال طلب مزامنة Vector RAG. ستتحدث الحالة هنا."),
            )}>{t("סנכרון OpenAI Vector RAG", "Sync OpenAI Vector RAG", "Синхронизировать OpenAI Vector RAG", "مزامنة OpenAI Vector RAG")}</button>
          </div>
        </form>
      )}

      {tab === "entries" && (
        <div className="knowledge-tab-panel">
          <form
            className="operations-form knowledge-entry-form"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              void run(async () => {
                await createRestaurantKnowledgeEntry(getDb(), {
                  restaurantId: restaurant.id,
                  branchId: String(data.get("branchId") ?? "") || null,
                  kind: String(data.get("kind") ?? "GENERAL") as KnowledgeKind,
                  language: String(data.get("language") ?? restaurant.defaultLanguage),
                  title: String(data.get("title") ?? ""),
                  content: String(data.get("content") ?? ""),
                  tags: csv(data.get("tags")),
                  active: true,
                  sourceLabel: String(data.get("sourceLabel") ?? t("מאגר הידע של המסעדה", "Restaurant knowledge base", "База знаний ресторана", "قاعدة معرفة المطعم")),
                });
                form.reset();
              }, t("פריט הידע נוסף.", "Knowledge entry added.", "Запись знаний добавлена.", "تمت إضافة عنصر المعرفة."));
            }}
          >
            <h3>{t("הוספת ידע", "Add knowledge", "Добавить знание", "إضافة معرفة")}</h3>
            <label className="field"><span>{t("סוג", "Kind", "Тип", "النوع")}</span><select name="kind">{(["FAQ", "POLICY", "DISH_STORY", "SERVICE_GUIDE", "GENERAL"] as KnowledgeKind[]).map((kind) => <option value={kind} key={kind}>{kindLabel(kind, locale)}</option>)}</select></label>
            <label className="field"><span>{t("סניף (ריק = כל המסעדה)", "Branch (empty = restaurant-wide)", "Филиал (пусто = весь ресторан)", "الفرع (فارغ = كل المطعم)")}</span><select name="branchId" defaultValue=""><option value="">{t("כל הסניפים", "All branches", "Все филиалы", "كل الفروع")}</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
            <label className="field"><span>{t("שפה", "Language", "Язык", "اللغة")}</span><input name="language" defaultValue={restaurant.defaultLanguage} /></label>
            <label className="field"><span>{t("כותרת", "Title", "Заголовок", "العنوان")}</span><input name="title" maxLength={180} required /></label>
            <label className="field"><span>{t("תוכן", "Content", "Содержание", "المحتوى")}</span><textarea name="content" rows={5} maxLength={8000} required /></label>
            <label className="field"><span>{t("תגיות (פסיקים)", "Tags (comma separated)", "Теги через запятую", "الوسوم مفصولة بفواصل")}</span><input name="tags" /></label>
            <label className="field"><span>{t("מקור / בעל ידע", "Source / owner", "Источник / владелец", "المصدر / المالك")}</span><input name="sourceLabel" defaultValue={t("מאגר הידע של המסעדה", "Restaurant knowledge base", "База знаний ресторана", "قاعدة معرفة المطعم")} maxLength={160} /></label>
            <button type="submit" className="primary-action" disabled={busy}>{t("הוספה", "Add entry", "Добавить", "إضافة")}</button>
          </form>

          <div className="knowledge-entry-list">
            {entries.length === 0 ? <div className="conversation-placeholder compact">{t("עדיין אין פריטי מאגר ידע.", "No Knowledge Base entries yet.", "Записей базы знаний пока нет.", "لا توجد عناصر في قاعدة المعرفة بعد.")}</div> : entries.map((entry) => (
              <article className={`resource-card knowledge-entry ${entry.active ? "" : "is-disabled"}`} key={entry.id}>
                <div>
                  <div className="knowledge-entry-meta"><span>{kindLabel(entry.kind, locale)}</span><span>{entry.language}</span><span>{entry.branchId ? branches.find((branch) => branch.id === entry.branchId)?.name ?? entry.branchId : t("כל הסניפים", "All branches", "Все филиалы", "كل الفروع")}</span><span>{t("ייעוצי", "ADVISORY", "РЕКОМЕНДАТЕЛЬНО", "إرشادي")}</span></div>
                  <strong>{entry.title}</strong>
                  <p>{entry.content}</p>
                  {entry.tags.length ? <small>{entry.tags.join(" · ")}</small> : null}
                </div>
                <div className="reply-actions">
                  <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => updateRestaurantKnowledgeEntry(getDb(), entry.id, { active: !entry.active }), entry.active ? t("פריט הידע כובה.", "Knowledge entry disabled.", "Запись знаний отключена.", "تم تعطيل عنصر المعرفة.") : t("פריט הידע הופעל.", "Knowledge entry enabled.", "Запись знаний включена.", "تم تفعيل عنصر المعرفة."))}>{entry.active ? t("כיבוי", "Disable", "Отключить", "تعطيل") : t("הפעלה", "Enable", "Включить", "تفعيل")}</button>
                  <button
                    type="button"
                    className="secondary-action"
                    disabled={busy}
                    onClick={() => {
                      const confirmed = window.confirm(
                        t(
                          `למחוק את "${entry.title}" ממאגר הידע לצמיתות?`,
                          `Permanently delete "${entry.title}" from the Knowledge Base?`,
                          `Удалить «${entry.title}» из базы знаний навсегда?`,
                          `حذف "${entry.title}" من قاعدة المعرفة نهائياً؟`,
                        ),
                      );
                      if (!confirmed) return;
                      void run(
                        () => deleteRestaurantKnowledgeEntry(getDb(), entry.id),
                        t("פריט הידע נמחק.", "Knowledge entry deleted.", "Запись знаний удалена.", "تم حذف عنصر المعرفة."),
                      );
                    }}
                  >{t("מחיקה", "Delete", "Удалить", "حذف")}</button>
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === "import" && (
        <form
          className="operations-form knowledge-entry-form"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const file = data.get("markdownFile");
            if (!(file instanceof File) || file.size === 0) {
              setError(t("בחרו קובץ Markdown לייבוא.", "Select a Markdown file to import.", "Выберите файл Markdown для импорта.", "اختر ملف Markdown للاستيراد."));
              return;
            }
            void run(async () => {
              const markdown = await file.text();
              const sections = parseMarkdownKnowledge(
                markdown,
                t("ידע מיובא", "Imported markdown", "Импортированный markdown", "معرفة مستوردة"),
                t("מקטע מיובא", "Imported section", "Импортированный раздел", "قسم مستورد"),
              );
              if (!sections.length) {
                throw new Error(t("לא נמצאו מקטעים בקובץ.", "No importable sections found in markdown file.", "В файле нет разделов для импорта.", "لم يتم العثور على أقسام قابلة للاستيراد في الملف."));
              }
              const baseKind = String(data.get("kind") ?? "GENERAL") as KnowledgeKind;
              const baseLanguage = String(data.get("language") ?? restaurant.defaultLanguage);
              const baseBranchId = String(data.get("branchId") ?? "") || null;
              const baseSourceLabel = String(data.get("sourceLabel") ?? t("ייבוא Markdown", "Markdown import", "Импорт Markdown", "استيراد Markdown"));
              const baseTags = csv(data.get("tags"));
              for (const section of sections) {
                await createRestaurantKnowledgeEntry(getDb(), {
                  restaurantId: restaurant.id,
                  branchId: baseBranchId,
                  kind: baseKind,
                  language: baseLanguage,
                  title: section.title,
                  content: section.content,
                  tags: baseTags,
                  active: true,
                  sourceLabel: baseSourceLabel,
                });
              }
              form.reset();
            }, t("קובץ ה-Markdown יובא למאגר הידע.", "Markdown file imported into KB.", "Файл Markdown импортирован в базу знаний.", "تم استيراد ملف Markdown إلى قاعدة المعرفة."));
          }}
        >
          <h3>{t("ייבוא ידע מקובץ Markdown", "Import Knowledge from Markdown", "Импорт знаний из Markdown", "استيراد المعرفة من Markdown")}</h3>
          <label className="field">
            <span>{t("קובץ Markdown", "Markdown file", "Файл Markdown", "ملف Markdown")}</span>
            <input name="markdownFile" type="file" accept=".md,text/markdown" required />
          </label>
          <label className="field">
            <span>{t("סוג ברירת מחדל", "Default kind", "Тип по умолчанию", "النوع الافتراضي")}</span>
            <select name="kind" defaultValue="GENERAL">
              {(["FAQ", "POLICY", "DISH_STORY", "SERVICE_GUIDE", "GENERAL"] as KnowledgeKind[]).map((kind) => (
                <option value={kind} key={kind}>{kindLabel(kind, locale)}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("סניף (ריק = כל המסעדה)", "Branch (empty = restaurant-wide)", "Филиал (пусто = весь ресторан)", "الفرع (فارغ = كل المطعم)")}</span>
            <select name="branchId" defaultValue="">
              <option value="">{t("כל הסניפים", "All branches", "Все филиалы", "كل الفروع")}</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
          <label className="field"><span>{t("שפה", "Language", "Язык", "اللغة")}</span><input name="language" defaultValue={restaurant.defaultLanguage} /></label>
          <label className="field"><span>{t("תגיות (פסיקים)", "Tags (comma separated)", "Теги через запятую", "الوسوم مفصولة بفواصل")}</span><input name="tags" placeholder="menu, policy, allergens" /></label>
          <label className="field"><span>{t("מקור / בעל ידע", "Source / owner", "Источник / владелец", "المصدر / المالك")}</span><input name="sourceLabel" defaultValue={t("ייבוא Markdown", "Markdown import", "Импорт Markdown", "استيراد Markdown")} maxLength={160} /></label>
          <p className="muted-copy">
            {t(
              "המייבא מחלק את הקובץ למקטעים לפי כותרות ##. כל מקטע נשמר כפריט ידע נפרד.",
              "The importer splits the file by ## headings. Each section becomes a separate KB entry.",
              "Импорт делит файл по заголовкам ##. Каждый раздел становится отдельной записью.",
              "يقسم المستورد الملف حسب عناوين ##. يصبح كل قسم عنصراً مستقلاً في قاعدة المعرفة.",
            )}
          </p>
          <button type="submit" className="primary-action" disabled={busy}>{t("ייבוא מקובץ", "Import markdown", "Импортировать Markdown", "استيراد الملف")}</button>
        </form>
      )}
    </section>
  );
}
