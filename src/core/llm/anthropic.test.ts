import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LlmError, type JsonRequest, type ProviderConfig } from "../../contracts/llm";
import { createAnthropicClient } from "./anthropic";

// The SDK also reads these in Node. A developer's shell can set them, and they would
// replace the headers and the URL these tests assert on.
beforeEach(() => {
  for (const name of ["ANTHROPIC_CUSTOM_HEADERS", "ANTHROPIC_BASE_URL", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) {
    vi.stubEnv(name, undefined);
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["verdict"],
  properties: { verdict: { type: "string" } },
};

const request: JsonRequest = {
  system: "Judge the answer.",
  user: "Item 1: the answer was wrong.",
  schema,
  schemaName: "verdict_reply",
};

function configFor(model: string): ProviderConfig {
  return { kind: "anthropic", apiKey: "sk-ant-test-key", model };
}

interface Call {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

function messageBody(overrides: Record<string, unknown> = {}) {
  return {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-served",
    content: [{ type: "text", text: '{"verdict":"bad"}' }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 21, output_tokens: 8 },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function scripted(reply: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : undefined;
    const bodyText = init?.body ?? (request ? await request.text() : "{}");
    calls.push({
      url: request?.url ?? String(input),
      headers: new Headers(init?.headers ?? request?.headers),
      body: JSON.parse(String(bodyText)) as Record<string, unknown>,
    });
    return reply();
  }) as typeof fetch;
  return { calls, fakeFetch };
}

function clientFor(model: string, fakeFetch: typeof fetch) {
  return createAnthropicClient(configFor(model), { fetch: fakeFetch, maxRetries: 0 });
}

async function failure(promise: Promise<unknown>): Promise<LlmError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(LlmError);
    return error as LlmError;
  }
  throw new Error("expected json() to reject");
}

describe("createAnthropicClient request", () => {
  it("posts to /v1/messages with the key and the browser-access header", async () => {
    const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
    await clientFor("claude-opus-5-5", fakeFetch).json(request);

    expect(calls).toHaveLength(1);
    expect(new URL(calls[0]?.url ?? "").pathname.endsWith("/v1/messages")).toBe(true);
    // SDK 1.20 sends the key as a bearer token; older versions used x-api-key.
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer sk-ant-test-key");
    expect(calls[0]?.headers.get("anthropic-dangerous-direct-browser-access")).toBe("true");
  });

  it("sends the system prompt, the user turn and a JSON schema output format", async () => {
    const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
    await clientFor("claude-opus-5-5", fakeFetch).json(request);

    const body = calls[0]?.body;
    expect(body?.["model"]).toBe("claude-opus-5-5");
    expect(body?.["system"]).toBe("Judge the answer.");
    expect(body?.["messages"]).toEqual([{ role: "user", content: "Item 1: the answer was wrong." }]);
    expect(body?.["max_tokens"]).toBe(16000);
    const outputConfig = body?.["output_config"] as { format: unknown };
    expect(outputConfig.format).toEqual({ type: "json_schema", schema });
  });

  it("uses the requested max tokens", async () => {
    const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
    await clientFor("claude-opus-5-5", fakeFetch).json({ ...request, maxTokens: 900 });
    expect(calls[0]?.body["max_tokens"]).toBe(900);
  });

  it("sends effort, low by default, for a model that supports it", async () => {
    const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
    await clientFor("claude-opus-5-5", fakeFetch).json(request);
    await clientFor("claude-opus-5-5", fakeFetch).json({ ...request, effort: "high" });

    expect((calls[0]?.body["output_config"] as { effort?: string }).effort).toBe("low");
    expect((calls[1]?.body["output_config"] as { effort?: string }).effort).toBe("high");
  });

  it.each(["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-4-7", "claude-sonnet-4-6"])(
    "sends effort for %s",
    async (model) => {
      const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
      await clientFor(model, fakeFetch).json(request);
      expect((calls[0]?.body["output_config"] as { effort?: string }).effort).toBe("low");
    },
  );

  it("leaves effort out for an unknown model id", async () => {
    const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
    await clientFor("claude-legacy-1", fakeFetch).json(request);
    expect(calls[0]?.body["output_config"]).not.toHaveProperty("effort");
  });

  it("asks for server-side fallback on claude-opus-5-5 and sonnet 5.5", async () => {
    for (const model of ["claude-opus-5-5", "claude-sonnet-5-5"]) {
      const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
      await clientFor(model, fakeFetch).json(request);
      expect(calls[0]?.body["fallbacks"]).toBe("default");
      expect(calls[0]?.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    }
  });

  it("sends no fallbacks for claude-haiku-5-5", async () => {
    const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
    await clientFor("claude-haiku-5-5", fakeFetch).json(request);
    expect(calls[0]?.body).not.toHaveProperty("fallbacks");
    expect(calls[0]?.headers.get("anthropic-beta") ?? "").not.toContain("server-side-fallback");
  });

  it.each(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-legacy-1"])(
    "never sends sampling or thinking fields to %s",
    async (model) => {
      const { calls, fakeFetch } = scripted(() => jsonResponse(messageBody()));
      await clientFor(model, fakeFetch).json({ ...request, effort: "medium" });
      const keys = Object.keys(calls[0]?.body ?? {});
      for (const forbidden of ["temperature", "top_p", "top_k", "thinking"]) {
        expect(keys).not.toContain(forbidden);
      }
      const messages = calls[0]?.body["messages"] as { role: string }[];
      expect(messages.at(-1)?.role).toBe("user");
    },
  );
});

describe("createAnthropicClient reply", () => {
  it("returns the parsed value, the served model and the usage", async () => {
    const { fakeFetch } = scripted(() => jsonResponse(messageBody()));
    const result = await clientFor("claude-opus-5-5", fakeFetch).json(request);
    expect(result).toEqual({
      value: { verdict: "bad" },
      model: "claude-served",
      usage: { inputTokens: 21, outputTokens: 8 },
    });
  });

  it("joins text blocks and skips blocks of other types", async () => {
    const content = [
      { type: "thinking", thinking: "hmm", signature: "sig" },
      { type: "text", text: '{"verdict":' },
      { type: "text", text: '"good"}' },
    ];
    const { fakeFetch } = scripted(() => jsonResponse(messageBody({ content })));
    const result = await clientFor("claude-haiku-5-5", fakeFetch).json(request);
    expect(result.value).toEqual({ verdict: "good" });
  });

  it("maps stop_reason refusal to refusal, before reading content", async () => {
    const { fakeFetch } = scripted(() =>
      jsonResponse(messageBody({ stop_reason: "refusal", content: [{ type: "text", text: '{"verdict":"x"}' }] })),
    );
    const error = await failure(clientFor("claude-haiku-5-5", fakeFetch).json(request));
    expect(error.kind).toBe("refusal");
  });

  it("maps stop_reason max_tokens to truncated", async () => {
    const { fakeFetch } = scripted(() =>
      jsonResponse(messageBody({ stop_reason: "max_tokens", content: [{ type: "text", text: '{"verdict":' }] })),
    );
    const error = await failure(clientFor("claude-haiku-5-5", fakeFetch).json(request));
    expect(error.kind).toBe("truncated");
  });

  it("maps a reply with no JSON to bad-output", async () => {
    const { fakeFetch } = scripted(() =>
      jsonResponse(messageBody({ content: [{ type: "text", text: "I would rather not say." }] })),
    );
    const error = await failure(clientFor("claude-haiku-5-5", fakeFetch).json(request));
    expect(error.kind).toBe("bad-output");
  });
});

describe("createAnthropicClient errors", () => {
  function errorBody(type: string, message: string) {
    return { type: "error", error: { type, message } };
  }

  it("maps HTTP 401 to auth", async () => {
    const { fakeFetch } = scripted(() => jsonResponse(errorBody("authentication_error", "invalid x-api-key"), 401));
    const error = await failure(clientFor("claude-opus-5-5", fakeFetch).json(request));
    expect(error.kind).toBe("auth");
    expect(error.message).toBe("Anthropic rejected the API key.");
  });

  it("maps HTTP 403 to auth", async () => {
    const { fakeFetch } = scripted(() => jsonResponse(errorBody("permission_error", "no access"), 403));
    const error = await failure(clientFor("claude-opus-5-5", fakeFetch).json(request));
    expect(error.kind).toBe("auth");
  });

  it("maps HTTP 429 to rate-limit", async () => {
    const { fakeFetch } = scripted(() => jsonResponse(errorBody("rate_limit_error", "slow down"), 429));
    const error = await failure(clientFor("claude-opus-5-5", fakeFetch).json(request));
    expect(error.kind).toBe("rate-limit");
  });

  it("maps another HTTP error to http with its status", async () => {
    const { fakeFetch } = scripted(() => jsonResponse(errorBody("invalid_request_error", "bad schema"), 400));
    const error = await failure(clientFor("claude-opus-5-5", fakeFetch).json(request));
    expect(error.kind).toBe("http");
    expect(error.status).toBe(400);
  });

  it("maps a rejected fetch to network", async () => {
    const { fakeFetch } = scripted(() => Promise.reject(new TypeError("Failed to fetch")));
    const error = await failure(clientFor("claude-opus-5-5", fakeFetch).json(request));
    expect(error.kind).toBe("network");
  });

  it("maps an aborted signal to aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const { fakeFetch } = scripted(() => jsonResponse(messageBody()));
    const error = await failure(
      clientFor("claude-opus-5-5", fakeFetch).json({ ...request, signal: controller.signal }),
    );
    expect(error.kind).toBe("aborted");
  });
});
