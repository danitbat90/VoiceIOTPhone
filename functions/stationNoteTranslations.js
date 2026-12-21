import { detectLanguageFromScript, translateText } from "./providers/translation/index.js";

const LANGUAGES = ["he", "en", "ar"];
const ACTIVE_TASK = new Set(["HELD", "PENDING", "IN_PROGRESS", "READY"]);
const validDocId = (id) => typeof id === "string" && id.length > 0 && id.length <= 200 && !id.includes("/");
const noteOf = (row, field) => typeof row?.[field] === "string" ? row[field].trim().slice(0, 500) : "";
const scoped = (row, session) => row?.restaurantId === session?.restaurantId && row?.branchId === session?.branchId;

/** Use only the bounded operational note, not the cart, identity, or allergy disclosure. */
export async function translateStationNote(text, config, secrets, translate = translateText) {
  const provider = String(config?.translationProvider ?? "").toUpperCase();
  // The owner enables automatic staff translation in restaurantAiConfigs.
  if (config?.autoTranslateForStaff !== true || !["OPENAI", "GEMINI"].includes(provider)) return {};
  if (translate === translateText && !(provider === "OPENAI" ? secrets?.openAiApiKey : secrets?.geminiApiKey)) return {};
  const note = noteOf({ notes: text }, "notes");
  if (!note) return {};
  // Latin script alone cannot distinguish English, French and Spanish.
  const script = detectLanguageFromScript(note);
  const source = script === "en" ? "und" : script || "und";
  const translations = {};
  await Promise.all(LANGUAGES.map(async (targetLanguage) => {
    if (source === targetLanguage) { translations[targetLanguage] = note; return; }
    try {
      const result = await translate(config, secrets, { text: note, sourceLanguage: source, targetLanguage });
      const translated = noteOf({ notes: result?.translatedText }, "notes");
      // Do not label an unchanged response as a translation into another language.
      if (translated && (result.translationNeeded === true || String(result.detectedLanguage ?? "").toLowerCase().split("-")[0] === targetLanguage)) {
        translations[targetLanguage] = translated;
      }
    } catch {
      // Translation is advisory, and cannot hold fulfillment or suppress the original.
    }
  }));
  return translations;
}

/** Firestore event: only changed operational notes are translated. No guest workflow waits on this job. */
export async function handleStationNoteChange(db, before, after, field, deps = {}) {
  if (!after?.exists || !["note", "notes"].includes(field)) return;
  const row = after.data();
  const note = noteOf(row, field);
  if (!note || note === noteOf(before?.data?.(), field) || row.noteTranslationSource === note) return;
  if (field === "notes" ? !ACTIVE_TASK.has(row.status) : row.status !== "PENDING") return;
  if (!validDocId(row.restaurantId) || !validDocId(row.branchId) || !validDocId(row.tableSessionId)) return;
  // An emulator never sends private notes or consumes a real provider key.
  if (!deps.translate && (process.env.FUNCTIONS_EMULATOR === "true" || process.env.FIRESTORE_EMULATOR_HOST
    || String(process.env.GCLOUD_PROJECT ?? "").startsWith("demo-"))) return;
  const sessionRef = db.collection("tableSessions").doc(row.tableSessionId);
  const [visitSnap, configSnap] = await Promise.all([
    sessionRef.get(), db.collection("restaurantAiConfigs").doc(row.restaurantId).get(),
  ]);
  const visit = visitSnap.data();
  if (!visitSnap.exists || visit.status !== "OPEN" || !scoped(row, visit)) return;
  const stored = configSnap.data() ?? {};
  const config = {
    translationProvider: stored.translationProvider ?? "OPENAI",
    translationModel: stored.translationModel,
    autoTranslateForStaff: stored.autoTranslateForStaff,
  };
  const secrets = deps.secrets ?? {
    openAiApiKey: process.env.OPENAI_API_KEY ?? "",
    geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  };
  const translations = await translateStationNote(note, config, secrets, deps.translate);
  await db.runTransaction(async (tx) => {
    const [current, currentVisit] = await Promise.all([tx.get(after.ref), tx.get(sessionRef)]);
    const data = current.data();
    if (!data || !currentVisit.exists || currentVisit.data().status !== "OPEN" || !scoped(data, row)
      || data.tableSessionId !== row.tableSessionId || noteOf(data, field) !== note
      || (field === "notes" ? !ACTIVE_TASK.has(data.status) : data.status !== "PENDING")) return;
    if (data.noteTranslationSource === note) return;
    tx.update(after.ref, { noteTranslationSource: note, noteTranslations: translations });
  });
}
