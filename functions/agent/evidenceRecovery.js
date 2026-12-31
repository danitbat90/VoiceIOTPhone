import { isAdvisoryKnowledgeQuestion, isMenuDiscoveryQuestion, isUndirectedOrderStart, isUndirectedRecommendationRequest, recommendationSearchQuery } from "./menuSearch.js";
import { buildAmbiguousDishDetailResult, buildResolvedDishDetailResult, buildSocialAcknowledgementResult, isBareGreeting, isSocialAcknowledgement, isSocialCheckIn } from "./conversationReference.js";
import {
  buildResolvedOrderCorrectionResult,
  buildResolvedOrderReviewResult,
  buildResolvedOrderSubmitResult,
  isDuplicateQuantityComplaint,
  isKitchenSendRequest,
  isOrderReviewRequest,
} from "./orderReview.js";
import { isPendingOrderSubmit } from "./modifierFollowUp.js";
import { changesOrder, enforceOrderStatusPolicy } from "./orderStatusPolicy.js";
import {
  canonicalMenuListingReply,
  enforceAgentGroundingPolicies,
  isOperationsRequest,
  isRestaurantProfileRequest,
  isSafetyCriticalRequest,
  latestAnchorMessage,
  localizedEmptyMenuDiscoveryResult,
  localizedOpenOrderPromptResult,
  localizedRecommendationPreferenceResult,
  localizedUnavailableFactResult,
} from "./safety.js";

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function guestText(context) {
  return String(latestAnchorMessage(context)?.content ?? context?.turn?.anchorText ?? "").trim();
}

function guestLanguage(context) {
  return String(context?.session?.currentGuestLanguage || context?.session?.language || "he").toLowerCase();
}

function collectEvidenceIds(value, output = new Set()) {
  if (Array.isArray(value)) {
    for (const row of value) collectEvidenceIds(row, output);
    return output;
  }
  if (!value || typeof value !== "object") return output;
  for (const [key, child] of Object.entries(value)) {
    if (key === "evidenceId" && typeof child === "string" && child) output.add(child);
    else collectEvidenceIds(child, output);
  }
  return output;
}

function wrapEnforced(context, drafted, runtime, intervention) {
  if (!drafted) return null;
  const enforced = enforceAgentGroundingPolicies(context, drafted, runtime);
  return { ...enforced, _safetyIntervention: intervention };
}

function groundedReply(reply, intent, evidenceIds) {
  return {
    reply,
    intent,
    requiresClarification: false,
    requiresHumanReview: false,
    groundingStatus: "GROUNDED",
    evidenceIds,
    actions: [{ type: "NOOP" }],
    summaryPatch: {},
  };
}

const WEEK_DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

function timeParts(now, timezone) {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone || "UTC", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now);
    const read = (type) => parts.find((part) => part.type === type)?.value ?? "";
    return { day: read("weekday").toLowerCase(), minutes: Number(read("hour")) * 60 + Number(read("minute")) };
  } catch {
    return { day: WEEK_DAYS[now.getUTCDay()], minutes: now.getUTCHours() * 60 + now.getUTCMinutes() };
  }
}

function clockMinutes(value) {
  const match = String(value ?? "").match(/^(\d{1,2}):(\d{2})$/u);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 ? hour * 60 + minute : null;
}

export function operatingHoursState(weeklyHours, timezone, now = new Date()) {
  const schedule = weeklyHours && typeof weeklyHours === "object" ? weeklyHours : {};
  const configured = WEEK_DAYS.some((day) => asArray(schedule[day]).length > 0);
  if (!configured) return { configured: false, openNow: null, day: timeParts(now, timezone).day };
  const current = timeParts(now, timezone);
  const index = WEEK_DAYS.indexOf(current.day);
  const previousDay = WEEK_DAYS[(index + 6) % 7];
  const inWindow = (window, fromPrevious = false) => {
    const open = clockMinutes(window?.open);
    const close = clockMinutes(window?.close);
    if (open === null || close === null) return false;
    if (open === close) return true;
    if (fromPrevious) return close < open && current.minutes < close;
    return close > open
      ? current.minutes >= open && current.minutes < close
      : current.minutes >= open;
  };
  return {
    configured: true,
    openNow: asArray(schedule[current.day]).some((window) => inWindow(window))
      || asArray(schedule[previousDay]).some((window) => inWindow(window, true)),
    day: current.day,
  };
}

const guestFacts = {
  ar: {
    open: "يمكنك الطلب الآن.", closed: "لا نستقبل طلبات جديدة الآن.",
    wait: minutes => `وقت الانتظار المتوقع حوالي ${minutes} دقيقة.`,
    kitchen: "حالة المطبخ", hours: "ساعات الخدمة", missing: "لم تُحدد ساعات الخدمة الأسبوعية.",
    days: "الأحد الاثنين الثلاثاء الأربعاء الخميس الجمعة السبت", off: "مغلق",
    statuses: { OPEN: "مفتوح", BUSY: "مشغول", PAUSED: "متوقف مؤقتًا", CLOSED: "مغلق" },
    cuisine: "المطبخ", profile: "هذه هي معلومات المطعم المؤكدة المتاحة لدي.",
  },
  es: {
    open: "Puedes pedir ahora.", closed: "Ahora no se aceptan pedidos nuevos.",
    wait: minutes => `La espera estimada es de unos ${minutes} minutos.`,
    kitchen: "Estado de la cocina", hours: "Horario de servicio", missing: "No se ha definido el horario semanal.",
    days: "Dom Lun Mar Mié Jue Vie Sáb", off: "cerrado",
    statuses: { OPEN: "abierta", BUSY: "ocupada", PAUSED: "en pausa", CLOSED: "cerrada" },
    cuisine: "Cocina", profile: "Estos son los datos confirmados del restaurante.",
  },
  fr: {
    open: "Vous pouvez commander maintenant.", closed: "Les nouvelles commandes sont suspendues pour le moment.",
    wait: minutes => `L’attente estimée est d’environ ${minutes} minutes.`,
    kitchen: "État de la cuisine", hours: "Horaires de service", missing: "Les horaires hebdomadaires ne sont pas définis.",
    days: "Dim Lun Mar Mer Jeu Ven Sam", off: "fermé",
    statuses: { OPEN: "ouverte", BUSY: "occupée", PAUSED: "en pause", CLOSED: "fermée" },
    cuisine: "Cuisine", profile: "Voici les informations confirmées sur le restaurant.",
  },
};

function hoursSummary(weeklyHours, language) {
  const copy = guestFacts[language.slice(0, 2)];
  const labels = language.startsWith("he")
    ? { sun: "א׳", mon: "ב׳", tue: "ג׳", wed: "ד׳", thu: "ה׳", fri: "ו׳", sat: "ש׳" }
    : language.startsWith("ru")
      ? { sun: "Вс", mon: "Пн", tue: "Вт", wed: "Ср", thu: "Чт", fri: "Пт", sat: "Сб" }
      : { sun: "Sun", mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat" };
  return WEEK_DAYS.map((day) => {
    const windows = asArray(weeklyHours?.[day])
      .filter((window) => clockMinutes(window?.open) !== null && clockMinutes(window?.close) !== null)
      .map((window) => `${window.open}–${window.close}`);
    const closed = copy?.off ?? (language.startsWith("he") ? "סגור" : language.startsWith("ru") ? "закрыто" : "closed");
    return `${copy?.days.split(" ")[WEEK_DAYS.indexOf(day)] ?? labels[day]}: ${windows.length ? windows.join(", ") : closed}`;
  }).join("; ");
}

export function buildOperationsResult(context, payload, now = new Date()) {
  const evidenceId = String(payload?.evidenceId ?? "operations:current");
  const language = guestLanguage(context);
  const kitchen = String(payload?.branch?.kitchenStatus ?? "").toUpperCase();
  const wait = Number(payload?.branch?.estimatedWaitMinutes);
  const hours = operatingHoursState(payload?.branch?.weeklyHours, payload?.branch?.timezone, now);
  const operational = payload?.restaurant?.active !== false
    && payload?.restaurant?.orderingEnabled !== false
    && payload?.branch?.orderingEnabled !== false
    && payload?.branch?.active !== false
    && payload?.table?.active !== false
    && !["PAUSED", "CLOSED"].includes(kitchen);
  const open = operational && hours.openNow !== false;
  const copy = guestFacts[language.slice(0, 2)];
  if (copy) {
    const asksHours = /horario|hora|abre|cierra|ouvert|ferme|heure|ساعات|يفتح|يغلق|مفتوح/u.test(guestText(context).toLowerCase());
    const reply = [
      open ? copy.open : copy.closed,
      copy.statuses[kitchen] && `${copy.kitchen}: ${copy.statuses[kitchen]}.`,
      Number.isFinite(wait) && copy.wait(wait),
      asksHours && (hours.configured ? `${copy.hours}: ${hoursSummary(payload.branch.weeklyHours, language)}.` : copy.missing),
    ].filter(Boolean).join(" ");
    return groundedReply(reply, "OTHER", [evidenceId]);
  }
  const waitText = Number.isFinite(wait)
    ? (language.startsWith("he") ? `זמן ההמתנה המשוער הוא כ-${wait} דקות.` : language.startsWith("ru") ? `Примерное ожидание — около ${wait} минут.` : `The estimated wait is about ${wait} minutes.`)
    : "";
  const kitchenText = kitchen
    ? (language.startsWith("he") ? `סטטוס המטבח: ${kitchen}.` : language.startsWith("ru") ? `Статус кухни: ${kitchen}.` : `Kitchen status: ${kitchen}.`)
    : "";
  const openText = language.startsWith("he")
    ? (open ? "אפשר להזמין עכשיו." : "כרגע אי אפשר לפתוח הזמנה חדשה.")
    : language.startsWith("ru")
      ? (open ? "Сейчас можно сделать заказ." : "Сейчас новый заказ принять нельзя.")
      : (open ? "Ordering is open right now." : "New orders are not being accepted right now.");
  const asksHours = /(?:hours|open|close|פתוח|פתיחה|נסגר|שעות|откры|закры|часы)/u.test(guestText(context).toLowerCase());
  const hoursText = asksHours
    ? (hours.configured
      ? `${language.startsWith("he") ? "שעות השירות" : language.startsWith("ru") ? "Часы работы" : "Service hours"}: ${hoursSummary(payload?.branch?.weeklyHours, language)}.`
      : (language.startsWith("he")
        ? "לא הוגדרו שעות שירות שבועיות; סטטוס התפעול הידני הוא המקור הקובע כרגע."
        : language.startsWith("ru")
          ? "Недельные часы работы не настроены; сейчас действует ручной операционный статус."
          : "Weekly service hours are not configured; the manual operational status is currently authoritative."))
    : "";
  const reply = [openText, kitchenText, waitText, hoursText].filter(Boolean).join(" ");
  return groundedReply(reply, "OTHER", [evidenceId]);
}

export function buildProfileResult(context, payload) {
  const evidenceId = String(payload?.evidenceId ?? "restaurant:profile");
  const language = guestLanguage(context);
  const restaurant = payload?.restaurant && typeof payload.restaurant === "object" ? payload.restaurant : {};
  const name = String(restaurant.name || context?.restaurant?.name || "").trim();
  const concept = String(restaurant.conceptDescription || context?.restaurant?.conceptDescription || "").trim();
  const cuisine = asArray(restaurant.cuisineTypes || context?.restaurant?.cuisineTypes).filter(Boolean).join(", ");
  const copy = guestFacts[language.slice(0, 2)];
  if (copy) {
    const reply = [name && `${name}.`, concept, cuisine && `${copy.cuisine}: ${cuisine}.`].filter(Boolean).join(" ");
    return groundedReply(reply || copy.profile, "OTHER", [evidenceId]);
  }
  if (language.startsWith("he")) {
    return groundedReply(
      [name && `${name}.`, concept, cuisine && `מטבח: ${cuisine}.`].filter(Boolean).join(" ") || "אלה פרטי המסעדה המאומתים שיש לי כרגע.",
      "OTHER",
      [evidenceId],
    );
  }
  if (language.startsWith("ru")) {
    return groundedReply(
      [name && `${name}.`, concept, cuisine && `Кухня: ${cuisine}.`].filter(Boolean).join(" ") || "Это подтверждённые сведения о ресторане.",
      "OTHER",
      [evidenceId],
    );
  }
  return groundedReply(
    [name && `${name}.`, concept, cuisine && `Cuisine: ${cuisine}.`].filter(Boolean).join(" ") || "These are the verified restaurant details I have.",
    "OTHER",
    [evidenceId],
  );
}

function stripKnowledgeMeta(text) {
  return String(text ?? "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/(kb testing|hospitality color|not a priced|must never|never invent|canonical menu|use this story only|for kb testing|order draft by itself|this is hospitality)/i.test(line))
    .join(" ");
}

function preferGuestLanguageSnippet(content, language) {
  const cleaned = stripKnowledgeMeta(content).replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const parts = cleaned
    .split(/(?<=[.!?؟])\s+|\/\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 8);
  if (!parts.length) return cleaned.length > 420 ? `${cleaned.slice(0, 417)}…` : cleaned;

  const hebrewParts = parts.filter((part) => /[\u0590-\u05FF]/.test(part));
  const latinParts = parts.filter((part) => /[A-Za-z]/.test(part) && !/[\u0590-\u05FF]/.test(part));
  const chosen = language.startsWith("he")
    ? (hebrewParts.length ? hebrewParts : latinParts)
    : language.startsWith("ru")
      ? (parts.filter((part) => /[А-Яа-яЁё]/.test(part)).length
        ? parts.filter((part) => /[А-Яа-яЁё]/.test(part))
        : latinParts)
      : (latinParts.length ? latinParts : hebrewParts);
  const snippet = (chosen.length ? chosen : parts).slice(0, 3).join(" ").trim();
  return snippet.length > 420 ? `${snippet.slice(0, 417)}…` : snippet;
}

function buildKnowledgeResult(context, fetched) {
  const hits = fetched
    .flatMap((row) => asArray(row?.results))
    .filter((row) => row && (String(row.evidenceId ?? "").startsWith("kb:") || String(row.source ?? "") === "FIRESTORE_KB" || String(row.source ?? "") === "OPENAI_VECTOR"))
    .sort((a, b) => Number(b.score ?? 0) - Number(a.score ?? 0));
  if (!hits.length) return null;
  const top = hits[0];
  const language = guestLanguage(context);
  const reply = preferGuestLanguageSnippet(String(top.content ?? ""), language);
  if (!reply) return null;
  return groundedReply(reply, "OTHER", hits.map((hit) => String(hit.evidenceId)).filter(Boolean).slice(0, 8));
}

function retrievalPlan(context, code, result, text) {
  const focusId = String(context?.session?.conversationFocus?.primaryMenuItemId ?? "").trim();
  const actionItemId = asArray(result?.actions).find((action) => action?.menuItemId)?.menuItemId;
  const menuItemId = String(actionItemId || focusId || "").trim();

  // Broad recommendation asks need a preference first, not a noisy menu dump.
  // Signature / best-dish phrasing is advisory knowledge and must not fall through here.
  if (isUndirectedRecommendationRequest(text) && !isAdvisoryKnowledgeQuestion(text)) return [];

  if (isAdvisoryKnowledgeQuestion(text) || code === "KNOWLEDGE_EVIDENCE_REQUIRED") {
    return [{ name: "search_knowledge", args: { query: text, kind: null, language: null, maxResults: 5 } }];
  }

  if (
    code === "ORDER_EVIDENCE_REQUIRED"
    || isOrderReviewRequest(text)
    || isKitchenSendRequest(text)
    || isDuplicateQuantityComplaint(text)
    || isPendingOrderSubmit(context, text)
  ) {
    return [{ name: "get_order_draft", args: {} }];
  }
  if (code === "OPERATIONS_EVIDENCE_REQUIRED" || isOperationsRequest(text)) {
    return [{ name: "get_restaurant_operations", args: {} }];
  }
  if (code === "RESTAURANT_PROFILE_EVIDENCE_REQUIRED" || isRestaurantProfileRequest(text)) {
    return [{ name: "get_restaurant_profile", args: {} }];
  }
  if (["MENU_DETAIL_EVIDENCE_REQUIRED", "ADD_ITEM_DETAIL_EVIDENCE_REQUIRED"].includes(code) && menuItemId) {
    return [{ name: "get_menu_item", args: { menuItemId } }];
  }
  if (code === "MENU_EVIDENCE_REQUIRED" || isMenuDiscoveryQuestion(text) || code === "RETRIEVAL_REQUIRED") {
    return [{ name: "search_menu", args: { query: recommendationSearchQuery(text), maxResults: 8 } }];
  }
  if (code === "CANONICAL_EVIDENCE_REQUIRED") {
    if (["ORDER_REVIEW", "CONFIRM_ORDER", "CHANGE_ITEM", "REMOVE_ITEM"].includes(result?.intent)) {
      return [{ name: "get_order_draft", args: {} }];
    }
    if (["MENU_QUESTION", "RECOMMENDATION", "ADD_ITEM"].includes(result?.intent)) {
      return menuItemId
        ? [{ name: "get_menu_item", args: { menuItemId } }]
        : [{ name: "search_menu", args: { query: recommendationSearchQuery(text), maxResults: 8 } }];
    }
  }
  if (code === "MISSING_EVIDENCE") {
    if (isSocialAcknowledgement(text) || isBareGreeting(text) || isSocialCheckIn(text)) return [];
    if (isOrderReviewRequest(text)) return [{ name: "get_order_draft", args: {} }];
    if (isAdvisoryKnowledgeQuestion(text)) {
      return [{ name: "search_knowledge", args: { query: text, kind: null, language: null, maxResults: 5 } }];
    }
    if (isMenuDiscoveryQuestion(text) || result?.intent === "RECOMMENDATION") {
      return [{ name: "search_menu", args: { query: recommendationSearchQuery(text), maxResults: 8 } }];
    }
  }
  return [];
}

export function completePrefetchedCanonicalIfReady(context, prefetch, runtime) {
  if (!prefetch || !runtime) return null;
  if (prefetch.kind === "CONVERSATION_REFERENCE_RESOLVED" && prefetch.detail === true) {
    return wrapEnforced(context, buildResolvedDishDetailResult(context, prefetch), runtime, "SERVER_RESOLVED_DISH_DETAIL");
  }
  if (prefetch.kind === "CONVERSATION_REFERENCE_AMBIGUOUS" && prefetch.detail === true) {
    return wrapEnforced(context, buildAmbiguousDishDetailResult(context, prefetch), runtime, "SERVER_RESOLVED_DISH_DETAIL");
  }
  if (prefetch.kind === "ORDER_DRAFT_PREFETCHED") {
    const drafted = buildResolvedOrderCorrectionResult(context, prefetch)
      || buildResolvedOrderSubmitResult(context, prefetch, { pendingSubmit: isPendingOrderSubmit(context, guestText(context)) })
      || buildResolvedOrderReviewResult(context, prefetch);
    const guest = guestText(context);
    const intervention = drafted?.actions?.some((action) => action.type === "CONFIRM_ORDER")
      ? "SERVER_RESOLVED_ORDER_SUBMIT"
      : drafted?.actions?.some((action) => action.type === "REQUEST_ORDER_CONFIRMATION")
        && (isKitchenSendRequest(guest) || isPendingOrderSubmit(context, guest))
        ? "SERVER_RESOLVED_ORDER_SUBMIT"
        : drafted?.intent === "REMOVE_ITEM" || drafted?.intent === "CHANGE_ITEM"
          ? "SERVER_RESOLVED_ORDER_CORRECTION"
          : "SERVER_RESOLVED_ORDER_REVIEW";
    return wrapEnforced(context, drafted, runtime, intervention);
  }
  if (prefetch.kind === "OPERATIONS_PREFETCHED") {
    return wrapEnforced(context, buildOperationsResult(context, prefetch), runtime, "SERVER_RESOLVED_OPERATIONS");
  }
  if (prefetch.kind === "RESTAURANT_PROFILE_PREFETCHED") {
    return wrapEnforced(context, buildProfileResult(context, prefetch), runtime, "SERVER_RESOLVED_PROFILE");
  }
  if (prefetch.kind === "KNOWLEDGE_PREFETCHED") {
    const drafted = buildKnowledgeResult(context, [prefetch]);
    return wrapEnforced(context, drafted, runtime, "SERVER_RESOLVED_KNOWLEDGE");
  }
  if (prefetch.kind === "MENU_DISCOVERY_PREFETCHED" || (asArray(prefetch?.results).length && isMenuDiscoveryQuestion(guestText(context)))) {
    const text = guestText(context);
    const evidenceIds = [...collectEvidenceIds(prefetch)];
    const listing = evidenceIds.length
      ? canonicalMenuListingReply(context, runtime.internalEvidence(evidenceIds), text)
      : null;
    if (listing) {
      return wrapEnforced(context, groundedReply(listing, "MENU_QUESTION", evidenceIds), runtime, "SERVER_RESOLVED_MENU_LISTING");
    }
    // Preference / browse lane with zero verified hits — stay local, do not burn Gemini.
    if (prefetch.kind === "MENU_DISCOVERY_PREFETCHED" || isMenuDiscoveryQuestion(text)) {
      return {
        ...localizedEmptyMenuDiscoveryResult(context, "Prefetched menu discovery returned no verified matches."),
        _safetyIntervention: "SERVER_RESOLVED_MENU_EMPTY",
      };
    }
  }
  return null;
}

export function completeRecommendationPreferenceIfReady(context) {
  const text = guestText(context);
  // Signature / best-dish / FAQ phrasing belongs to KB, even if the guest said "recommend".
  if (isAdvisoryKnowledgeQuestion(text)) return null;
  if (!isUndirectedRecommendationRequest(text)) return null;
  return localizedRecommendationPreferenceResult(context, "Guest asked for a recommendation without a food direction.");
}

export function completeOpenOrderPromptIfReady(context) {
  const text = guestText(context);
  if (!isUndirectedOrderStart(text)) return null;
  return localizedOpenOrderPromptResult(context, "Guest wants to start ordering without naming a dish.");
}

/**
 * Local conversational replies that must not depend on Gemini.
 * Used both as a proactive short-circuit and when the provider times out.
 */
export function resolveConversationalFallback(context, reason = "Conversational fallback.") {
  const social = buildSocialAcknowledgementResult(context);
  if (social) {
    return {
      ...social,
      _safetyIntervention: "SERVER_RESOLVED_SOCIAL_ACK",
      _transientFailureReason: String(reason).slice(0, 500),
    };
  }
  const openOrder = completeOpenOrderPromptIfReady(context);
  if (openOrder) {
    return {
      ...openOrder,
      _transientFailureReason: String(reason).slice(0, 500),
    };
  }
  const recommendation = completeRecommendationPreferenceIfReady(context);
  if (recommendation) {
    return {
      ...recommendation,
      _transientFailureReason: String(reason).slice(0, 500),
    };
  }
  return null;
}

/**
 * Last line of defense: if the model answered without tools, fetch the missing
 * canonical source and answer from it. Recoverable grounding failures must not
 * fall through to the generic fail-closed guest line.
 */
export async function recoverFromGroundingError(context, runtime, error, result = null) {
  const code = String(error?.code ?? "");
  const text = guestText(context);

  if (isSafetyCriticalRequest(text)) return null;

  // Backfilled cart or menu evidence can never support a preparation-status claim.
  const statusPolicy = result ? enforceOrderStatusPolicy(context, { ...result, actions: [{ type: "NOOP" }] }, runtime) : null;
  if (statusPolicy && !changesOrder(result)) return statusPolicy;

  const conversational = resolveConversationalFallback(context, `${code || "GROUNDING_FAILED"}: conversational short-circuit.`);
  if (conversational) return conversational;
  // Never force a recommendation preference from model intent alone — guest text like
  // "מה הסוד של הבית?" can be mis-labeled RECOMMENDATION after a prior menu turn.

  const plan = retrievalPlan(context, code, result, text);
  const fetched = [];
  for (const step of plan) {
    fetched.push(await runtime.execute(step.name, step.args));
  }
  const evidenceIds = [...collectEvidenceIds(fetched)];

  const knowledgeDrafted = buildKnowledgeResult(context, fetched);
  if (knowledgeDrafted) {
    try {
      return wrapEnforced(context, knowledgeDrafted, runtime, "SERVER_RECOVERED_KNOWLEDGE");
    } catch {
      // Fall through.
    }
  }

  const orderPayload = fetched.find((row) => row && (row.order !== undefined || row.evidenceId === "order:current"));
  if (orderPayload) {
    const prefetch = { kind: "ORDER_DRAFT_PREFETCHED", ...orderPayload };
    const drafted = buildResolvedOrderCorrectionResult(context, prefetch)
      || buildResolvedOrderSubmitResult(context, prefetch, { pendingSubmit: isPendingOrderSubmit(context, text) })
      || (isOrderReviewRequest(text) ? buildResolvedOrderReviewResult(context, prefetch) : null);
    if (drafted) {
      try {
        const isSubmit = drafted.actions?.some((action) => action.type === "CONFIRM_ORDER")
          || (drafted.actions?.some((action) => action.type === "REQUEST_ORDER_CONFIRMATION")
            && (isKitchenSendRequest(text) || isPendingOrderSubmit(context, text)));
        return wrapEnforced(context, drafted, runtime, isSubmit
          ? "SERVER_RESOLVED_ORDER_SUBMIT"
          : drafted.intent === "REMOVE_ITEM" || drafted.intent === "CHANGE_ITEM"
            ? "SERVER_RESOLVED_ORDER_CORRECTION"
            : "SERVER_RESOLVED_ORDER_REVIEW");
      } catch {
        // Fall through to stay-active.
      }
    }
  }

  if (isOperationsRequest(text) || code === "OPERATIONS_EVIDENCE_REQUIRED") {
    const ops = fetched.find((row) => row?.branch || row?.evidenceId === "operations:current");
    if (ops) {
      try {
        return wrapEnforced(context, buildOperationsResult(context, ops), runtime, "SERVER_RESOLVED_OPERATIONS");
      } catch {
        // Fall through.
      }
    }
  }

  if (isRestaurantProfileRequest(text) || code === "RESTAURANT_PROFILE_EVIDENCE_REQUIRED") {
    const profile = fetched.find((row) => row?.restaurant || row?.evidenceId === "restaurant:profile");
    if (profile) {
      try {
        return wrapEnforced(context, buildProfileResult(context, profile), runtime, "SERVER_RESOLVED_PROFILE");
      } catch {
        // Fall through.
      }
    }
  }

  if (evidenceIds.length && (isMenuDiscoveryQuestion(text) || ["MENU_EVIDENCE_REQUIRED", "RETRIEVAL_REQUIRED", "CANONICAL_EVIDENCE_REQUIRED"].includes(code) || result?.intent === "RECOMMENDATION")) {
    const listing = canonicalMenuListingReply(context, runtime.internalEvidence(evidenceIds), text);
    if (listing) {
      try {
        return wrapEnforced(context, groundedReply(listing, "MENU_QUESTION", evidenceIds), runtime, "SERVER_RECOVERED_MENU_LISTING");
      } catch {
        // Fall through.
      }
    }
  }

  if (statusPolicy) return statusPolicy;

  if (result && evidenceIds.length && !asArray(result.actions).some((action) => action && !["NOOP", "REQUEST_HUMAN"].includes(action.type))) {
    try {
      return wrapEnforced(context, {
        ...result,
        evidenceIds: [...new Set([...asArray(result.evidenceIds), ...evidenceIds])],
        actions: [{ type: "NOOP" }],
        requiresHumanReview: false,
        groundingStatus: result.groundingStatus === "NEEDS_HUMAN" ? "GROUNDED" : result.groundingStatus,
      }, runtime, "SERVER_BACKFILLED_EVIDENCE");
    } catch {
      // Fall through.
    }
  }

  // Prefer an honest "I don't have verified data" over a dead-end stay-active loop.
  // Guests experience stay-active as the waiter getting stuck when it does not know.
  return localizedUnavailableFactResult(context, `${code || "GROUNDING_FAILED"}: no recoverable verified answer.`);
}
