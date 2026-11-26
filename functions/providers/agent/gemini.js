import { createAgentToolRuntime } from "../../agent/tools.js";
import {
  AgentProviderNotConfiguredError,
  RESULT_SCHEMA,
  collectEvidenceIds,
  normalizeResult,
  providerInstructions,
  buildProviderInputWithMenuPrefetch,
  completeResolvedDirectAddIfReady,
  completeResolvedModifierAddIfReady,
  completeResolvedOrderReviewIfReady,
  completePrefetchedCanonicalIfReady,
  completeSocialAcknowledgementIfReady,
  completeOpenOrderPromptReady,
  completeRecommendationPreferencePromptIfReady,
  recoverFromGroundingError,
} from "../../agent/provider.js";
import {
  AgentGroundingError,
  enforceAgentGroundingPolicies,
  groundingFallbackOptions,
  isToolRecoverableGroundingError,
  localizedFailClosedResult,
} from "../../agent/safety.js";
import { generateGeminiContent, geminiCandidateContent, geminiFunctionCalls, geminiText } from "../geminiHttp.js";
import { isGuestMenuAssistant } from "../../agent/guestMenuMode.js";

/** Gemini function/response schemas reject JSON Schema features OpenAI accepts. */
export function toGeminiSchema(schema) {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return schema;
  // Constraint keywords commonly accepted by OpenAI Structured Outputs are rejected by
  // Gemini generateContent (often as a generic "invalid argument").
  const unsupportedKeys = new Set([
    "additionalProperties",
    "minLength",
    "maxLength",
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
    "minItems",
    "maxItems",
    "uniqueItems",
    "pattern",
    "format",
    "default",
    "examples",
    "const",
  ]);
  const out = {};
  for (const [key, value] of Object.entries(schema)) {
    if (unsupportedKeys.has(key)) continue;
    if (key === "type" && Array.isArray(value)) {
      const nonNull = value.filter((entry) => entry !== "null");
      out.type = nonNull[0] || "string";
      if (value.includes("null")) out.nullable = true;
      continue;
    }
    if (key === "enum" && Array.isArray(value)) {
      const filtered = value.filter((entry) => entry !== null);
      out.enum = filtered;
      if (filtered.length !== value.length) out.nullable = true;
      continue;
    }
    if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
      out.properties = Object.fromEntries(
        Object.entries(value).map(([childKey, childValue]) => [childKey, toGeminiSchema(childValue)]),
      );
      continue;
    }
    if (key === "items") {
      out.items = toGeminiSchema(value);
      continue;
    }
    out[key] = value;
  }
  return out;
}

function geminiTools(definitions) {
  return [{
    functionDeclarations: definitions.map((definition) => ({
      name: definition.name,
      description: definition.description,
      parameters: toGeminiSchema(definition.parameters),
    })),
  }];
}

function parseFinalJson(response) {
  const text = geminiText(response);
  if (!text) throw new Error("Gemini returned no structured final response.");
  try { return JSON.parse(text); } catch { throw new Error("Gemini final response was not valid JSON."); }
}

function isGemini3Model(model) {
  return /^gemini-3(?:[.-]|$)/i.test(String(model ?? "").replace(/^models\//, "").trim());
}

// If a specific Gemini 3 model/account rejects the preview combination of custom
// function calling + Structured Outputs, remember that for this Functions process
// and transparently use the legacy two-request finalization path thereafter.
const combinedStructuredCompatibility = new Map();

// Interactive chat must not let one overloaded model consume the entire waiter turn.
// A transient timeout/429/503 puts that model on a short process-local cooldown, and a
// successful fallback becomes sticky for the remainder of the current turn.
const modelCooldownUntil = new Map();
const DEFAULT_PRIMARY_TIMEOUT_MS = 7000;
const DEFAULT_FALLBACK_TIMEOUT_MS = 9000;
const DEFAULT_MODEL_COOLDOWN_MS = 60000;
const DEFAULT_TIMEOUT_COOLDOWN_MS = 15000;

function positiveIntFromEnv(name, fallback) {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function isModelCoolingDown(model, now = Date.now()) {
  return Number(modelCooldownUntil.get(String(model)) ?? 0) > now;
}

function putModelOnCooldown(model, { timeout = false } = {}) {
  const cooldownMs = timeout
    ? positiveIntFromEnv("AGENT_GEMINI_TIMEOUT_COOLDOWN_MS", DEFAULT_TIMEOUT_COOLDOWN_MS)
    : positiveIntFromEnv("AGENT_GEMINI_MODEL_COOLDOWN_MS", DEFAULT_MODEL_COOLDOWN_MS);
  modelCooldownUntil.set(String(model), Date.now() + cooldownMs);
}

function shouldTryCombinedStructuredOutput(model) {
  return isGemini3Model(model) && combinedStructuredCompatibility.get(String(model)) !== false;
}

function isCombinedCompatibilityError(error) {
  const status = Number(error?.status ?? 0);
  if (status === 400) return true;
  const message = String(error?.message ?? "").toLowerCase();
  return message.includes("invalid argument")
    && (message.includes("schema") || message.includes("tool") || message.includes("function"));
}

function isTimeoutFailure(error) {
  return /timed out|timeout/i.test(String(error?.message ?? ""));
}

function isTransientModelFailure(error) {
  const status = Number(error?.status ?? 0);
  if ([429, 500, 503].includes(status)) return true;
  const message = String(error?.message ?? "").toLowerCase();
  return message.includes("high demand")
    || message.includes("try again later")
    || message.includes("quota")
    || message.includes("resource exhausted")
    || message.includes("unavailable")
    || message.includes("timed out")
    || message.includes("no longer available")
    || message.includes("not found for api version");
}

export function isGeminiAgentConfigured() {
  return typeof process.env.GEMINI_API_KEY === "string" && process.env.GEMINI_API_KEY.trim().length > 20;
}

export async function runGeminiAgent(context, { db, latencyTracker } = {}) {
  if (!isGeminiAgentConfigured()) throw new AgentProviderNotConfiguredError("Gemini agent provider is not configured.");
  if (!db) throw new Error("Agent provider requires a server Firestore instance for grounded tools.");
  if (!context.aiConfig?.enabled) throw new AgentProviderNotConfiguredError("Restaurant AI is disabled.");

  const apiKey = process.env.GEMINI_API_KEY.trim();
  // Vector RAG remains optional. If OPENAI_API_KEY is absent the same runtime still
  // provides canonical Firestore tools and Firestore KB retrieval.
  const runtime = createAgentToolRuntime(db, context, { apiKey: String(process.env.OPENAI_API_KEY ?? "").trim() });
  const preferredModel = String(context.aiConfig.model || "gemini-3.5-flash-lite").trim();
  // Use the restaurant-configured model first. Lite is the proven free-tier fallback only —
  // paid models stay opt-in through the manager UI instead of being probed on every turn.
  const modelCandidates = [...new Set([preferredModel, "gemini-3.5-flash-lite"].filter(Boolean))];
  const temperature = Math.min(0.3, Math.max(0, Number(context.aiConfig.temperature ?? 0.1)));
  const maxRounds = Math.min(8, Math.max(1, Number(context.aiConfig.maxToolRounds ?? 4)));
  const tools = geminiTools(runtime.definitions);
  const allowedFunctionNames = runtime.definitions.map((definition) => definition.name);
  const socialAck = completeSocialAcknowledgementIfReady(context, runtime);
  if (socialAck) {
    return {
      ...socialAck,
      _providerMeta: {
        provider: "GEMINI",
        model: preferredModel,
        responseId: "",
        toolRounds: 0,
        toolTrace: [],
        temperature,
        safetyIntervention: "SERVER_RESOLVED_SOCIAL_ACK",
        providerCallCount: 0,
        providerLatencyMs: 0,
        recoveryAttempts: 0,
        combinedStructuredOutput: false,
        combinedCompatibilityFallbacks: 0,
        modelFallbackCount: 0,
        modelCooldownSkips: 0,
        menuCatalogCacheStatus: runtime.menuCatalogCacheMeta?.()?.status ?? "UNUSED",
        menuCatalogCacheAgeMs: runtime.menuCatalogCacheMeta?.()?.ageMs ?? 0,
      },
    };
  }
  const openOrderPrompt = completeOpenOrderPromptReady(context);
  if (openOrderPrompt) {
    return {
      ...openOrderPrompt,
      _providerMeta: {
        provider: "GEMINI",
        model: preferredModel,
        responseId: "",
        toolRounds: 0,
        toolTrace: [],
        temperature,
        safetyIntervention: "SERVER_OPEN_ORDER_PROMPT",
        providerCallCount: 0,
        providerLatencyMs: 0,
        recoveryAttempts: 0,
        combinedStructuredOutput: false,
        combinedCompatibilityFallbacks: 0,
        modelFallbackCount: 0,
        modelCooldownSkips: 0,
        menuCatalogCacheStatus: runtime.menuCatalogCacheMeta?.()?.status ?? "UNUSED",
        menuCatalogCacheAgeMs: runtime.menuCatalogCacheMeta?.()?.ageMs ?? 0,
      },
    };
  }
  const recommendationPreference = completeRecommendationPreferencePromptIfReady(context);
  if (recommendationPreference) {
    return {
      ...recommendationPreference,
      _providerMeta: {
        provider: "GEMINI",
        model: preferredModel,
        responseId: "",
        toolRounds: 0,
        toolTrace: [],
        temperature,
        safetyIntervention: "SERVER_RECOMMENDATION_PREFERENCE",
        providerCallCount: 0,
        providerLatencyMs: 0,
        recoveryAttempts: 0,
        combinedStructuredOutput: false,
        combinedCompatibilityFallbacks: 0,
        modelFallbackCount: 0,
        modelCooldownSkips: 0,
        menuCatalogCacheStatus: runtime.menuCatalogCacheMeta?.()?.status ?? "UNUSED",
        menuCatalogCacheAgeMs: runtime.menuCatalogCacheMeta?.()?.ageMs ?? 0,
      },
    };
  }
  const { text: prefetchedInput, prefetch } = latencyTracker?.measure
    ? await latencyTracker.measure("prefetchMs", () => buildProviderInputWithMenuPrefetch(context, runtime))
    : await buildProviderInputWithMenuPrefetch(context, runtime);
  const contents = [{ role: "user", parts: [{ text: prefetchedInput }] }];
  const completedAdd = isGuestMenuAssistant(context)
    ? null
    : (completeResolvedDirectAddIfReady(context, prefetch, runtime)
      ?? completeResolvedModifierAddIfReady(context, prefetch, runtime));
  if (completedAdd) {
    return {
      ...completedAdd,
      _providerMeta: {
        provider: "GEMINI",
        model: preferredModel,
        responseId: "",
        toolRounds: 0,
        toolTrace: [{
          name: "get_menu_item(prefetch-reference)",
          evidenceIds: [...collectEvidenceIds(prefetch)].slice(0, 20),
        }],
        temperature,
        safetyIntervention: completedAdd._safetyIntervention ?? "SERVER_RESOLVED_DIRECT_ADD",
        providerCallCount: 0,
        providerLatencyMs: 0,
        recoveryAttempts: 0,
        combinedStructuredOutput: false,
        combinedCompatibilityFallbacks: 0,
        modelFallbackCount: 0,
        modelCooldownSkips: 0,
        menuCatalogCacheStatus: runtime.menuCatalogCacheMeta?.()?.status ?? "UNUSED",
        menuCatalogCacheAgeMs: runtime.menuCatalogCacheMeta?.()?.ageMs ?? 0,
      },
    };
  }
  const completedReview = isGuestMenuAssistant(context)
    ? completePrefetchedCanonicalIfReady(context, prefetch, runtime)
    : (completeResolvedOrderReviewIfReady(context, prefetch, runtime)
      ?? completePrefetchedCanonicalIfReady(context, prefetch, runtime));
  if (completedReview) {
    return {
      ...completedReview,
      _providerMeta: {
        provider: "GEMINI",
        model: preferredModel,
        responseId: "",
        toolRounds: 0,
        toolTrace: [{
          name: prefetch?.kind === "OPERATIONS_PREFETCHED"
            ? "get_restaurant_operations(prefetch)"
            : prefetch?.kind === "RESTAURANT_PROFILE_PREFETCHED"
              ? "get_restaurant_profile(prefetch)"
              : "get_order_draft(prefetch-review)",
          evidenceIds: [...collectEvidenceIds(prefetch)].slice(0, 20),
        }],
        temperature,
        safetyIntervention: completedReview._safetyIntervention ?? "SERVER_RESOLVED_ORDER_REVIEW",
        providerCallCount: 0,
        providerLatencyMs: 0,
        recoveryAttempts: 0,
        combinedStructuredOutput: false,
        combinedCompatibilityFallbacks: 0,
        modelFallbackCount: 0,
        modelCooldownSkips: 0,
        menuCatalogCacheStatus: runtime.menuCatalogCacheMeta?.()?.status ?? "UNUSED",
        menuCatalogCacheAgeMs: runtime.menuCatalogCacheMeta?.()?.ageMs ?? 0,
      },
    };
  }

  const toolTrace = [];
  if (prefetch) {
    toolTrace.push({
      name: prefetch.kind === "MODIFIER_FOLLOW_UP"
        ? "get_menu_item(prefetch-modifier)"
        : prefetch.kind === "CONVERSATION_REFERENCE_RESOLVED"
          ? "get_menu_item(prefetch-reference)"
          : prefetch.kind === "CONVERSATION_REFERENCE_AMBIGUOUS"
            ? "get_menu_item(prefetch-reference-candidates)"
            : prefetch.kind === "ORDER_DRAFT_PREFETCHED"
              ? "get_order_draft(prefetch-review)"
            : prefetch.kind === "ITEM_ROLE_DISAMBIGUATION" || prefetch.kind === "SEPARATE_DISH_SELECTION"
              ? "search_menu(prefetch-disambiguation)"
              : "search_menu(prefetch)",
      evidenceIds: [...collectEvidenceIds(prefetch)].slice(0, 20),
    });
  }
  let toolRounds = 0;
  let response = null;
  let model = modelCandidates[0];
  let lastResponseUsedCombinedStructuredOutput = false;
  let providerCallCount = 0;
  let providerLatencyMs = 0;
  let combinedCompatibilityFallbacks = 0;
  let modelFallbackCount = 0;
  let modelCooldownSkips = 0;
  let stickyModel = null;
  const systemInstruction = { parts: [{ text: providerInstructions(context) }] };

  function candidatesForThisCall() {
    if (stickyModel && modelCandidates.includes(stickyModel)) {
      const rest = modelCandidates.filter((candidate) => candidate !== stickyModel && !isModelCoolingDown(candidate));
      modelCooldownSkips += modelCandidates.filter((candidate) => candidate !== stickyModel && isModelCoolingDown(candidate)).length;
      return [stickyModel, ...rest];
    }
    const available = modelCandidates.filter((candidate) => !isModelCoolingDown(candidate));
    const cooling = modelCandidates.filter((candidate) => isModelCoolingDown(candidate));
    if (available.length) {
      modelCooldownSkips += cooling.length;
      return available;
    }
    return modelCandidates;
  }

  async function callGemini(candidate, body) {
    const startedAt = Date.now();
    providerCallCount += 1;
    const timeoutMs = candidate === preferredModel
      ? positiveIntFromEnv("AGENT_GEMINI_PRIMARY_TIMEOUT_MS", DEFAULT_PRIMARY_TIMEOUT_MS)
      : positiveIntFromEnv("AGENT_GEMINI_FALLBACK_TIMEOUT_MS", DEFAULT_FALLBACK_TIMEOUT_MS);
    try {
      return await generateGeminiContent(apiKey, candidate, body, { timeoutMs, retries: 0 });
    } finally {
      providerLatencyMs += Date.now() - startedAt;
    }
  }

  async function generateWithModelFallback(bodyFactory) {
    let lastError = null;
    const candidates = candidatesForThisCall();
    for (const candidate of candidates) {
      const combined = shouldTryCombinedStructuredOutput(candidate);
      try {
        const next = await callGemini(candidate, bodyFactory(candidate, combined));
        model = candidate;
        stickyModel = candidate;
        if (candidate !== preferredModel) modelFallbackCount += 1;
        lastResponseUsedCombinedStructuredOutput = combined;
        return next;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // Gemini 3 supports this combination, but it is still a preview feature.
        // If this project/model rejects it, degrade once to the proven two-step path.
        if (combined && isCombinedCompatibilityError(lastError)) {
          combinedStructuredCompatibility.set(String(candidate), false);
          combinedCompatibilityFallbacks += 1;
          try {
            const next = await callGemini(candidate, bodyFactory(candidate, false));
            model = candidate;
            stickyModel = candidate;
            if (candidate !== preferredModel) modelFallbackCount += 1;
            lastResponseUsedCombinedStructuredOutput = false;
            return next;
          } catch (legacyError) {
            lastError = legacyError instanceof Error ? legacyError : new Error(String(legacyError));
          }
        }

        if (!isTransientModelFailure(lastError)) throw lastError;
        // Timeouts: fail fast. Do not burn another full timeout budget on a second model —
        // conversational / stay-active recovery is faster and more natural for the guest.
        const timedOut = isTimeoutFailure(lastError);
        putModelOnCooldown(candidate, { timeout: timedOut });
        if (timedOut) throw lastError;
      }
    }
    throw lastError ?? new Error("Gemini agent request failed for all configured models.");
  }

  function toolTurnBody(candidate, combined) {
    const useValidated = isGemini3Model(candidate);
    return {
      systemInstruction,
      contents,
      tools,
      toolConfig: {
        functionCallingConfig: useValidated
          ? { mode: "VALIDATED", allowedFunctionNames }
          : { mode: "AUTO" },
      },
      generationConfig: {
        temperature,
        ...(combined ? {
          responseMimeType: "application/json",
          responseJsonSchema: toGeminiSchema(RESULT_SCHEMA),
        } : {}),
      },
    };
  }

  async function runToolLoop() {
    while (true) {
      response = await generateWithModelFallback((candidate, combined) => toolTurnBody(candidate, combined));

      const calls = geminiFunctionCalls(response);
      if (!calls.length) break;
      toolRounds += 1;
      if (toolRounds > maxRounds) {
        return localizedFailClosedResult(context, {
          human: false,
          clarification: true,
          reason: "Agent exceeded the configured grounded-tool round limit.",
        });
      }

      const modelContent = geminiCandidateContent(response);
      if (modelContent) contents.push(modelContent);
      const executed = await Promise.all(calls.map(async (call) => {
        const name = String(call.name ?? "");
        const args = call.args && typeof call.args === "object" && !Array.isArray(call.args) ? call.args : {};
        const output = await runtime.execute(name, args);
        return { call, name, output };
      }));
      const responseParts = executed.map(({ call, name, output }) => {
        toolTrace.push({ name: name.slice(0, 100), evidenceIds: [...collectEvidenceIds(output)].slice(0, 20) });
        return {
          functionResponse: {
            id: String(call.id ?? ""),
            name,
            response: { result: output },
          },
        };
      });
      contents.push({ role: "user", parts: responseParts });
    }
    return null;
  }

  const early = await runToolLoop();
  if (early) return early;

  let recoveryAttempts = 0;
  const maxRecoveryAttempts = ["MODIFIER_FOLLOW_UP", "CONVERSATION_REFERENCE_RESOLVED", "CONVERSATION_REFERENCE_AMBIGUOUS"].includes(prefetch?.kind)
    || prefetch?.results?.length ? 2 : 1;
  while (true) {
    let result;
    let discardCurrentModelContent = false;
    if (lastResponseUsedCombinedStructuredOutput) {
      // Gemini 3 can now return the final schema-constrained result directly from
      // the same request that was allowed to call retrieval tools. This removes
      // one full Gemini round-trip from successful turns.
      try {
        result = normalizeResult(parseFinalJson(response));
      } catch (error) {
        // Treat a 200 response that ignored/violated the structured format as a
        // compatibility miss and fall back to the proven finalization request.
        combinedStructuredCompatibility.set(String(model), false);
        combinedCompatibilityFallbacks += 1;
        discardCurrentModelContent = true;
        lastResponseUsedCombinedStructuredOutput = false;
      }
    }
    if (!result) {
      // Compatibility path for older models/accounts that do not support tools +
      // Structured Outputs together.
      const modelContent = geminiCandidateContent(response);
      if (modelContent && !discardCurrentModelContent) contents.push(modelContent);
      contents.push({
        role: "user",
        parts: [{ text: "Return only the final AgentTurnResult JSON object now. Do not call tools." }],
      });
      response = await generateWithModelFallback((_candidate, _combined) => ({
        systemInstruction,
        contents,
        generationConfig: {
          temperature,
          responseMimeType: "application/json",
          responseJsonSchema: toGeminiSchema(RESULT_SCHEMA),
        },
      }));
      lastResponseUsedCombinedStructuredOutput = false;
      result = normalizeResult(parseFinalJson(response));
    }

    try {
      const enforced = enforceAgentGroundingPolicies(context, result, runtime);
      return {
        ...enforced,
        _providerMeta: {
          provider: "GEMINI",
          model,
          responseId: String(response?.responseId ?? response?.id ?? ""),
          toolRounds,
          toolTrace,
          temperature,
          safetyIntervention: enforced._safetyIntervention ?? null,
          providerCallCount,
          providerLatencyMs,
          recoveryAttempts,
          combinedStructuredOutput: lastResponseUsedCombinedStructuredOutput,
          combinedCompatibilityFallbacks,
          modelFallbackCount,
          modelCooldownSkips,
          menuCatalogCacheStatus: runtime.menuCatalogCacheMeta?.()?.status ?? "UNUSED",
          menuCatalogCacheAgeMs: runtime.menuCatalogCacheMeta?.()?.ageMs ?? 0,
        },
      };
    } catch (error) {
      if (!(error instanceof AgentGroundingError)) throw error;

      if (isToolRecoverableGroundingError(error) && toolRounds < maxRounds && recoveryAttempts < maxRecoveryAttempts) {
        recoveryAttempts += 1;
        contents.push({
          role: "user",
          parts: [{
            text: `Grounding failed (${error.code}). ${prefetch?.kind === "MODIFIER_FOLLOW_UP"
              ? "The guest answered your modifier/side question. Use the prefetched get_menu_item evidence and complete the conversation from canonical evidence. Do not escalate to staff. Remember that ADD_ITEM is an AgentTurnResult action, NOT a callable tool."
              : prefetch?.kind === "CONVERSATION_REFERENCE_RESOLVED"
                ? "The server already resolved the current reference to one canonical menu item and prefetched exact item detail. Use that evidence. Do not ask which dish, do not search again, and do not escalate. If directAdd=true and required modifiers are satisfied, ADD_ITEM is authorized by the current guest anchor."
                : prefetch?.kind === "CONVERSATION_REFERENCE_AMBIGUOUS"
                  ? "The server found multiple canonical candidates for the guest's reference. Ask one concise clarification using those candidates. Do not guess, search again, or escalate."
                  : "Use the prefetched menu matches when present, or call the appropriate declared retrieval tool now. Answer from canonical evidence. Do not invent tool names and do not escalate to staff when a normal clarification or retrieval can resolve the turn."}`,
          }],
        });
        const recovered = await runToolLoop();
        if (recovered) return recovered;
        continue;
      }

      const recoveredReview = await recoverFromGroundingError(context, runtime, error, result);
      if (recoveredReview) {
        return {
          ...recoveredReview,
          _providerMeta: {
            provider: "GEMINI",
            model,
            toolRounds,
            toolTrace: [...toolTrace, { name: "server_evidence_recovery", evidenceIds: recoveredReview.evidenceIds ?? [] }],
            temperature,
            safetyIntervention: recoveredReview._safetyIntervention ?? "SERVER_STAY_ACTIVE",
            providerCallCount,
            providerLatencyMs,
            recoveryAttempts,
            combinedStructuredOutput: lastResponseUsedCombinedStructuredOutput,
            combinedCompatibilityFallbacks,
            modelFallbackCount,
            modelCooldownSkips,
            menuCatalogCacheStatus: runtime.menuCatalogCacheMeta?.()?.status ?? "UNUSED",
            menuCatalogCacheAgeMs: runtime.menuCatalogCacheMeta?.()?.ageMs ?? 0,
          },
        };
      }

      const fallback = localizedFailClosedResult(context, groundingFallbackOptions(error));
      return {
        ...fallback,
        _grounding: runtime.publicEvidence(fallback.evidenceIds),
        _providerMeta: {
          provider: "GEMINI",
          model,
          toolRounds,
          toolTrace,
          temperature,
          safetyIntervention: error.code,
          providerCallCount,
          providerLatencyMs,
          recoveryAttempts,
          combinedStructuredOutput: lastResponseUsedCombinedStructuredOutput,
          combinedCompatibilityFallbacks,
          modelFallbackCount,
          modelCooldownSkips,
          menuCatalogCacheStatus: runtime.menuCatalogCacheMeta?.()?.status ?? "UNUSED",
          menuCatalogCacheAgeMs: runtime.menuCatalogCacheMeta?.()?.ageMs ?? 0,
        },
      };
    }
  }
}
