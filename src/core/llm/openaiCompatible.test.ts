import { describe, expect, it } from "vitest";
import { LlmError, type JsonRequest, type ProviderConfig } from "../../contracts/llm";
import { createOpenAiCompatibleClient } from "./openaiCompatible";

const config: ProviderConfig = {
  kind: "openai-compatible",
  apiKey: "sk-test-key",
  model: "local-model",
  baseUrl: "https://llm.example.test/v1//",
};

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

interface Call {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function completion(content: unknown, extra: Record<string, unknown> = {}, choice: Record<string, unknown> = {}) {
  return {
    model: "served-model",
    choices: [{ index: 0, message: { role: "assistant", content, ...extra }, finish_reason: "stop", ...choice }],
    usage: { prompt_tokens: 12, completion_tokens: 5 },
  };
}

function scripted(replies: (Response | Error)[]) {
  const calls: Call[] = [];
  const fakeFetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      init: init ?? {},
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    });
    const next = replies[Math.min(calls.length - 1, replies.length - 1)];
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next?.clone());
  }) as typeof fetch;
  return { calls, fakeFetch };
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

describe("createOpenAiCompatibleClient request", () => {
  it("posts to baseUrl without trailing slashes plus /chat/completions, with the key", async () => {
    const { calls, fakeFetch } = scripted([jsonResponse(completion('{"verdict":"bad"}'))]);
    await createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("https://llm.example.test/v1/chat/completions");
    expect(calls[0]?.init.method).toBe("POST");
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["Authorization"]).toBe("Bearer sk-test-key");
  });

  it("asks for a JSON schema reply and repeats the schema in the system message", async () => {
    const { calls, fakeFetch } = scripted([jsonResponse(completion('{"verdict":"bad"}'))]);
    await createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request);

    const body = calls[0]?.body;
    expect(body?.["model"]).toBe("local-model");
    expect(body?.["response_format"]).toEqual({
      type: "json_schema",
      json_schema: { name: "verdict_reply", schema, strict: true },
    });
    const messages = body?.["messages"] as { role: string; content: string }[];
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content.startsWith("Judge the answer.")).toBe(true);
    expect(messages[0]?.content).toContain(JSON.stringify(schema));
    expect(messages[0]?.content).toMatch(/one JSON object/i);
    expect(messages[1]).toEqual({ role: "user", content: "Item 1: the answer was wrong." });
  });

  it("sends no max_tokens and no sampling fields", async () => {
    const { calls, fakeFetch } = scripted([jsonResponse(completion('{"verdict":"bad"}'))]);
    await createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json({
      ...request,
      maxTokens: 500,
      effort: "high",
    });
    const keys = Object.keys(calls[0]?.body ?? {});
    for (const forbidden of ["max_tokens", "max_completion_tokens", "temperature", "top_p", "top_k", "reasoning_effort"]) {
      expect(keys).not.toContain(forbidden);
    }
  });

  it("retries once without response_format after a 400", async () => {
    const { calls, fakeFetch } = scripted([
      jsonResponse({ error: { message: "response_format is not supported" } }, 400),
      jsonResponse(completion('{"verdict":"bad"}')),
    ]);
    const result = await createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request);

    expect(result.value).toEqual({ verdict: "bad" });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.body["response_format"]).toBeDefined();
    expect(calls[1]?.body["response_format"]).toBeUndefined();
    expect(calls[1]?.body["messages"]).toEqual(calls[0]?.body["messages"]);
  });

  it("also retries after a 422, and a second failure is final", async () => {
    const { calls, fakeFetch } = scripted([
      jsonResponse({ detail: "bad" }, 422),
      jsonResponse({ error: { message: "model not found" } }, 400),
    ]);
    const error = await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(calls).toHaveLength(2);
    expect(error.kind).toBe("http");
    expect(error.status).toBe(400);
    expect(error.message).toContain("model not found");
  });

  it("does not retry other statuses", async () => {
    const { calls, fakeFetch } = scripted([jsonResponse({}, 500)]);
    await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(calls).toHaveLength(1);
  });
});

describe("createOpenAiCompatibleClient reply", () => {
  it("returns the parsed value, the served model and the usage", async () => {
    const { fakeFetch } = scripted([jsonResponse(completion('{"verdict":"good"}'))]);
    const result = await createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request);
    expect(result).toEqual({
      value: { verdict: "good" },
      model: "served-model",
      usage: { inputTokens: 12, outputTokens: 5 },
    });
  });

  it("falls back to the configured model and omits usage when the reply has neither", async () => {
    const { fakeFetch } = scripted([
      jsonResponse({ choices: [{ message: { content: '{"verdict":"good"}' }, finish_reason: "stop" }] }),
    ]);
    const result = await createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request);
    expect(result.model).toBe("local-model");
    expect(result.usage).toBeUndefined();
  });

  it("reads JSON out of a Markdown fence", async () => {
    const { fakeFetch } = scripted([jsonResponse(completion('Here:\n```json\n{"verdict":"bad"}\n```'))]);
    const result = await createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request);
    expect(result.value).toEqual({ verdict: "bad" });
  });

  it("joins content given as an array of parts", async () => {
    const parts = [
      { type: "text", text: '{"verdict":' },
      { type: "text", text: '"bad"}' },
    ];
    const { fakeFetch } = scripted([jsonResponse(completion(parts))]);
    const result = await createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request);
    expect(result.value).toEqual({ verdict: "bad" });
  });

  it("maps a refusal field and a content_filter finish to refusal", async () => {
    const refused = scripted([jsonResponse(completion(null, { refusal: "I can't help with that." }))]);
    expect((await failure(createOpenAiCompatibleClient(config, { fetch: refused.fakeFetch }).json(request))).kind).toBe(
      "refusal",
    );

    const filtered = scripted([jsonResponse(completion("", {}, { finish_reason: "content_filter" }))]);
    expect((await failure(createOpenAiCompatibleClient(config, { fetch: filtered.fakeFetch }).json(request))).kind).toBe(
      "refusal",
    );
  });

  it("maps finish_reason length to truncated", async () => {
    const { fakeFetch } = scripted([jsonResponse(completion('{"verdict":', {}, { finish_reason: "length" }))]);
    const error = await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(error.kind).toBe("truncated");
  });

  it("maps text with no JSON in it to bad-output", async () => {
    const { fakeFetch } = scripted([jsonResponse(completion("I think the answer is wrong."))]);
    const error = await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(error.kind).toBe("bad-output");
  });

  it("maps a 2xx body that is not JSON, or has no choices, to bad-output", async () => {
    const html = scripted([new Response("<html>proxy login</html>", { status: 200 })]);
    expect((await failure(createOpenAiCompatibleClient(config, { fetch: html.fakeFetch }).json(request))).kind).toBe(
      "bad-output",
    );

    const empty = scripted([jsonResponse({ choices: [] })]);
    expect((await failure(createOpenAiCompatibleClient(config, { fetch: empty.fakeFetch }).json(request))).kind).toBe(
      "bad-output",
    );
  });
});

describe("createOpenAiCompatibleClient errors", () => {
  it.each([
    [401, "auth"],
    [403, "auth"],
    [429, "rate-limit"],
  ])("maps HTTP %i to %s", async (status, kind) => {
    const { fakeFetch } = scripted([jsonResponse({ error: { message: "nope" } }, status)]);
    const error = await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
  });

  it("maps another status to http with the status and the endpoint's message", async () => {
    const { fakeFetch } = scripted([jsonResponse({ error: { message: "upstream exploded" } }, 502)]);
    const error = await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(error.kind).toBe("http");
    expect(error.status).toBe(502);
    expect(error.message).toContain("upstream exploded");
  });

  it("maps a non-JSON error body to http without a message from it", async () => {
    const { fakeFetch } = scripted([new Response("Bad gateway", { status: 502 })]);
    const error = await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(error.kind).toBe("http");
    expect(error.status).toBe(502);
  });

  it("maps a rejected fetch to network, naming the host and CORS", async () => {
    const { fakeFetch } = scripted([new TypeError("Failed to fetch")]);
    const error = await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(error.kind).toBe("network");
    expect(error.message).toContain("llm.example.test");
    expect(error.message).toMatch(/offline/i);
    expect(error.message).toMatch(/CORS/);
  });

  it("maps an AbortError from fetch to aborted", async () => {
    const { fakeFetch } = scripted([new DOMException("The operation was aborted.", "AbortError")]);
    const error = await failure(createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json(request));
    expect(error.kind).toBe("aborted");
  });

  it("maps an already aborted signal to aborted without sending anything", async () => {
    const { calls, fakeFetch } = scripted([jsonResponse(completion('{"verdict":"bad"}'))]);
    const controller = new AbortController();
    controller.abort();
    const error = await failure(
      createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json({ ...request, signal: controller.signal }),
    );
    expect(error.kind).toBe("aborted");
    expect(calls).toHaveLength(0);
  });

  it("maps a signal aborted during the request to aborted, even if fetch rejects with something else", async () => {
    const controller = new AbortController();
    const fakeFetch = (() => {
      controller.abort();
      return Promise.reject(new TypeError("terminated"));
    }) as typeof fetch;
    const error = await failure(
      createOpenAiCompatibleClient(config, { fetch: fakeFetch }).json({ ...request, signal: controller.signal }),
    );
    expect(error.kind).toBe("aborted");
  });
});
