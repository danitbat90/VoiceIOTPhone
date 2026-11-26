# Gemini Live end-of-speech profiles

Switching between the baseline and experimental end-of-speech profiles is one constant in `functions/providers/realtime/geminiLiveVad.js`.

The minted Live token locks `automaticActivityDetection`. The browser session sends the model id only, so changing the client setup does not change a live session. Set:

```js
export const GEMINI_LIVE_VAD_PROFILE = "baseline";
```

or:

```js
export const GEMINI_LIVE_VAD_PROFILE = "experimental";
```

| Profile | `endOfSpeechSensitivity` | `silenceDurationMs` |
|---|---|---|
| `baseline` | `END_SENSITIVITY_LOW` | `700` |
| `experimental` | `END_SENSITIVITY_HIGH` | `400` |

Both profiles keep `disabled: false`, `startOfSpeechSensitivity: "START_SENSITIVITY_LOW"`, and `prefixPaddingMs: 40`. Leave `BROWSER_SILENCE_TIMER_MS` at `650`. That timer only marks local silence. The browser keeps uploading audio.

After the constant change, update the assertions that name the active profile:

- `functions/providers/providers.test.js` — the default token test (`vadProfile`, `vadSilenceDurationMs`, `vadEndOfSpeechSensitivity`) and `assert.equal(GEMINI_LIVE_VAD_PROFILE, ...)`.
- `packages/ai-providers/src/geminiLive.test.ts` — `GEMINI_LIVE_VAD_PROFILE` and the setup `silenceDurationMs` / `endOfSpeechSensitivity` expects.

Leave the explicit `"baseline"` token test in place. It checks that baseline can still be requested directly.

Then run:

```bash
node --test providers/providers.test.js
```

from `functions/`, and:

```bash
npm test --workspace @voice-iot-waiter/ai-providers -- --run src/geminiLive.test.ts src/voiceLatency.test.ts
```

The Functions emulator reloads when `functions/` changes. Start a new voice session after that reload. An open Live socket keeps the token it was minted with. If the emulator log does not show the functions reloading, restart the app, then start voice again.

The first `voice_latency_vad_config` log should show the profile you set, its sensitivity, its silence duration, and `silenceTimerMs: 650`.
