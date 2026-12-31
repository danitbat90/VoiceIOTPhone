import test from "node:test";
import assert from "node:assert/strict";
import { createOpenAIRealtimeClientSecret } from "./realtime/openai.js";
import { createGeminiRealtimeClientSecret } from "./realtime/gemini.js";
import {
  BROWSER_SILENCE_TIMER_MS,
  GEMINI_LIVE_VAD_PROFILE,
  GEMINI_LIVE_VAD_PROFILES,
  geminiLiveAutomaticActivityDetection,
} from "./realtime/geminiLiveVad.js";
import { detectLanguageFromScript, sameBaseLanguage, translateText } from "./translation/index.js";
import { AgentProviderNotConfiguredError, runConfiguredAgentProvider } from "./registry.js";
import { runGeminiAgent } from "./agent/gemini.js";

const fakeOpenAiKey = `test-openai-key-${"x".repeat(40)}`;
const fakeGeminiKey = `test-gemini-key-${"x".repeat(40)}`;

function fakeAgentDb() {
  const missing = { exists: false, data: () => undefined };
  const doc = { get: async () => missing };
  const query = { get: async () => ({ empty: true, docs: [] }) };
  return {
    collection: () => ({
      doc: () => doc,
      where: () => query,
    }),
  };
}

test("translation NONE preserves original text without calling a provider", async () => {
  const result = await translateText({ translationProvider: "NONE" }, {}, {
    text: "Bonjour",
    sourceLanguage: "fr",
    targetLanguage: "he",
  });
  assert.deepEqual(result, {
    detectedLanguage: "fr",
    translatedText: "Bonjour",
    translationNeeded: false,
    provider: "NONE",
    model: "",
    responseId: "",
  });
});

test("local script detection maps Hebrew, Cyrillic, and Latin to supported guest languages", () => {
  assert.equal(detectLanguageFromScript("אני רוצה המבורגר"), "he");
  assert.equal(detectLanguageFromScript("Я хочу бургер"), "ru");
  assert.equal(detectLanguageFromScript("مرحبا"), "ar");
  assert.equal(detectLanguageFromScript("I want steak"), "en");
  assert.equal(detectLanguageFromScript("Bonjour"), "en");
  assert.equal(sameBaseLanguage("he-IL", "he"), true);
  assert.equal(sameBaseLanguage("he", "en"), false);
});

test("Gemini translation uses structured output and the configured Gemini key", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init, body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        detectedLanguage: "fr",
        translatedText: "אני רוצה משהו ללא אגוזים",
        translationNeeded: true,
      }) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const result = await translateText(
      { translationProvider: "GEMINI", translationModel: "gemini-3.5-flash-lite" },
      { geminiApiKey: fakeGeminiKey },
      { text: "Je voudrais quelque chose sans noix", sourceLanguage: "fr", targetLanguage: "he" },
    );
    assert.equal(result.provider, "GEMINI");
    assert.equal(result.detectedLanguage, "fr");
    assert.equal(result.translatedText, "אני רוצה משהו ללא אגוזים");
    assert.equal(captured.url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    assert.equal(captured.init.headers["x-goog-api-key"], fakeGeminiKey);
    assert.equal(captured.body.generationConfig.temperature, 0);
    assert.equal(captured.body.generationConfig.responseMimeType, "application/json");
    assert.ok(captured.body.generationConfig.responseJsonSchema);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini translation fails closed when GEMINI_API_KEY is missing", async () => {
  await assert.rejects(
    translateText({ translationProvider: "GEMINI" }, {}, { text: "hello", targetLanguage: "he" }),
    /GEMINI_API_KEY is required/i,
  );
});

test("Gemini agent short-circuits bare greetings without calling the model", async () => {
  const originalFetch = globalThis.fetch;
  const oldKey = process.env.GEMINI_API_KEY;
  let fetchCalls = 0;
  process.env.GEMINI_API_KEY = fakeGeminiKey;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("Gemini must not be called for a bare greeting.");
  };
  try {
    const output = await runGeminiAgent({
      aiConfig: { enabled: true, provider: "GEMINI", model: "gemini-3.7-flash", temperature: 0.1, maxToolRounds: 4 },
      restaurant: { id: "r1", name: "Test", defaultLanguage: "he", currency: "ILS", cuisineTypes: [], targetAudience: [], atmosphereTags: [] },
      branch: { id: "b1", name: "Main", timezone: "Asia/Jerusalem" },
      table: { id: "t1", label: "1" },
      session: { id: "s1", language: "he", currentGuestLanguage: "he", summary: {} },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", source: "DEVICE", content: "היי" }],
      internalNotes: [],
      orderDraft: null,
    }, { db: {} });
    assert.match(output.reply, /ברוכים הבאים/);
    assert.equal(output.intent, "GREETING");
    assert.equal(output._providerMeta.providerCallCount, 0);
    assert.equal(output._providerMeta.safetyIntervention, "SERVER_RESOLVED_SOCIAL_ACK");
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
  }
});

test("Gemini agent short-circuits social check-ins without calling the model", async () => {
  const originalFetch = globalThis.fetch;
  const oldKey = process.env.GEMINI_API_KEY;
  let fetchCalls = 0;
  process.env.GEMINI_API_KEY = fakeGeminiKey;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("Gemini must not be called for a social check-in.");
  };
  try {
    const output = await runGeminiAgent({
      aiConfig: { enabled: true, provider: "GEMINI", model: "gemini-3.7-flash", temperature: 0.1, maxToolRounds: 4 },
      restaurant: { id: "r1", name: "Test", defaultLanguage: "he", currency: "ILS", cuisineTypes: [], targetAudience: [], atmosphereTags: [] },
      branch: { id: "b1", name: "Main", timezone: "Asia/Jerusalem" },
      table: { id: "t1", label: "1" },
      session: { id: "s1", language: "he", currentGuestLanguage: "he", summary: {} },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", source: "DEVICE", content: "מה נשמע ?" }],
      internalNotes: [],
      orderDraft: null,
    }, { db: {} });
    assert.match(output.reply, /הכל טוב/);
    assert.match(output.reply, /לעזור/);
    assert.equal(output.intent, "GREETING");
    assert.equal(output._providerMeta.providerCallCount, 0);
    assert.equal(output._providerMeta.safetyIntervention, "SERVER_RESOLVED_SOCIAL_ACK");
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
  }
});

test("Gemini agent short-circuits open order starts without calling the model", async () => {
  const originalFetch = globalThis.fetch;
  const oldKey = process.env.GEMINI_API_KEY;
  let fetchCalls = 0;
  process.env.GEMINI_API_KEY = fakeGeminiKey;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("Gemini must not be called for an open order start.");
  };
  try {
    const output = await runGeminiAgent({
      aiConfig: { enabled: true, provider: "GEMINI", model: "gemini-3.7-flash", temperature: 0.1, maxToolRounds: 4 },
      restaurant: { id: "r1", name: "Test", defaultLanguage: "he", currency: "ILS", cuisineTypes: [], targetAudience: [], atmosphereTags: [] },
      branch: { id: "b1", name: "Main", timezone: "Asia/Jerusalem" },
      table: { id: "t1", label: "1" },
      session: { id: "s1", language: "he", currentGuestLanguage: "he", summary: {} },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", source: "DEVICE", content: "נרצה להזמין אוכל" }],
      internalNotes: [],
      orderDraft: null,
    }, { db: {} });
    assert.match(output.reply, /בשמחה/);
    assert.match(output.reply, /להזמין/);
    assert.equal(output._providerMeta.providerCallCount, 0);
    assert.equal(output._providerMeta.safetyIntervention, "SERVER_OPEN_ORDER_PROMPT");
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
  }
});

test("Gemini agent short-circuits soft tasty order desires without calling the model", async () => {
  const originalFetch = globalThis.fetch;
  const oldKey = process.env.GEMINI_API_KEY;
  let fetchCalls = 0;
  process.env.GEMINI_API_KEY = fakeGeminiKey;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error("Gemini must not be called for a soft tasty desire.");
  };
  try {
    const output = await runGeminiAgent({
      aiConfig: { enabled: true, provider: "GEMINI", model: "gemini-3.7-flash", temperature: 0.1, maxToolRounds: 4 },
      restaurant: { id: "r1", name: "Test", defaultLanguage: "he", currency: "ILS", cuisineTypes: [], targetAudience: [], atmosphereTags: [] },
      branch: { id: "b1", name: "Main", timezone: "Asia/Jerusalem" },
      table: { id: "t1", label: "1" },
      session: { id: "s1", language: "he", currentGuestLanguage: "he", summary: {} },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", source: "DEVICE", content: "אני רוצה להזמין משהו טעים" }],
      internalNotes: [],
      orderDraft: null,
    }, { db: {} });
    assert.match(output.reply, /בשמחה/);
    assert.match(output.reply, /צמחוני|בשרי/);
    assert.equal(output._providerMeta.providerCallCount, 0);
    assert.equal(output._providerMeta.safetyIntervention, "SERVER_RECOMMENDATION_PREFERENCE");
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
  }
});

test("Gemini agent sends server tools with REST parameters and returns a structured grounded greeting", async () => {
  const originalFetch = globalThis.fetch;
  const oldKey = process.env.GEMINI_API_KEY;
  const captured = [];
  const expectedReply = "Hello! How can I help with the menu today?";
  process.env.GEMINI_API_KEY = fakeGeminiKey;
  globalThis.fetch = async (url, init) => {
    captured.push({ url: String(url), init, body: JSON.parse(String(init?.body ?? "{}")) });
    const result = {
      reply: expectedReply,
      intent: "GREETING",
      requiresClarification: false,
      requiresHumanReview: false,
      groundingStatus: "GROUNDED",
      evidenceIds: [],
      actions: [],
      summaryPatch: {
        guestCount: null, preferences: [], allergies: [], dietaryRequirements: [],
        budgetPerGuest: null, specialRequests: [], summaryText: "", requiresHumanReview: false,
      },
    };
    return new Response(JSON.stringify({
      responseId: "gemini_test_response",
      candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(result) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const context = {
      aiConfig: { enabled: true, provider: "GEMINI", model: "gemini-3.7-flash", temperature: 0.1, maxToolRounds: 4 },
      restaurant: { id: "r1", name: "Test", defaultLanguage: "en", currency: "ILS", cuisineTypes: [], targetAudience: [], atmosphereTags: [] },
      branch: { id: "b1", name: "Main", timezone: "Asia/Jerusalem" },
      table: { id: "t1", label: "1" },
      session: { id: "s1", language: "en", currentGuestLanguage: "en", summary: {} },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", source: "DEVICE", content: "Question" }],
      internalNotes: [],
      orderDraft: null,
    };
    const output = await runGeminiAgent(context, { db: fakeAgentDb() });
    assert.equal(output.reply, expectedReply);
    assert.equal(output._providerMeta.provider, "GEMINI");
    assert.equal(output._providerMeta.model, "gemini-3.7-flash");
    assert.equal(captured.length, 1);
    assert.equal(captured[0].url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.7-flash:generateContent");
    assert.equal(captured[0].init.headers["x-goog-api-key"], fakeGeminiKey);
    const declaration = captured[0].body.tools[0].functionDeclarations[0];
    assert.ok(declaration.parameters);
    assert.equal(declaration.parameters.additionalProperties, undefined);
    assert.equal(declaration.parameters.properties.categoryId.type, "string");
    assert.equal(declaration.parameters.properties.categoryId.nullable, true);
    assert.equal(declaration.parametersJsonSchema, undefined);
    assert.equal(captured[0].body.toolConfig.functionCallingConfig.mode, "VALIDATED");
    assert.ok(captured[0].body.toolConfig.functionCallingConfig.allowedFunctionNames.includes("search_menu"));
    assert.ok(captured[0].body.toolConfig.functionCallingConfig.allowedFunctionNames.includes("get_menu_item"));
    assert.equal(captured[0].body.generationConfig.responseMimeType, "application/json");
    assert.ok(captured[0].body.generationConfig.responseJsonSchema);
    assert.equal(captured[0].body.generationConfig.responseJsonSchema.additionalProperties, undefined);
    assert.equal(captured[0].body.generationConfig.responseJsonSchema.properties.reply.maxLength, undefined);
    assert.equal(captured[0].body.generationConfig.responseJsonSchema.properties.reply.minLength, undefined);
    assert.equal(captured[0].body.generationConfig.responseJsonSchema.properties.evidenceIds.maxItems, undefined);
    assert.equal(output._providerMeta.providerCallCount, 1);
    assert.equal(output._providerMeta.combinedStructuredOutput, true);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
  }
});

test("Gemini agent recovers from an invented mutation tool name instead of throwing", async () => {
  const originalFetch = globalThis.fetch;
  const oldKey = process.env.GEMINI_API_KEY;
  const captured = [];
  process.env.GEMINI_API_KEY = fakeGeminiKey;
  let call = 0;
  globalThis.fetch = async (url, init) => {
    captured.push({ url: String(url), init, body: JSON.parse(String(init?.body ?? "{}")) });
    call += 1;
    if (call === 1) {
      return new Response(JSON.stringify({
        responseId: "gemini_bad_tool",
        candidates: [{ content: { role: "model", parts: [{ functionCall: { id: "fc1", name: "add_item", args: { menuItemId: "burger" } } }] } }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const result = {
      reply: "I can help with the menu. What would you like?",
      intent: "GREETING",
      requiresClarification: false,
      requiresHumanReview: false,
      groundingStatus: "GROUNDED",
      evidenceIds: [],
      actions: [],
      summaryPatch: {
        guestCount: null, preferences: [], allergies: [], dietaryRequirements: [],
        budgetPerGuest: null, specialRequests: [], summaryText: "", requiresHumanReview: false,
      },
    };
    return new Response(JSON.stringify({
      responseId: "gemini_recovered",
      candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(result) }] } }],
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  try {
    const context = {
      aiConfig: { enabled: true, provider: "GEMINI", model: "gemini-3.7-flash", temperature: 0.1, maxToolRounds: 4 },
      restaurant: { id: "r1", name: "Test", defaultLanguage: "en", currency: "ILS", cuisineTypes: [], targetAudience: [], atmosphereTags: [] },
      branch: { id: "b1", name: "Main", timezone: "Asia/Jerusalem" },
      table: { id: "t1", label: "1" },
      session: { id: "s1", language: "en", currentGuestLanguage: "en", summary: {} },
      turn: { triggerType: "GUEST_MESSAGE", anchorMessageId: "m1" },
      recentMessages: [{ id: "m1", role: "GUEST", source: "DEVICE", content: "Question" }],
      internalNotes: [],
      orderDraft: null,
    };
    const output = await runGeminiAgent(context, { db: fakeAgentDb() });
    assert.equal(output.requiresHumanReview, false);
    assert.equal(output.groundingStatus, "GROUNDED");
    assert.equal(captured.length, 2);
    const functionResponse = captured[1].body.contents
      .flatMap((entry) => entry.parts ?? [])
      .find((part) => part.functionResponse)?.functionResponse;
    assert.equal(functionResponse.name, "add_item");
    assert.equal(functionResponse.response.result.errorCode, "UNKNOWN_TOOL");
    assert.ok(functionResponse.response.result.allowedTools.includes("search_menu"));
  } finally {
    globalThis.fetch = originalFetch;
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldKey;
  }
});

test("Gemini agent fails closed when GEMINI_API_KEY is missing", async () => {
  const old = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await assert.rejects(
      runConfiguredAgentProvider({ aiConfig: { provider: "GEMINI", enabled: true } }),
      AgentProviderNotConfiguredError,
    );
  } finally {
    if (old === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = old;
  }
});

test("OpenAI Realtime client secret config keeps model auto-response disabled", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init, body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ value: "ek_test_ephemeral", expires_at: 123456 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const secret = await createOpenAIRealtimeClientSecret(fakeOpenAiKey, {
      realtimeModel: "gpt-realtime",
      realtimeVoice: "marin",
      transcriptionModel: "gpt-4o-transcribe",
    });
    assert.equal(secret.clientSecret, "ek_test_ephemeral");
    assert.equal(captured.url, "https://api.openai.com/v1/realtime/client_secrets");
    assert.equal(captured.init.method, "POST");
    assert.equal(captured.body.session.type, "realtime");
    assert.equal(captured.body.session.model, "gpt-realtime");
    assert.equal(captured.body.session.audio.input.turn_detection.create_response, false);
    assert.equal(captured.body.session.audio.input.turn_detection.interrupt_response, true);
    assert.equal(captured.body.session.tools, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini Live ephemeral token is constrained to one audio-only model session", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), init, body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ name: "auth_tokens/test_ephemeral" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const secret = await createGeminiRealtimeClientSecret(fakeGeminiKey, {
      realtimeModel: "gemini-3.1-flash-live-preview",
      realtimeVoice: "Aoede",
    });
    assert.equal(secret.provider, "GEMINI");
    assert.equal(secret.clientSecret, "auth_tokens/test_ephemeral");
    assert.equal(secret.model, "gemini-3.1-flash-live-preview");
    assert.equal(secret.startLanguage, "he");
    assert.equal(captured.url, "https://generativelanguage.googleapis.com/v1beta/auth_tokens");
    assert.equal(captured.init.method, "POST");
    assert.equal(captured.init.headers["x-goog-api-key"], fakeGeminiKey);
    assert.equal(captured.body.uses, 1);
    assert.equal(captured.body.fieldMask, undefined);
    assert.equal(captured.body.liveConnectConstraints, undefined);
    assert.equal(captured.body.bidiGenerateContentSetup.model, "models/gemini-3.1-flash-live-preview");
    assert.deepEqual(captured.body.bidiGenerateContentSetup.generationConfig.responseModalities, ["AUDIO"]);
    assert.equal(
      captured.body.bidiGenerateContentSetup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,
      "Aoede",
    );
    assert.deepEqual(captured.body.bidiGenerateContentSetup.inputAudioTranscription, {});
    assert.deepEqual(captured.body.bidiGenerateContentSetup.outputAudioTranscription, {});
    assert.deepEqual(captured.body.bidiGenerateContentSetup.sessionResumption, {});
    assert.equal(secret.vadProfile, "experimental");
    assert.equal(secret.vadSilenceDurationMs, 400);
    assert.equal(secret.vadEndOfSpeechSensitivity, "END_SENSITIVITY_HIGH");
    assert.deepEqual(captured.body.bidiGenerateContentSetup.realtimeInputConfig, {
      automaticActivityDetection: geminiLiveAutomaticActivityDetection(),
    });
    const instruction = captured.body.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    assert.match(instruction, /answer naturally in audio/);
    assert.doesNotMatch(instruction, /ANSWER OWNERSHIP/);
    assert.doesNotMatch(instruction, /Stay silent/);
    assert.match(instruction, /LANGUAGE STICKINESS/);
    assert.match(instruction, /Hebrew/);
    assert.match(instruction, /ONLY when the guest explicitly asks/);
    assert.doesNotMatch(instruction, /\[SESSION_START\]/);
    assert.match(instruction, /Wait for the guest to speak/);
    assert.match(instruction, /search_menu_with_details/);
    assert.doesNotMatch(instruction, /Speak the guest's language/);
    const liveToolNames = captured.body.bidiGenerateContentSetup.tools[0].functionDeclarations.map((tool) => tool.name);
    assert.deepEqual(liveToolNames, [
      "search_menu_with_details",
      "search_menu",
      "get_menu_item",
      "get_restaurant_profile",
      "get_restaurant_operations",
      "get_order_draft",
      "search_knowledge",
      "add_order_item",
      "remove_order_item",
      "update_order_item_quantity",
    ]);
    assert.match(instruction, /add_order_item/);
    assert.match(instruction, /remove_order_item/);
    assert.match(instruction, /update_order_item_quantity/);
    assert.match(instruction, /guestConfirmed/);
    assert.match(instruction, /GROUNDING FAIL-CLOSED/);
    assert.match(instruction, /not on this restaurant's verified menu/);
    assert.match(instruction, /Before agreeing to add/);
    assert.match(instruction, /two separate tool rounds/i);
    assert.match(instruction, /STAGE A/);
    assert.match(instruction, /REQUIRED_MODIFIER/);
    assert.match(instruction, /Do not say you do not know why it failed/i);
    assert.match(instruction, /required modifierGroups/i);
    assert.match(instruction, /STAGE B/);
    assert.match(instruction, /same functionCalls batch/);
    assert.match(instruction, /explicitly confirmed/);
    const liveTools = captured.body.bidiGenerateContentSetup.tools[0].functionDeclarations;
    const addOrder = liveTools.find((tool) => tool.name === "add_order_item");
    const removeOrder = liveTools.find((tool) => tool.name === "remove_order_item");
    const updateQty = liveTools.find((tool) => tool.name === "update_order_item_quantity");
    assert.match(addOrder.description, /guestConfirmed=true/);
    assert.match(addOrder.description, /same functionCalls batch/);
    assert.match(addOrder.description, /search_menu_with_details/);
    assert.match(removeOrder.description, /same functionCalls batch/);
    assert.match(updateQty.description, /same functionCalls batch/);
    assert.ok(liveTools.some((tool) => tool.name === "search_menu_with_details"));
    assert.ok(liveTools.some((tool) => tool.name === "search_menu"));
    assert.ok(liveTools.some((tool) => tool.name === "get_menu_item"));
    assert.match(instruction, /does not send the dish to the kitchen/);

    await createGeminiRealtimeClientSecret(fakeGeminiKey, {
      realtimeModel: "gemini-3.1-flash-live-preview",
      realtimeVoice: "Aoede",
      orderFlow: "cart",
    });
    const cartInstruction = captured.body.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    const cartTools = captured.body.bidiGenerateContentSetup.tools[0].functionDeclarations.map((tool) => tool.name);
    assert.ok(cartTools.includes("submit_order"));
    assert.ok(cartTools.includes("set_drink_timing"));
    assert.ok(!liveTools.some((tool) => tool.name === "set_drink_timing"));
    assert.match(cartInstruction, /unsent cart/);
    assert.match(cartInstruction, /STAGE C/);
    assert.match(cartInstruction, /STAGE D/);
    assert.match(cartInstruction, /sentToKitchen=true/);
    assert.doesNotMatch(cartInstruction, /sends that confirmed dish to the kitchen/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini Live VAD profiles keep the original settings available", async () => {
  assert.equal(GEMINI_LIVE_VAD_PROFILE, "experimental");
  assert.equal(BROWSER_SILENCE_TIMER_MS, 650);
  assert.equal(GEMINI_LIVE_VAD_PROFILES.baseline.endOfSpeechSensitivity, "END_SENSITIVITY_LOW");
  assert.equal(GEMINI_LIVE_VAD_PROFILES.baseline.silenceDurationMs, 700);
  assert.equal(GEMINI_LIVE_VAD_PROFILES.experimental.endOfSpeechSensitivity, "END_SENSITIVITY_HIGH");
  assert.equal(GEMINI_LIVE_VAD_PROFILES.experimental.silenceDurationMs, 400);
  for (const profile of Object.values(GEMINI_LIVE_VAD_PROFILES)) {
    assert.equal(profile.disabled, false);
    assert.equal(profile.startOfSpeechSensitivity, "START_SENSITIVITY_LOW");
    assert.equal(profile.prefixPaddingMs, 40);
  }

  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (_url, init) => {
    captured = { body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ name: "auth_tokens/test_baseline" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const secret = await createGeminiRealtimeClientSecret(fakeGeminiKey, {
      realtimeModel: "gemini-3.1-flash-live-preview",
      realtimeVoice: "Aoede",
    }, "baseline");
    assert.equal(secret.vadProfile, "baseline");
    assert.equal(secret.vadSilenceDurationMs, 700);
    assert.equal(secret.vadEndOfSpeechSensitivity, "END_SENSITIVITY_LOW");
    assert.deepEqual(captured.body.bidiGenerateContentSetup.realtimeInputConfig, {
      automaticActivityDetection: geminiLiveAutomaticActivityDetection("baseline"),
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Gemini Live token stays sticky and switches only on explicit request", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (_url, init) => {
    captured = { body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ name: "auth_tokens/test_ephemeral" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const secret = await createGeminiRealtimeClientSecret(fakeGeminiKey, {
      realtimeModel: "gemini-3.1-flash-live-preview",
      realtimeVoice: "Aoede",
      defaultLanguage: "he",
      startLanguage: "en",
    });
    assert.equal(secret.startLanguage, "en");
    assert.deepEqual(captured.body.bidiGenerateContentSetup.inputAudioTranscription, {});
    const instruction = captured.body.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    assert.match(instruction, /first reply unmistakably in English/);
    assert.match(instruction, /Do NOT mirror the guest's language automatically/);
    assert.match(instruction, /Switch spoken language ONLY when the guest explicitly asks/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Gemini Live token normalizes stale OpenAI realtime model/voice values", async () => {
  const originalFetch = globalThis.fetch;
  let captured = null;
  globalThis.fetch = async (url, init) => {
    captured = { url: String(url), body: JSON.parse(String(init?.body ?? "{}")) };
    return new Response(JSON.stringify({ name: "auth_tokens/test_ephemeral" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  try {
    const secret = await createGeminiRealtimeClientSecret(fakeGeminiKey, {
      realtimeModel: "gpt-realtime",
      realtimeVoice: "marin",
    });
    assert.equal(secret.model, "gemini-3.1-flash-live-preview");
    assert.equal(secret.voice, "Aoede");
    assert.equal(captured.body.bidiGenerateContentSetup.model, "models/gemini-3.1-flash-live-preview");
    assert.equal(
      captured.body.bidiGenerateContentSetup.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,
      "Aoede",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
