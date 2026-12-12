// Anthropic provider, through the official SDK. The SDK is imported on first use so it
// stays out of the app's first bundle.

import {
  LlmError,
  type JsonRequest,
  type JsonResponse,
  type LlmClient,
  type ProviderConfig,
} from "../../contracts/llm";
import type * as SdkModule from "@anthropic-ai/sdk";
import { extractJson } from "./extractJson";

type Sdk = typeof SdkModule;

const DEFAULT_MAX_TOKENS = 16000;
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

const EFFORT_MODEL_PREFIXES = [
  "claude-opus-5",
  "claude-opus-4-6",
  "claude-opus-4-7",
  "claude-opus-4-8",
  "claude-sonnet-5",
  "claude-sonnet-4-6",
  "claude-haiku-5",
  "claude-fable",
  "claude-mythos",
];

// claude-haiku-5-5 is left out on purpose: it has no server-side fallback, and the API
// rejects a fallbacks list on a model that lacks one.
const FALLBACK_MODEL_PREFIXES = ["claude-opus-5", "claude-sonnet-5-5", "claude-fable", "claude-mythos"];

function startsWithAny(model: string, prefixes: string[]): boolean {
  return prefixes.some((prefix) => model.startsWith(prefix));
}

export function createAnthropicClient(
  config: ProviderConfig,
  deps?: { fetch?: typeof fetch; maxRetries?: number },
): LlmClient {
  let sdk: Promise<Sdk> | undefined;
  const loadSdk = (): Promise<Sdk> => {
    sdk ??= import("@anthropic-ai/sdk").catch((error: unknown) => {
      sdk = undefined;
      throw error;
    });
    return sdk;
  };

  async function call(request: JsonRequest): Promise<JsonResponse> {
    let loaded: Sdk;
    try {
      loaded = await loadSdk();
    } catch {
      throw new LlmError("network", "Could not load the Anthropic client. Check your connection and retry.");
    }

    // The key is the visitor's own and never leaves their browser, which is what this flag asks the SDK to accept.
    const client = new loaded.Anthropic({
      apiKey: config.apiKey,
      dangerouslyAllowBrowser: true,
      fetch: deps?.fetch,
      maxRetries: deps?.maxRetries ?? 2,
    });

    const outputConfig = {
      format: { type: "json_schema" as const, schema: request.schema },
      ...(startsWithAny(config.model, EFFORT_MODEL_PREFIXES) ? { effort: request.effort ?? "low" } : {}),
    };
    const params = {
      model: config.model,
      max_tokens: request.maxTokens ?? DEFAULT_MAX_TOKENS,
      system: request.system,
      messages: [{ role: "user" as const, content: request.user }],
      output_config: outputConfig,
    };
    const options = { signal: request.signal };

    const response = startsWithAny(config.model, FALLBACK_MODEL_PREFIXES)
      ? await client.beta.messages.create({ ...params, betas: [FALLBACK_BETA], fallbacks: "default" }, options)
      : await client.messages.create(params, options);

    if (response.stop_reason === "refusal") {
      throw new LlmError("refusal", "The model declined this request.");
    }
    if (response.stop_reason === "max_tokens") {
      throw new LlmError("truncated", "The model's reply was cut off at its token limit.");
    }

    const text = response.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("");
    return {
      value: extractJson(text),
      model: response.model,
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
    };
  }

  return {
    config,
    async json(request) {
      try {
        return await call(request);
      } catch (error) {
        throw await toLlmError(error);
      }
    },
  };
}

async function toLlmError(error: unknown): Promise<LlmError> {
  if (error instanceof LlmError) return error;
  const { AuthenticationError, PermissionDeniedError, RateLimitError, APIUserAbortError, APIConnectionError, APIError } =
    await import("@anthropic-ai/sdk");

  if (error instanceof AuthenticationError || error instanceof PermissionDeniedError) {
    return new LlmError("auth", "Anthropic rejected the API key.", error.status);
  }
  if (error instanceof RateLimitError) {
    return new LlmError("rate-limit", "Anthropic says there have been too many requests. Wait a moment and retry.", 429);
  }
  if (error instanceof APIUserAbortError) {
    return new LlmError("aborted", "The request was cancelled.");
  }
  if (error instanceof APIConnectionError) {
    return new LlmError("network", "Could not reach Anthropic. Check your connection and retry.");
  }
  if (error instanceof APIError) {
    return new LlmError("http", `Anthropic answered with HTTP ${error.status ?? "error"}.`, error.status);
  }
  return new LlmError("network", "The request to Anthropic failed.");
}
