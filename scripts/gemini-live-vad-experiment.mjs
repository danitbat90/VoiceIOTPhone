#!/usr/bin/env node
/**
 * Controlled Gemini Live end-of-speech comparison.
 *
 * Streams the same synthesized guest audio under both VAD profiles and records
 * ACTIVITY_END / first-audio timing. Does not print API keys or audio.
 *
 * Usage:
 *   node scripts/gemini-live-vad-experiment.mjs
 *   GEMINI_VAD_REPEATS=3 node scripts/gemini-live-vad-experiment.mjs
 *   GEMINI_VAD_PROBE=1 node scripts/gemini-live-vad-experiment.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import {
  GEMINI_LIVE_DEFAULT_MODEL,
  GEMINI_LIVE_DEFAULT_VOICE,
  createGeminiRealtimeClientSecret,
} from "../functions/providers/realtime/gemini.js";
import {
  BROWSER_SILENCE_TIMER_MS,
  geminiLiveAutomaticActivityDetection,
} from "../functions/providers/realtime/geminiLiveVad.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHUNK_MS = 20;
const INPUT_RATE = 16000;
const CHUNK_SAMPLES = Math.round(INPUT_RATE * CHUNK_MS / 1000);
const TAIL_MS = 4500;
const REPEATS = Math.max(1, Number(process.env.GEMINI_VAD_REPEATS ?? 3) || 3);
const PROBE = process.env.GEMINI_VAD_PROBE === "1";

function loadEnv() {
  const path = resolve(root, ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (!match) continue;
    const key = match[1].trim();
    let value = match[2].trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function redact(value) {
  return String(value ?? "")
    .replace(/key=[^&\s"]+/gi, "key=redacted")
    .replace(/AIza[0-9A-Za-z_-]+/g, "redacted")
    .replace(/auth_tokens\/[^\s"]+/g, "auth_tokens/redacted");
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

function parseServerMessage(data) {
  try {
    let raw = data;
    if (typeof raw === "string") {
      /* already text */
    } else if (Buffer.isBuffer(raw)) raw = raw.toString("utf8");
    else if (raw instanceof ArrayBuffer) raw = Buffer.from(raw).toString("utf8");
    else if (ArrayBuffer.isView(raw)) raw = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString("utf8");
    else if (raw && typeof raw.text === "function") return raw.text().then(parseServerMessage);
    else return null;
    const message = JSON.parse(String(raw));
    return message && typeof message === "object" ? message : null;
  } catch {
    return null;
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return null;
  const rank = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, rank))];
}

function summarize(values) {
  const nums = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!nums.length) return { n: 0, median: null, p95: null, min: null, max: null };
  return {
    n: nums.length,
    median: percentile(nums, 50),
    p95: percentile(nums, 95),
    min: nums[0],
    max: nums[nums.length - 1],
  };
}

function concatInt16(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Int16Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function silenceSamples(ms, rate = INPUT_RATE) {
  return new Int16Array(Math.max(0, Math.round(rate * ms / 1000)));
}

function resampleLinear(samples, fromRate, toRate) {
  if (fromRate === toRate) return samples;
  const ratio = fromRate / toRate;
  const out = new Int16Array(Math.max(1, Math.floor(samples.length / ratio)));
  for (let i = 0; i < out.length; i += 1) {
    const src = i * ratio;
    const i0 = Math.floor(src);
    const i1 = Math.min(i0 + 1, samples.length - 1);
    const fraction = src - i0;
    out[i] = Math.round(samples[i0] * (1 - fraction) + samples[i1] * fraction);
  }
  return out;
}

function pcmFromBase64(data) {
  const bytes = Buffer.from(String(data ?? ""), "base64");
  const samples = new Int16Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < samples.length; i += 1) samples[i] = bytes.readInt16LE(i * 2);
  return samples;
}

function sampleRateFromMime(mime) {
  const match = /rate=(\d+)/.exec(String(mime ?? ""));
  return match ? Number(match[1]) : 24000;
}

const SCENARIOS = [
  { id: "short-en", language: "en", kind: "short", parts: [{ text: "Hello, water please." }] },
  { id: "normal-en", language: "en", kind: "normal", parts: [{ text: "Could I please see the menu and hear what you recommend today?" }] },
  {
    id: "long-natural-en",
    language: "en",
    kind: "long-natural-pause",
    parts: [
      { text: "I would like to start with a salad." },
      { silenceMs: 250 },
      { text: "Then the grilled fish." },
      { silenceMs: 250 },
      { text: "And a glass of water." },
    ],
  },
  {
    id: "long-pause-en",
    language: "en",
    kind: "long-pause",
    parts: [
      { text: "I would like to start with a salad." },
      { silenceMs: 800 },
      { text: "Then the grilled fish." },
      { silenceMs: 800 },
      { text: "And a glass of water." },
    ],
  },
  { id: "short-he", language: "he", kind: "short", parts: [{ text: "שלום, מים בבקשה." }] },
  { id: "normal-he", language: "he", kind: "normal", parts: [{ text: "אפשר לראות את התפריט ומה אתה ממליץ היום?" }] },
  {
    id: "word-pause-en",
    language: "en",
    kind: "word-pause",
    parts: [
      { text: "I" }, { silenceMs: 500 },
      { text: "want" }, { silenceMs: 500 },
      { text: "the" }, { silenceMs: 500 },
      { text: "steak" }, { silenceMs: 500 },
      { text: "please." },
    ],
  },
  {
    id: "word-pause-he",
    language: "he",
    kind: "word-pause",
    parts: [
      { text: "אני" }, { silenceMs: 500 },
      { text: "רוצה" }, { silenceMs: 500 },
      { text: "את" }, { silenceMs: 500 },
      { text: "הסטייק" }, { silenceMs: 500 },
      { text: "בבקשה." },
    ],
  },
];

function openLiveSocket(url) {
  const ws = new WebSocket(url);
  const queue = [];
  let waiter = null;
  let closed = null;
  ws.addEventListener("message", async (event) => {
    const parsed = await parseServerMessage(event.data);
    if (!parsed) return;
    if (waiter) {
      const resolveMessage = waiter;
      waiter = null;
      resolveMessage(parsed);
    } else queue.push(parsed);
  });
  ws.addEventListener("close", () => {
    closed = new Error("Gemini Live socket closed.");
  });
  ws.addEventListener("error", () => {
    closed = new Error("Gemini Live socket failed.");
  });
  return {
    ws,
    async next(timeoutMs) {
      if (queue.length) return queue.shift();
      if (closed) throw closed;
      return new Promise((resolveMessage, reject) => {
        const timer = setTimeout(() => {
          waiter = null;
          reject(new Error("Gemini Live message timed out."));
        }, timeoutMs);
        waiter = (message) => {
          clearTimeout(timer);
          resolveMessage(message);
        };
      });
    },
    send(payload) {
      if (ws.readyState !== WebSocket.OPEN) throw new Error("Gemini Live socket is not open.");
      ws.send(JSON.stringify(payload));
    },
    close() {
      try { ws.close(); } catch { /* already closed */ }
    },
  };
}

async function connectLive(url, setup) {
  const socket = openLiveSocket(url);
  await new Promise((resolveOpen, reject) => {
    const timer = setTimeout(() => reject(new Error("Gemini Live open timed out.")), 15000);
    socket.ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolveOpen();
    });
    socket.ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("Gemini Live open failed."));
    });
  });
  socket.send({ setup });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const message = await socket.next(deadline - Date.now());
    if (message.setupComplete !== undefined) return socket;
    if (message.error) throw new Error(redact(message.error.message ?? "Gemini Live rejected setup."));
  }
  socket.close();
  throw new Error("Gemini Live setupComplete timed out.");
}

async function synthesize(apiKey, model, voice, text) {
  const url = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
  const socket = await connectLive(url, {
    model: `models/${model}`,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
    systemInstruction: {
      parts: [{ text: "Speak the user's words exactly, in the same language, with no introduction and no extra words." }],
    },
  });
  const pieces = [];
  let rate = 24000;
  try {
    socket.send({
      clientContent: {
        turns: [{ role: "user", parts: [{ text }] }],
        turnComplete: true,
      },
    });
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const message = await socket.next(Math.max(1, deadline - Date.now()));
      const parts = message.serverContent?.modelTurn?.parts;
      if (Array.isArray(parts)) {
        for (const part of parts) {
          const inline = part?.inlineData;
          if (!inline?.data) continue;
          rate = sampleRateFromMime(inline.mimeType);
          pieces.push(pcmFromBase64(inline.data));
        }
      }
      if (message.serverContent?.turnComplete === true) break;
    }
  } finally {
    socket.close();
  }
  if (!pieces.length) throw new Error(`No speech audio returned for synthesis (${text.length} chars).`);
  return resampleLinear(concatInt16(pieces), rate, INPUT_RATE);
}

function directUrl(apiKey) {
  return `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;
}

function constrainedUrl(token) {
  return `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`;
}

async function measureTurn({ url, setup, pcm, profile, scenario, path }) {
  const detection = geminiLiveAutomaticActivityDetection(profile);
  const socket = await connectLive(url, setup);
  const activityEnds = [];
  let firstAudioAt = null;
  let toolCallAt = null;
  const messageShapes = [];
  const started = performance.now();
  let lastSpeechSentAt = null;
  let samplesSent = 0;
  let stopReading = false;
  const speechSamples = pcm.length;
  const tailSamples = Math.round(INPUT_RATE * TAIL_MS / 1000);
  const totalSamples = speechSamples + tailSamples;
  const postSpeechActivity = () => lastSpeechSentAt !== null && activityEnds.some((stamp) => stamp >= lastSpeechSentAt);

  const reader = (async () => {
    while (!stopReading) {
      let message;
      try {
        message = await socket.next(500);
      } catch (error) {
        if (stopReading) return;
        if (String(error?.message ?? "").includes("timed out")) continue;
        return;
      }
      const now = performance.now();
      if (messageShapes.length < 6) messageShapes.push(Object.keys(message).slice(0, 8).join(","));
      const activityType = String(message.voiceActivity?.type ?? "").trim().toUpperCase();
      if (activityType === "ACTIVITY_END") activityEnds.push(now);
      if (!toolCallAt && message.toolCall) toolCallAt = now;
      const parts = message.serverContent?.modelTurn?.parts;
      if (!firstAudioAt && Array.isArray(parts) && parts.some((part) => part?.inlineData?.data)) {
        firstAudioAt = now;
      }
    }
  })();

  try {
    let chunkIndex = 0;
    const paceStart = performance.now();
    while (samplesSent < totalSamples) {
      if (samplesSent >= speechSamples && postSpeechActivity() && firstAudioAt !== null) break;
      if (performance.now() - started > 35000) break;
      const target = paceStart + chunkIndex * CHUNK_MS;
      const wait = target - performance.now();
      if (wait > 1) await sleep(wait);
      const chunk = new Int16Array(CHUNK_SAMPLES);
      for (let i = 0; i < CHUNK_SAMPLES && samplesSent + i < totalSamples; i += 1) {
        const source = samplesSent + i;
        chunk[i] = source < pcm.length ? pcm[source] : 0;
      }
      const bytes = Buffer.alloc(chunk.length * 2);
      for (let i = 0; i < chunk.length; i += 1) bytes.writeInt16LE(chunk[i], i * 2);
      socket.send({
        realtimeInput: {
          audio: { data: bytes.toString("base64"), mimeType: "audio/pcm;rate=16000" },
        },
      });
      samplesSent += CHUNK_SAMPLES;
      chunkIndex += 1;
      if (lastSpeechSentAt === null && samplesSent >= speechSamples) lastSpeechSentAt = performance.now();
    }
    const quietDeadline = performance.now() + 800;
    while (performance.now() < quietDeadline && !(postSpeechActivity() && firstAudioAt !== null)) await sleep(40);
  } finally {
    stopReading = true;
    socket.close();
    await Promise.race([reader, sleep(200)]);
  }

  const activityEndAt = activityEnds.find((stamp) => stamp >= (lastSpeechSentAt ?? Infinity)) ?? activityEnds[0] ?? null;
  const earlyActivityEnds = activityEnds.filter((stamp) => lastSpeechSentAt !== null && stamp < lastSpeechSentAt).length;
  const prematureAudio = firstAudioAt !== null && lastSpeechSentAt !== null && firstAudioAt < lastSpeechSentAt;
  const missedActivityEnd = activityEndAt === null || (lastSpeechSentAt !== null && activityEndAt < lastSpeechSentAt);
  const completed = lastSpeechSentAt !== null && activityEndAt !== null && activityEndAt >= lastSpeechSentAt;
  const delta = (stamp) => (stamp === null || lastSpeechSentAt === null ? null : Math.round(stamp - lastSpeechSentAt));
  return {
    path,
    profile,
    scenario: scenario.id,
    language: scenario.language,
    kind: scenario.kind,
    speechMs: Math.round(pcm.length / INPUT_RATE * 1000),
    silenceDurationMs: detection.silenceDurationMs,
    endOfSpeechSensitivity: detection.endOfSpeechSensitivity,
    browserSilenceTimerMs: BROWSER_SILENCE_TIMER_MS,
    last_guest_audio_to_activity_end: completed ? delta(activityEndAt) : null,
    browser_silence_to_activity_end: completed ? delta(activityEndAt) - BROWSER_SILENCE_TIMER_MS : null,
    activity_end_to_first_audio: completed && firstAudioAt !== null && firstAudioAt >= activityEndAt
      ? Math.round(firstAudioAt - activityEndAt)
      : null,
    last_guest_audio_to_first_audio: completed && firstAudioAt !== null && firstAudioAt >= lastSpeechSentAt
      ? delta(firstAudioAt)
      : null,
    premature: earlyActivityEnds > 0 || prematureAudio,
    earlyActivityEnds,
    missedActivityEnd: !completed,
    activityEndCount: activityEnds.length,
    toolCallBeforeAudio: toolCallAt !== null && (firstAudioAt === null || toolCallAt <= firstAudioAt),
    messageShapes: [...new Set(messageShapes)],
  };
}

async function buildStimulus(apiKey, model, voice, scenario, cache) {
  const pieces = [];
  for (const part of scenario.parts) {
    if (part.silenceMs) {
      pieces.push(silenceSamples(part.silenceMs));
      continue;
    }
    if (!cache.has(part.text)) {
      cache.set(part.text, await synthesize(apiKey, model, voice, part.text));
      await sleep(200);
    }
    pieces.push(cache.get(part.text));
  }
  return concatInt16(pieces);
}

function groupSummary(runs) {
  const keys = [...new Set(runs.map((run) => `${run.path}|${run.profile}|${run.scenario}`))];
  return keys.map((key) => {
    const rows = runs.filter((run) => `${run.path}|${run.profile}|${run.scenario}` === key);
    const completed = rows.filter((run) => !run.premature && !run.missedActivityEnd);
    return {
      path: rows[0].path,
      profile: rows[0].profile,
      scenario: rows[0].scenario,
      language: rows[0].language,
      kind: rows[0].kind,
      runs: rows.length,
      premature: rows.filter((run) => run.premature).length,
      missedActivityEnd: rows.filter((run) => run.missedActivityEnd).length,
      toolCallBeforeAudio: rows.filter((run) => run.toolCallBeforeAudio).length,
      last_guest_audio_to_activity_end: summarize(completed.map((run) => run.last_guest_audio_to_activity_end)),
      browser_silence_to_activity_end: summarize(completed.map((run) => run.browser_silence_to_activity_end)),
      activity_end_to_first_audio: summarize(completed.map((run) => run.activity_end_to_first_audio)),
      last_guest_audio_to_first_audio: summarize(completed.map((run) => run.last_guest_audio_to_first_audio)),
    };
  });
}

async function acceptToken(apiKey, model, voice, profile) {
  const secret = await createGeminiRealtimeClientSecret(apiKey, {
    realtimeModel: model,
    realtimeVoice: voice,
  }, profile);
  return {
    profile,
    accepted: true,
    vadProfile: secret.vadProfile,
    vadSilenceDurationMs: secret.vadSilenceDurationMs,
    vadEndOfSpeechSensitivity: secret.vadEndOfSpeechSensitivity,
    model: secret.model,
  };
}

async function main() {
  loadEnv();
  const apiKey = String(process.env.GEMINI_API_KEY ?? "").trim();
  if (!apiKey) {
    console.error("GEMINI_API_KEY is required.");
    process.exit(2);
  }
  const model = process.env.GEMINI_REALTIME_MODEL || GEMINI_LIVE_DEFAULT_MODEL;
  const voice = process.env.GEMINI_REALTIME_VOICE || GEMINI_LIVE_DEFAULT_VOICE;
  const scenarios = PROBE ? SCENARIOS.filter((scenario) => scenario.id === "short-en") : SCENARIOS;
  const repeats = PROBE ? 1 : REPEATS;
  const tokenChecks = [];
  for (const profile of ["baseline", "experimental"]) {
    try {
      tokenChecks.push(await acceptToken(apiKey, model, voice, profile));
    } catch (error) {
      tokenChecks.push({ profile, accepted: false, error: redact(error?.message ?? error) });
    }
  }

  const cache = new Map();
  const stimuli = new Map();
  const synthesisErrors = [];
  for (const scenario of scenarios) {
    try {
      stimuli.set(scenario.id, await buildStimulus(apiKey, model, voice, scenario, cache));
      console.log(`synthesized ${scenario.id} ${Math.round(stimuli.get(scenario.id).length / INPUT_RATE * 1000)}ms`);
    } catch (error) {
      synthesisErrors.push({ scenario: scenario.id, error: redact(error?.message ?? error) });
      console.error(`synthesis failed ${scenario.id}: ${redact(error?.message ?? error)}`);
    }
  }

  const runs = [];
  for (const profile of ["baseline", "experimental"]) {
    if (!tokenChecks.find((check) => check.profile === profile && check.accepted)) continue;
    for (const scenario of scenarios) {
      const pcm = stimuli.get(scenario.id);
      if (!pcm) continue;
      for (let repeat = 0; repeat < repeats; repeat += 1) {
        try {
          const run = await measureTurn({
            url: directUrl(apiKey),
            setup: {
              model: `models/${model}`,
              generationConfig: {
                responseModalities: ["AUDIO"],
                speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
              },
              systemInstruction: {
                parts: [{ text: "Reply with one short spoken word after the guest finishes speaking. Do not call tools." }],
              },
              realtimeInputConfig: {
                automaticActivityDetection: geminiLiveAutomaticActivityDetection(profile),
              },
            },
            pcm,
            profile,
            scenario,
            path: "direct-setup",
          });
          runs.push({ ...run, repeat });
          console.log(`${profile} ${scenario.id} #${repeat + 1} activity ${run.last_guest_audio_to_activity_end} audio ${run.last_guest_audio_to_first_audio} premature ${run.premature} missed ${run.missedActivityEnd}`);
        } catch (error) {
          runs.push({
            path: "direct-setup",
            profile,
            scenario: scenario.id,
            language: scenario.language,
            kind: scenario.kind,
            repeat,
            error: redact(error?.message ?? error),
            premature: false,
            missedActivityEnd: true,
          });
          console.error(`${profile} ${scenario.id} #${repeat + 1} failed: ${redact(error?.message ?? error)}`);
        }
        await sleep(250);
      }
    }
  }

  const constrainedScenario = stimuli.get("short-en") ? scenarios.find((scenario) => scenario.id === "short-en") : null;
  if (constrainedScenario) {
    for (const profile of ["baseline", "experimental"]) {
      if (!tokenChecks.find((check) => check.profile === profile && check.accepted)) continue;
      const constrainedRepeats = PROBE ? 1 : Math.min(2, repeats);
      for (let repeat = 0; repeat < constrainedRepeats; repeat += 1) {
        try {
          const secret = await createGeminiRealtimeClientSecret(apiKey, {
            realtimeModel: model,
            realtimeVoice: voice,
            defaultLanguage: "en",
            startLanguage: "en",
          }, profile);
          const run = await measureTurn({
            url: constrainedUrl(secret.clientSecret),
            setup: { model: `models/${secret.model}` },
            pcm: stimuli.get("short-en"),
            profile,
            scenario: constrainedScenario,
            path: "constrained-token",
          });
          runs.push({ ...run, repeat });
          console.log(`constrained ${profile} short-en #${repeat + 1} activity ${run.last_guest_audio_to_activity_end} audio ${run.last_guest_audio_to_first_audio} tools ${run.toolCallBeforeAudio} premature ${run.premature} missed ${run.missedActivityEnd}`);
        } catch (error) {
          runs.push({
            path: "constrained-token",
            profile,
            scenario: "short-en",
            language: "en",
            kind: "short",
            repeat,
            error: redact(error?.message ?? error),
            premature: false,
            missedActivityEnd: true,
          });
          console.error(`constrained ${profile} short-en #${repeat + 1} failed: ${redact(error?.message ?? error)}`);
        }
        await sleep(250);
      }
    }
  }

  const report = {
    measuredAt: new Date().toISOString(),
    model,
    voice,
    repeats,
    probe: PROBE,
    browserSilenceTimerMs: BROWSER_SILENCE_TIMER_MS,
    note: "Direct sessions isolate end-of-speech with no tools. Constrained sessions use the production locked token, including waiter tools. The browser timer is not changed and does not stop audio upload. Latencies are client-observed and include network.",
    tokenChecks,
    synthesisErrors,
    summary: groupSummary(runs),
    runs,
  };
  const outDir = resolve(root, ".run", "logs");
  mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, PROBE ? "gemini-live-vad-experiment-probe.json" : "gemini-live-vad-experiment.json");
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(`wrote ${outPath}`);
  for (const row of report.summary) {
    const activity = row.last_guest_audio_to_activity_end;
    const audio = row.last_guest_audio_to_first_audio;
    console.log(`${row.path} ${row.profile} ${row.scenario} n=${activity.n} activityMedian=${activity.median} activityP95=${activity.p95} audioMedian=${audio.median} audioP95=${audio.p95} premature=${row.premature} missed=${row.missedActivityEnd}`);
  }
}

main().catch((error) => {
  console.error(redact(error?.stack ?? error));
  process.exit(1);
});
