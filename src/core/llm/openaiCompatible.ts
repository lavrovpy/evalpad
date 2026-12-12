// Client for any endpoint that speaks the OpenAI chat completions protocol. Many of them
// implement only part of it, so the request asks for little and the reader tolerates much.

import {
  LlmError,
  type JsonRequest,
  type JsonResponse,
  type LlmClient,
  type ProviderConfig,
} from "../../contracts/llm";
import { extractJson } from "./extractJson";

export function createOpenAiCompatibleClient(config: ProviderConfig, deps?: { fetch?: typeof fetch }): LlmClient {
  const baseUrl = (config.baseUrl ?? "").replace(/\/+$/, "");
  const url = `${baseUrl}/chat/completions`;

  async function post(body: unknown, signal: AbortSignal | undefined): Promise<Response> {
    const doFetch = deps?.fetch ?? fetch;
    try {
      return await doFetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal?.aborted === true || isAbortError(error)) {
        throw new LlmError("aborted", "The request was cancelled.");
      }
      throw new LlmError(
        "network",
        `Could not reach ${hostOf(url)}. The endpoint may be offline, or it may not allow requests from a browser (CORS).`,
      );
    }
  }

  async function json(request: JsonRequest): Promise<JsonResponse> {
    if (request.signal?.aborted === true) throw new LlmError("aborted", "The request was cancelled.");

    const withFormat = {
      model: config.model,
      messages: [
        { role: "system", content: systemContent(request) },
        { role: "user", content: request.user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: request.schemaName, schema: request.schema, strict: true },
      },
    };

    let response = await post(withFormat, request.signal);
    if (response.status === 400 || response.status === 422) {
      const { response_format: _dropped, ...withoutFormat } = withFormat;
      response = await post(withoutFormat, request.signal);
    }

    const text = await readBody(response, request.signal);
    if (!response.ok) throw await httpError(response.status, text);
    return readReply(text, config.model);
  }

  return {
    config,
    async json(request) {
      try {
        return await json(request);
      } catch (error) {
        if (error instanceof LlmError) throw error;
        throw new LlmError("network", `Could not read the reply from ${hostOf(url)}.`);
      }
    },
  };
}

function systemContent(request: JsonRequest): string {
  return (
    `${request.system}\n\n` +
    "Reply with one JSON object only: no prose and no code fence. It must match this JSON Schema:\n" +
    JSON.stringify(request.schema)
  );
}

async function readBody(response: Response, signal: AbortSignal | undefined): Promise<string> {
  try {
    return await response.text();
  } catch (error) {
    if (signal?.aborted === true || isAbortError(error)) {
      throw new LlmError("aborted", "The request was cancelled.");
    }
    throw new LlmError("network", "The connection dropped while the reply was arriving.");
  }
}

function httpError(status: number, text: string): LlmError {
  const detail = errorMessageOf(text);
  if (status === 401 || status === 403) {
    return new LlmError("auth", "The endpoint rejected the API key.", status);
  }
  if (status === 429) {
    return new LlmError("rate-limit", "The endpoint says there have been too many requests. Wait a moment and retry.", status);
  }
  const suffix = detail === undefined ? "" : `: ${detail}`;
  return new LlmError("http", `The endpoint answered with HTTP ${status}${suffix}`, status);
}

function errorMessageOf(text: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    const message = (parsed as { error?: { message?: unknown } } | null)?.error?.message;
    return typeof message === "string" && message !== "" ? message : undefined;
  } catch {
    return undefined;
  }
}

function readReply(text: string, fallbackModel: string): JsonResponse {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new LlmError("bad-output", "The endpoint answered with something that is not JSON.");
  }

  const reply = body as {
    model?: unknown;
    choices?: { message?: { content?: unknown; refusal?: unknown }; finish_reason?: unknown }[];
    usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
  } | null;
  const choice = Array.isArray(reply?.choices) ? reply.choices[0] : undefined;
  if (choice === undefined || choice === null || typeof choice !== "object") {
    throw new LlmError("bad-output", "The endpoint's reply has no choices.");
  }

  const refusal = choice.message?.refusal;
  if ((typeof refusal === "string" && refusal !== "") || choice.finish_reason === "content_filter") {
    throw new LlmError("refusal", "The model declined this request.");
  }
  if (choice.finish_reason === "length") {
    throw new LlmError("truncated", "The model's reply was cut off at its length limit.");
  }

  const value = extractJson(contentText(choice.message?.content));
  const usage = reply?.usage;
  return {
    value,
    model: typeof reply?.model === "string" && reply.model !== "" ? reply.model : fallbackModel,
    ...(typeof usage?.prompt_tokens === "number" && typeof usage.completion_tokens === "number"
      ? { usage: { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens } }
      : {}),
  };
}

function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part: unknown) => {
        const text = (part as { text?: unknown } | null)?.text;
        return typeof text === "string" ? text : "";
      })
      .join("");
  }
  return "";
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
