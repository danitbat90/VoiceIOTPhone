import {
  GeminiLiveVoiceProvider,
  OpenAIRealtimeVoiceProvider,
  type RealtimeClientSecret,
  type VoiceProvider,
  type VoiceProviderHandlers,
  type VoiceSessionConfig,
} from "@voice-iot-waiter/ai-providers";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "./firebase";

async function getClientSecret(input: VoiceSessionConfig): Promise<RealtimeClientSecret> {
  const createSecret = httpsCallable<{ sessionId: string; mode: "NATIVE_LIVE" }, RealtimeClientSecret>(getFirebaseFunctions(), "createRealtimeClientSecret");
  const result = await createSecret({ sessionId: input.sessionId, mode: "NATIVE_LIVE" });
  return result.data;
}

class ConfiguredDeviceVoiceProvider implements VoiceProvider {
  readonly id = "CUSTOM" as const;
  private delegate: VoiceProvider | null = null;

  isConnected(): boolean { return this.delegate?.isConnected() ?? false; }

  async start(config: VoiceSessionConfig, handlers: VoiceProviderHandlers): Promise<void> {
    const secret = await getClientSecret(config);
    const startLanguage = String(secret.startLanguage ?? "").trim();
    if (startLanguage) handlers.onSessionLanguage?.(startLanguage);
    if (secret.provider === "OPENAI") {
      this.delegate = new OpenAIRealtimeVoiceProvider({ getClientSecret: async () => secret });
    } else if (secret.provider === "GEMINI") {
      const executeTool = httpsCallable<
        {
          sessionId: string;
          name: string;
          args: Record<string, unknown>;
          voiceTurnId?: string | null;
          callId?: string | null;
        },
        unknown
      >(getFirebaseFunctions(), "executeRealtimeVoiceTool");
      this.delegate = new GeminiLiveVoiceProvider({
        getClientSecret: async () => secret,
        executeTool: async (input) => (await executeTool({
          sessionId: input.sessionId,
          name: input.name,
          args: input.args,
          voiceTurnId: input.voiceTurnId ?? null,
          callId: input.callId ?? null,
        })).data,
      });
    } else {
      throw new Error(`Voice provider ${secret.provider} has no installed device adapter.`);
    }
    await this.delegate.start(config, handlers);
  }

  async stop(): Promise<void> {
    await this.delegate?.stop();
    this.delegate = null;
  }

  interrupt(): void { this.delegate?.interrupt(); }
  async speak(text: string, language?: string | null): Promise<void> { await this.delegate?.speak(text, language); }
}

export function createDeviceVoiceProvider(): VoiceProvider {
  return new ConfiguredDeviceVoiceProvider();
}
