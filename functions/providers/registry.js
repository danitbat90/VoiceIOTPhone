import {
  AgentProviderNotConfiguredError,
  isAgentProviderConfigured as isOpenAiConfigured,
  runAgentProvider as runOpenAiAgent,
} from "../agent/provider.js";
import { isGeminiAgentConfigured, runGeminiAgent } from "./agent/gemini.js";

export { AgentProviderNotConfiguredError };

export function isAgentProviderConfigured(context = null) {
  const provider = String(context?.aiConfig?.provider ?? "OPENAI").toUpperCase();
  if (provider === "OPENAI") return isOpenAiConfigured();
  if (provider === "GEMINI") return isGeminiAgentConfigured();
  return false;
}

export async function runConfiguredAgentProvider(context, deps = {}) {
  const provider = String(context.aiConfig?.provider ?? "OPENAI").toUpperCase();
  if (provider === "OPENAI") return runOpenAiAgent(context, deps);
  if (provider === "GEMINI") return runGeminiAgent(context, deps);
  throw new AgentProviderNotConfiguredError(`Agent provider ${provider} has no installed adapter.`);
}
