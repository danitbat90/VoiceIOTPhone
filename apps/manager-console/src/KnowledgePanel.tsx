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

function defaultRealtimeVoice(provider: string): string {
  return provider === "GEMINI" ? "Aoede" : "marin";
}

function realtimeVoiceSampleUrl(provider: string, voice: string): string | null {
  if (provider === "OPENAI") return OPENAI_VOICE_SAMPLES[voice] ?? null;
  if (provider === "GEMINI") return GEMINI_VOICE_SAMPLES[voice] ?? null;
  return null;
}

function realtimeVoiceOptions(provider: string, currentVoice: string): Array<{ id: string; label: string }> {
  if (provider === "GEMINI") {
    const options: Array<{ id: string; label: string }> = GEMINI_LIVE_VOICES.map((voice) => ({
      id: voice.id,
      label: `${voice.id} · ${voice.hint}`,
    }));
    if (currentVoice && !options.some((option) => option.id === currentVoice)) {
      options.unshift({ id: currentVoice, label: `${currentVoice} · saved` });
    }
    return options;
  }
  if (provider === "OPENAI") {
    const options: Array<{ id: string; label: string }> = OPENAI_REALTIME_VOICES.map((voice) => ({
      id: voice,
      label: voice,
    }));
    if (currentVoice && !options.some((option) => option.id === currentVoice)) {
      options.unshift({ id: currentVoice, label: `${currentVoice} · saved` });
    }
    return options;
  }
  return currentVoice ? [{ id: currentVoice, label: `${currentVoice} · saved` }] : [];
}

const csv = (value: FormDataEntryValue | null) => String(value ?? "")
  .split(",")
  .map((part) => part.trim())
  .filter(Boolean);

type ParsedKnowledgeEntry = {
  title: string;
  content: string;
};

function parseMarkdownKnowledge(markdown: string): ParsedKnowledgeEntry[] {
  const text = markdown.replace(/\r\n/g, "\n").trim();
  if (!text) return [];
  const sections = text.split(/^##\s+/m);
  if (sections.length <= 1) {
    return [{
      title: "Imported markdown",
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
        title: heading.slice(0, 180) || "Imported section",
        content: body.slice(0, 12000),
      };
    })
    .filter((entry): entry is ParsedKnowledgeEntry => entry !== null);
}

function kindLabel(kind: KnowledgeKind, he: boolean): string {
  const labels: Record<KnowledgeKind, [string, string]> = {
    FAQ: ["שאלות נפוצות", "FAQ"],
    POLICY: ["מדיניות", "Policy"],
    DISH_STORY: ["סיפור / רקע על מנה", "Dish story"],
    SERVICE_GUIDE: ["הנחיות שירות", "Service guide"],
    GENERAL: ["ידע כללי", "General"],
  };
  return labels[kind][he ? 0 : 1];
}

function knowledgeModeLabel(mode: KnowledgeMode, he: boolean): string {
  if (mode === "FIRESTORE") return he ? "Firestore בלבד" : "Firestore only";
  if (mode === "OPENAI_VECTOR") return he ? "Vector RAG בלבד" : "Vector RAG only";
  return he ? "Hybrid: Firestore + Vector RAG" : "Hybrid: Firestore + Vector RAG";
}

export function KnowledgePanel({ restaurant, branches, locale, actorId = "" }: Props) {
  const he = locale === "he";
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

  const voiceOptions = realtimeVoiceOptions(voiceProviderDraft, realtimeVoiceDraft);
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
      setError(reason instanceof Error ? reason.message : "Unable to save knowledge settings.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="operations-section knowledge-panel">
      <div className="conversation-console-heading">
        <div>
          <p className="eyebrow">AI / KNOWLEDGE</p>
          <h2>{he ? "Knowledge Base ובקרת AI" : "Knowledge Base & AI controls"}</h2>
          <p>{he
            ? "מידע זה הוא Advisory בלבד. מחירים, זמינות, מרכיבים, אלרגנים ו־modifiers נלקחים תמיד מהנתונים המובנים ולא מה־RAG."
            : "This knowledge is advisory only. Prices, availability, ingredients, allergens and modifiers always come from structured canonical data, never from RAG."}</p>
        </div>
      </div>

      {notice && <div className="notice success">{notice}</div>}
      {error && <div className="notice error">{error}</div>}

      <nav className="tabs" aria-label={he ? "תצוגות Knowledge Base" : "Knowledge Base views"}>
        <button type="button" className={tab === "entries" ? "tab is-active" : "tab"} onClick={() => setTab("entries")}>
          {he ? "פריטי ידע" : "Knowledge"}
          <span className="tab-count">{entries.length}</span>
        </button>
        <button type="button" className={tab === "import" ? "tab is-active" : "tab"} onClick={() => setTab("import")}>
          {he ? "ייבוא" : "Import"}
        </button>
        <button type="button" className={tab === "ai" ? "tab is-active" : "tab"} onClick={() => setTab("ai")}>
          {he ? "בקרת AI" : "AI controls"}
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
            }), he ? "הגדרות ה־AI נשמרו." : "AI settings saved.");
          }}
        >
          <div className="knowledge-form-block">
            <h3>{he ? "Agent" : "Agent"}</h3>
            <label className="checkbox-field"><input name="enabled" type="checkbox" defaultChecked={config.enabled} />{he ? "הפעלת AI למסעדה" : "Enable AI for this restaurant"}</label>
            <label className="field"><span>AgentProvider</span><select name="provider" defaultValue={config.provider}><option value="OPENAI">OpenAI</option><option value="GEMINI">Gemini · installed</option><option value="ANTHROPIC">Anthropic · adapter not installed</option><option value="CUSTOM">Custom · adapter not installed</option></select></label>
            <label className="field"><span>{he ? "מודל" : "Model"}</span><input name="model" defaultValue={config.model} /></label>
            <label className="field"><span>{he ? "Temperature (נמוכה בכוונה)" : "Temperature (intentionally low)"}</span><input name="temperature" type="number" min="0" max="0.3" step="0.05" defaultValue={config.temperature} /></label>
            <label className="field"><span>{he ? "מקסימום סבבי tools" : "Max tool rounds"}</span><input name="maxToolRounds" type="number" min="1" max="8" defaultValue={config.maxToolRounds} /></label>
          </div>

          <div className="knowledge-form-block">
            <h3>{he ? "קול ותרגום" : "Voice & language"}</h3>
            <div className="knowledge-sync-state"><strong>{he ? "Voice provider abstraction" : "Voice provider abstraction"}</strong> · {he ? "OpenAI Realtime ו־Gemini Live מותקנים. ElevenLabs, Deepgram וספקים נוספים נשמרים כחיבורים עתידיים בלי שינוי business logic." : "OpenAI Realtime and Gemini Live are installed. ElevenLabs, Deepgram and other providers remain future adapters without changing business logic."}</div>
            <label className="field">
              <span>VoiceProvider</span>
              <select
                name="voiceProvider"
                value={voiceProviderDraft}
                onChange={(event) => {
                  const next = event.target.value as RestaurantAiConfig["voiceProvider"];
                  setVoiceProviderDraft(next);
                  const nextVoices = realtimeVoiceOptions(next, "");
                  const nextVoice = nextVoices.some((option) => option.id === realtimeVoiceDraft)
                    ? realtimeVoiceDraft
                    : defaultRealtimeVoice(next);
                  setRealtimeVoiceDraft(nextVoice);
                  void playVoicePreview(next, nextVoice);
                }}
              >
                <option value="OPENAI">OpenAI Realtime</option>
                <option value="ELEVENLABS">ElevenLabs · adapter not installed</option>
                <option value="DEEPGRAM">Deepgram · adapter not installed</option>
                <option value="GEMINI">Gemini Live · installed</option>
                <option value="CUSTOM">Custom · adapter not installed</option>
              </select>
            </label>
            <label className="field"><span>Realtime model</span><input name="realtimeModel" defaultValue={config.realtimeModel} /></label>
            <label className="field">
              <span>{he ? "קול בשיחה חיה" : "Realtime voice"}</span>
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
                    placeholder={he ? "ספק הקול עדיין לא מותקן" : "Voice adapter not installed"}
                  />
                )}
                <button
                  type="button"
                  className="secondary-action voice-preview-button"
                  disabled={!voiceSampleUrl || voicePreviewState === "loading"}
                  onClick={() => void playVoicePreview(voiceProviderDraft, realtimeVoiceDraft)}
                >
                  {voicePreviewState === "loading"
                    ? (he ? "טוען…" : "Loading…")
                    : voicePreviewState === "playing"
                      ? (he ? "מנגן…" : "Playing…")
                      : (he ? "השמע דוגמה" : "Play sample")}
                </button>
              </div>
              {voicePreviewState === "missing" || (!voiceSampleUrl && voiceOptions.length > 0) ? (
                <span className="muted-copy voice-preview-hint">
                  {he
                    ? "אין דגימת שמע זמינה לקול הזה עדיין."
                    : "No audio sample is available for this voice yet."}
                </span>
              ) : null}
            </label>
            <label className="field"><span>TranscriptionProvider</span><select name="transcriptionProvider" defaultValue={config.transcriptionProvider}><option value="OPENAI">OpenAI</option><option value="DEEPGRAM">Deepgram · adapter not installed</option><option value="GEMINI">Gemini Live · installed</option><option value="CUSTOM">Custom · adapter not installed</option></select></label>
            <label className="field"><span>Transcription model</span><input name="transcriptionModel" defaultValue={config.transcriptionModel} /></label>
            <label className="field"><span>TTSProvider</span><select name="ttsProvider" defaultValue={config.ttsProvider}><option value="OPENAI">OpenAI Realtime</option><option value="ELEVENLABS">ElevenLabs · adapter not installed</option><option value="DEEPGRAM">Deepgram · adapter not installed</option><option value="GEMINI">Gemini Live · installed</option><option value="CUSTOM">Custom · adapter not installed</option></select></label>
            <label className="field"><span>TranslationProvider</span><select name="translationProvider" defaultValue={config.translationProvider}><option value="OPENAI">OpenAI</option><option value="GEMINI">Gemini · installed</option><option value="CUSTOM">Custom · adapter not installed</option><option value="NONE">None</option></select></label>
            <label className="field"><span>Translation model</span><input name="translationModel" defaultValue={config.translationModel} /></label>
            <label className="field"><span>{he ? "שפת הצוות" : "Staff language"}</span><input name="staffLanguage" defaultValue={config.staffLanguage || restaurant.defaultLanguage} maxLength={20} /></label>
            <label className="checkbox-field"><input name="autoDetectLanguage" type="checkbox" defaultChecked={config.autoDetectLanguage} />{he ? "זיהוי אוטומטי של שפת האורח" : "Automatically detect guest language"}</label>
            <label className="checkbox-field"><input name="autoTranslateForStaff" type="checkbox" defaultChecked={config.autoTranslateForStaff} />{he ? "תרגום אוטומטי לצוות" : "Automatically translate for staff"}</label>
          </div>

          <div className="knowledge-form-block">
            <h3>{he ? "שליפת ידע" : "Knowledge retrieval"}</h3>
            <label className="field"><span>{he ? "Knowledge retrieval" : "Knowledge retrieval"}</span><select name="knowledgeMode" defaultValue={config.knowledgeMode}><option value="FIRESTORE">{knowledgeModeLabel("FIRESTORE", he)}</option><option value="HYBRID">{knowledgeModeLabel("HYBRID", he)}</option><option value="OPENAI_VECTOR">{knowledgeModeLabel("OPENAI_VECTOR", he)}</option></select></label>
            <div className="knowledge-sync-state">
              <strong>Vector RAG:</strong> {config.vectorStoreId ? `${config.knowledgeSyncStatus} · ${config.vectorStoreId.slice(0, 18)}…` : (he ? "לא סונכרן" : "not synced")}
              {config.knowledgeSyncError ? <span className="error-inline">{config.knowledgeSyncError}</span> : null}
            </div>
            <div className="knowledge-sync-state">
              <strong>{he ? "ניסוי חינמי עם Gemini" : "Gemini free-tier trial"}</strong> · {he
                ? "ה־preset משתמש ב־Gemini ל־Agent, קול ותרגום, וב־Firestore Knowledge בלבד. Vector RAG של OpenAI נשאר כבוי ולכן אינו דורש OpenAI API key."
                : "The preset uses Gemini for the agent, voice and translation with Firestore Knowledge only. OpenAI Vector RAG stays off, so no OpenAI API key is required."}
            </div>
          </div>

          <div className="reply-actions">
            <button type="submit" className="primary-action" disabled={busy}>{he ? "שמירת הגדרות" : "Save AI settings"}</button>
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
              he ? "Gemini הוגדר לניסוי החינמי. נשאר רק להגדיר GEMINI_API_KEY ב־Firebase Secret Manager." : "Gemini free-tier defaults saved. The remaining step is setting GEMINI_API_KEY in Firebase Secret Manager.",
            )}>{he ? "הגדרות Gemini לניסוי חינמי" : "Use Gemini free defaults"}</button>
            <button type="button" className="secondary-action" disabled={busy || !actorId || entries.length === 0 || config.knowledgeMode === "FIRESTORE"} onClick={() => void run(
              () => requestKnowledgeVectorSync(getDb(), restaurant.id, actorId),
              he ? "בקשת סנכרון Vector RAG נשלחה. הסטטוס יתעדכן כאן." : "Vector RAG sync requested. Status will update here.",
            )}>{he ? "Sync OpenAI Vector RAG" : "Sync OpenAI Vector RAG"}</button>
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
                  sourceLabel: String(data.get("sourceLabel") ?? "Restaurant knowledge base"),
                });
                form.reset();
              }, he ? "פריט הידע נוסף." : "Knowledge entry added.");
            }}
          >
            <h3>{he ? "הוספת ידע" : "Add knowledge"}</h3>
            <label className="field"><span>{he ? "סוג" : "Kind"}</span><select name="kind">{(["FAQ", "POLICY", "DISH_STORY", "SERVICE_GUIDE", "GENERAL"] as KnowledgeKind[]).map((kind) => <option value={kind} key={kind}>{kindLabel(kind, he)}</option>)}</select></label>
            <label className="field"><span>{he ? "סניף (ריק = כל המסעדה)" : "Branch (empty = restaurant-wide)"}</span><select name="branchId" defaultValue=""><option value="">{he ? "כל הסניפים" : "All branches"}</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
            <label className="field"><span>{he ? "שפה" : "Language"}</span><input name="language" defaultValue={restaurant.defaultLanguage} /></label>
            <label className="field"><span>{he ? "כותרת" : "Title"}</span><input name="title" maxLength={180} required /></label>
            <label className="field"><span>{he ? "תוכן" : "Content"}</span><textarea name="content" rows={5} maxLength={8000} required /></label>
            <label className="field"><span>{he ? "תגיות (פסיקים)" : "Tags (comma separated)"}</span><input name="tags" /></label>
            <label className="field"><span>{he ? "מקור / בעל ידע" : "Source / owner"}</span><input name="sourceLabel" defaultValue="Restaurant knowledge base" maxLength={160} /></label>
            <button type="submit" className="primary-action" disabled={busy}>{he ? "הוספה" : "Add entry"}</button>
          </form>

          <div className="knowledge-entry-list">
            {entries.length === 0 ? <div className="conversation-placeholder compact">{he ? "עדיין אין פריטי Knowledge Base." : "No Knowledge Base entries yet."}</div> : entries.map((entry) => (
              <article className={`resource-card knowledge-entry ${entry.active ? "" : "is-disabled"}`} key={entry.id}>
                <div>
                  <div className="knowledge-entry-meta"><span>{kindLabel(entry.kind, he)}</span><span>{entry.language}</span><span>{entry.branchId ? branches.find((branch) => branch.id === entry.branchId)?.name ?? entry.branchId : (he ? "כל הסניפים" : "All branches")}</span><span>ADVISORY</span></div>
                  <strong>{entry.title}</strong>
                  <p>{entry.content}</p>
                  {entry.tags.length ? <small>{entry.tags.join(" · ")}</small> : null}
                </div>
                <div className="reply-actions">
                  <button type="button" className="secondary-action" disabled={busy} onClick={() => void run(() => updateRestaurantKnowledgeEntry(getDb(), entry.id, { active: !entry.active }), entry.active ? (he ? "פריט הידע כובה." : "Knowledge entry disabled.") : (he ? "פריט הידע הופעל." : "Knowledge entry enabled."))}>{entry.active ? (he ? "כיבוי" : "Disable") : (he ? "הפעלה" : "Enable")}</button>
                  <button
                    type="button"
                    className="secondary-action"
                    disabled={busy}
                    onClick={() => {
                      const confirmed = window.confirm(
                        he
                          ? `למחוק את "${entry.title}" מה־Knowledge Base לצמיתות?`
                          : `Permanently delete "${entry.title}" from the Knowledge Base?`,
                      );
                      if (!confirmed) return;
                      void run(
                        () => deleteRestaurantKnowledgeEntry(getDb(), entry.id),
                        he ? "פריט הידע נמחק." : "Knowledge entry deleted.",
                      );
                    }}
                  >{he ? "מחיקה" : "Delete"}</button>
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
              setError(he ? "בחרי קובץ Markdown לייבוא." : "Select a Markdown file to import.");
              return;
            }
            void run(async () => {
              const markdown = await file.text();
              const sections = parseMarkdownKnowledge(markdown);
              if (!sections.length) {
                throw new Error(he ? "לא נמצאו מקטעים בקובץ." : "No importable sections found in markdown file.");
              }
              const baseKind = String(data.get("kind") ?? "GENERAL") as KnowledgeKind;
              const baseLanguage = String(data.get("language") ?? restaurant.defaultLanguage);
              const baseBranchId = String(data.get("branchId") ?? "") || null;
              const baseSourceLabel = String(data.get("sourceLabel") ?? "Markdown import");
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
            }, he ? "קובץ ה-Markdown יובא ל-KB." : "Markdown file imported into KB.");
          }}
        >
          <h3>{he ? "ייבוא Knowledge מקובץ MD" : "Import Knowledge from Markdown"}</h3>
          <label className="field">
            <span>{he ? "קובץ Markdown" : "Markdown file"}</span>
            <input name="markdownFile" type="file" accept=".md,text/markdown" required />
          </label>
          <label className="field">
            <span>{he ? "סוג ברירת מחדל" : "Default kind"}</span>
            <select name="kind" defaultValue="GENERAL">
              {(["FAQ", "POLICY", "DISH_STORY", "SERVICE_GUIDE", "GENERAL"] as KnowledgeKind[]).map((kind) => (
                <option value={kind} key={kind}>{kindLabel(kind, he)}</option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{he ? "סניף (ריק = כל המסעדה)" : "Branch (empty = restaurant-wide)"}</span>
            <select name="branchId" defaultValue="">
              <option value="">{he ? "כל הסניפים" : "All branches"}</option>
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
          <label className="field"><span>{he ? "שפה" : "Language"}</span><input name="language" defaultValue={restaurant.defaultLanguage} /></label>
          <label className="field"><span>{he ? "תגיות (פסיקים)" : "Tags (comma separated)"}</span><input name="tags" placeholder="menu, policy, allergens" /></label>
          <label className="field"><span>{he ? "מקור / בעל ידע" : "Source / owner"}</span><input name="sourceLabel" defaultValue="Markdown import" maxLength={160} /></label>
          <p className="muted-copy">
            {he
              ? "המייבא מחלק את הקובץ למקטעים לפי כותרות ##. כל מקטע נשמר כפריט KB נפרד."
              : "The importer splits the file by ## headings. Each section becomes a separate KB entry."}
          </p>
          <button type="submit" className="primary-action" disabled={busy}>{he ? "ייבוא מקובץ" : "Import markdown"}</button>
        </form>
      )}
    </section>
  );
}
