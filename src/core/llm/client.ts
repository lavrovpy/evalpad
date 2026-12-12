import type { LlmClient, ProviderConfig } from "../../contracts/llm";
import { createAnthropicClient } from "./anthropic";
import { createOpenAiCompatibleClient } from "./openaiCompatible";

export function createClient(config: ProviderConfig, deps?: { fetch?: typeof fetch }): LlmClient {
  return config.kind === "anthropic" ? createAnthropicClient(config, deps) : createOpenAiCompatibleClient(config, deps);
}
