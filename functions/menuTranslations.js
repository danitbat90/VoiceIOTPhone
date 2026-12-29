import { FieldValue } from "firebase-admin/firestore";
import { translateText } from "./providers/translation/index.js";
import { staffProfileFor } from "./staffMemberships.js";

export const MENU_CACHE_LANGUAGES = ["he", "en", "ru", "ar", "es", "fr"];
export const MENU_TRANSLATION_TARGETS = ["en", "ru", "ar", "es", "fr"];
const NAME_MAX = 160;
const DESCRIPTION_MAX = 2000;

export class MenuTranslationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "MenuTranslationError";
    this.code = code;
  }
}

function fail(code, message) {
  throw new MenuTranslationError(code, message);
}

function languageCode(value) {
  return String(value ?? "").trim().toLowerCase().split(/[-_]/)[0] ?? "";
}

function cleanText(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

export function hebrewCache(text, max = NAME_MAX) {
  const hebrew = cleanText(text, max);
  return hebrew ? { he: hebrew } : {};
}

export function serveCachedText(canonical, localized, language, options = {}) {
  const hebrew = cleanText(canonical, DESCRIPTION_MAX);
  const code = languageCode(language);
  if (!code || code === "he") return hebrew;
  if (options.status && options.status !== "READY") return hebrew;
  if (options.source && cleanText(options.source, DESCRIPTION_MAX) !== hebrew) return hebrew;
  const cached = localized && typeof localized === "object" && !Array.isArray(localized)
    ? cleanText(localized[code], DESCRIPTION_MAX)
    : "";
  return cached || hebrew;
}

async function requireMenuOwner(db, uid, restaurantId) {
  if (!uid) fail("unauthenticated", "Sign in is required.");
  if (!restaurantId) fail("invalid-argument", "restaurantId is required.");
  const snap = await db.collection("users").doc(uid).get();
  const profile = snap.exists ? staffProfileFor(snap.data(), restaurantId) : null;
  if (!profile || profile.active !== true) fail("permission-denied", "Only a restaurant owner can cache menu translations.");
  if (profile.role === "PLATFORM_ADMIN") return profile;
  if (profile.role === "RESTAURANT_OWNER" && Array.isArray(profile.restaurantIds) && profile.restaurantIds.includes(restaurantId)) {
    return profile;
  }
  fail("permission-denied", "Only a restaurant owner can cache menu translations.");
}

async function translationConfig(db, restaurantId) {
  const [restaurantSnap, configSnap] = await Promise.all([
    db.collection("restaurants").doc(restaurantId).get(),
    db.collection("restaurantAiConfigs").doc(restaurantId).get(),
  ]);
  if (!restaurantSnap.exists) fail("not-found", "Restaurant was not found.");
  const config = configSnap.exists ? configSnap.data() : {};
  return {
    translationProvider: String(config.translationProvider ?? "GEMINI"),
    translationModel: String(config.translationModel ?? "gemini-3.5-flash-lite"),
  };
}

async function translateOne(text, targetLanguage, config, secrets, translate) {
  const source = cleanText(text, DESCRIPTION_MAX);
  if (!source) return "";
  const result = await translate(config, secrets, {
    text: source,
    sourceLanguage: "he",
    targetLanguage,
  });
  const translated = cleanText(result?.translatedText, DESCRIPTION_MAX);
  if (!translated) throw new Error(`Translation into ${targetLanguage} was empty.`);
  return translated;
}

async function translateField(text, config, secrets, translate, max, existing = {}) {
  const hebrew = cleanText(text, max);
  const localized = hebrewCache(hebrew, max);
  if (!hebrew) return localized;
  for (const language of MENU_TRANSLATION_TARGETS) {
    localized[language] = cleanText(existing?.[language], max)
      || cleanText(await translateOne(hebrew, language, config, secrets, translate), max);
  }
  return localized;
}

function translationSecrets(secrets = {}) {
  return {
    openAiApiKey: String(secrets.openAiApiKey ?? process.env.OPENAI_API_KEY ?? "").trim(),
    geminiApiKey: String(secrets.geminiApiKey ?? process.env.GEMINI_API_KEY ?? "").trim(),
  };
}

async function markTranslationError(ref, patch, error) {
  const message = String(error instanceof Error ? error.message : error).slice(0, 500);
  await ref.set({
    ...patch,
    translationStatus: "ERROR",
    translationError: message,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  fail("failed-precondition", `Menu translation failed. Hebrew was kept. ${message}`);
}

export async function cacheMenuCatalogTranslations(db, uid, data, deps = {}) {
  const restaurantId = String(data?.restaurantId ?? "").trim();
  const kind = String(data?.kind ?? "").trim();
  const id = String(data?.id ?? "").trim();
  if (!["category", "dish", "option"].includes(kind) || !id) {
    fail("invalid-argument", "kind and id are required.");
  }
  await requireMenuOwner(db, uid, restaurantId);
  const translate = deps.translateText ?? translateText;
  const secrets = translationSecrets(deps.secrets);
  const config = await translationConfig(db, restaurantId);
  function cached(row, field, source, text, max) {
    if (!data.missingOnly || (row[source] != null && cleanText(row[source], max) !== text)) return {};
    return row[field];
  }
  function preserveOnFailure(error) {
    if (data.missingOnly) fail("failed-precondition", "Could not complete menu translations. Existing translations were kept.");
    if (error instanceof MenuTranslationError) throw error;
  }

  if (kind === "category") {
    const ref = db.collection("menuCategories").doc(id);
    const snap = await ref.get();
    if (!snap.exists || snap.data().restaurantId !== restaurantId) fail("not-found", "Category was not found.");
    const name = cleanText(snap.data().name, NAME_MAX);
    try {
      const localizedNames = await translateField(name, config, secrets, translate, NAME_MAX,
        cached(snap.data(), "localizedNames", "translationSourceName", name, NAME_MAX));
      await ref.set({
        localizedNames,
        translationSourceName: name,
        translationStatus: "READY",
        translationError: null,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return { ok: true, kind, id, localizedNames };
    } catch (error) {
      preserveOnFailure(error);
      await markTranslationError(ref, {
        localizedNames: hebrewCache(name),
        translationSourceName: name,
      }, error);
    }
  }

  if (kind === "dish") {
    const ref = db.collection("menuItems").doc(id);
    const snap = await ref.get();
    if (!snap.exists || snap.data().restaurantId !== restaurantId) fail("not-found", "Dish was not found.");
    const name = cleanText(snap.data().name, NAME_MAX);
    const description = cleanText(snap.data().description, DESCRIPTION_MAX);
    try {
      const localizedNames = await translateField(name, config, secrets, translate, NAME_MAX,
        cached(snap.data(), "localizedNames", "translationSourceName", name, NAME_MAX));
      const localizedDescriptions = await translateField(description, config, secrets, translate, DESCRIPTION_MAX,
        cached(snap.data(), "localizedDescriptions", "translationSourceDescription", description, DESCRIPTION_MAX));
      await ref.set({
        localizedNames,
        localizedDescriptions,
        translationSourceName: name,
        translationSourceDescription: description,
        translationStatus: "READY",
        translationError: null,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return { ok: true, kind, id, localizedNames, localizedDescriptions };
    } catch (error) {
      preserveOnFailure(error);
      await markTranslationError(ref, {
        localizedNames: hebrewCache(name),
        localizedDescriptions: hebrewCache(description, DESCRIPTION_MAX),
        translationSourceName: name,
        translationSourceDescription: description,
      }, error);
    }
  }

  const ref = db.collection("modifierGroups").doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data().restaurantId !== restaurantId) fail("not-found", "Option group was not found.");
  const group = snap.data();
  const name = cleanText(group.name, NAME_MAX);
  const options = Array.isArray(group.options) ? group.options : [];
  try {
    const localizedNames = await translateField(name, config, secrets, translate, NAME_MAX,
      cached(group, "localizedNames", "translationSourceName", name, NAME_MAX));
    const translatedOptions = [];
    for (const option of options) {
      const optionName = cleanText(option?.name, NAME_MAX);
      translatedOptions.push({
        ...option,
        name: optionName,
        localizedNames: await translateField(optionName, config, secrets, translate, NAME_MAX,
          data.missingOnly ? option.localizedNames : undefined),
      });
    }
    await ref.set({
      localizedNames,
      options: translatedOptions,
      translationSourceName: name,
      translationStatus: "READY",
      translationError: null,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { ok: true, kind, id, localizedNames };
  } catch (error) {
    preserveOnFailure(error);
    await markTranslationError(ref, {
      localizedNames: hebrewCache(name),
      translationSourceName: name,
      options: options.map((option) => ({
        ...option,
        name: cleanText(option?.name, NAME_MAX),
        localizedNames: hebrewCache(option?.name),
      })),
    }, error);
  }
}

async function guestMenuLanguage(db, auth, data) {
  const requested = languageCode(data?.language);
  if (MENU_CACHE_LANGUAGES.includes(requested)) return requested;
  const sessionId = String(data?.sessionId ?? "").trim();
  const uid = String(auth?.uid ?? "").trim();
  if (sessionId && uid) {
    const participant = await db.collection("tableSessions").doc(sessionId).collection("participants").doc(uid).get();
    const stored = languageCode(participant.data()?.language);
    if (MENU_CACHE_LANGUAGES.includes(stored)) return stored;
  }
  return "he";
}

async function readDocs(db, collectionName, ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  const snaps = await Promise.all(unique.map((id) => db.collection(collectionName).doc(id).get()));
  return new Map(snaps.filter((snap) => snap.exists).map((snap) => [snap.id, snap.data()]));
}

function validLocalizedNames(canonical, names, stored) {
  if (stored.translationStatus && stored.translationStatus !== "READY") return {};
  if (stored.translationSourceName != null && cleanText(stored.translationSourceName, NAME_MAX) !== cleanText(canonical, NAME_MAX)) return {};
  if (stored.name != null && cleanText(stored.name, NAME_MAX) !== cleanText(canonical, NAME_MAX)) return {};
  return names && typeof names === "object" && !Array.isArray(names)
    ? Object.fromEntries(Object.entries(names).filter(([key, value]) => MENU_CACHE_LANGUAGES.includes(key) && typeof value === "string" && value.trim()).map(([key, value]) => [key, cleanText(value, NAME_MAX)]))
    : {};
}
export function applyCachedGuestMenu(menu, cache, language) {
  const categories = (menu.categories ?? []).map((category) => {
    const stored = cache.categories.get(category.id) ?? {};
    const localizedNames = validLocalizedNames(category.name, stored.localizedNames ?? category.localizedNames, stored);
    return {
      ...category,
      name: serveCachedText(category.name, localizedNames, language, {
        status: stored.translationStatus,
        source: stored.translationSourceName,
      }),
      localizedNames,
    };
  });
  const items = (menu.items ?? []).map((item) => {
    const stored = cache.items.get(item.id) ?? {};
    const localizedNames = validLocalizedNames(item.name, stored.localizedNames ?? item.localizedNames, stored);
    return {
      ...item,
      name: cleanText(item.name, NAME_MAX),
      localizedNames,
      description: serveCachedText(item.description, stored.localizedDescriptions, language, {
        status: stored.translationStatus,
        source: stored.translationSourceDescription,
      }),
      modifierGroups: (item.modifierGroups ?? []).map((group) => {
        const storedGroup = cache.modifiers.get(group.id) ?? {};
        const storedOptions = new Map((Array.isArray(storedGroup.options) ? storedGroup.options : []).map((option) => [String(option.id ?? ""), option]));
        return {
          ...group,
          name: serveCachedText(group.name, validLocalizedNames(group.name, storedGroup.localizedNames, storedGroup), language, {
            status: storedGroup.translationStatus,
            source: storedGroup.translationSourceName,
          }),
          options: (group.options ?? []).map((option) => {
            const storedOption = storedOptions.get(option.id) ?? {};
            return {
              ...option,
              name: serveCachedText(option.name, validLocalizedNames(option.name, storedOption.localizedNames, storedOption), language, {
                status: storedGroup.translationStatus,
                source: storedOption.name,
              }),
            };
          }),
        };
      }),
    };
  });
  return { ...menu, categories, items };
}

export async function serveCachedGuestMenu(db, auth, data, menu) {
  const language = await guestMenuLanguage(db, auth, data);
  if (language === "he") {
    return applyCachedGuestMenu(menu, {
      categories: new Map(),
      items: new Map(),
      modifiers: new Map(),
    }, "he");
  }
  const categoryIds = (menu.categories ?? []).map((category) => category.id);
  const itemIds = (menu.items ?? []).map((item) => item.id);
  const modifierIds = (menu.items ?? []).flatMap((item) => (item.modifierGroups ?? []).map((group) => group.id));
  const [categories, items, modifiers] = await Promise.all([
    readDocs(db, "menuCategories", categoryIds),
    readDocs(db, "menuItems", itemIds),
    readDocs(db, "modifierGroups", modifierIds),
  ]);
  return applyCachedGuestMenu(menu, { categories, items, modifiers }, language);
}
