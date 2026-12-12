import { describe, expect, it } from "vitest";
import type { JsonRequest, ProviderConfig } from "../../contracts/llm";
import { createClient } from "./client";

const request: JsonRequest = {
  system: "Reply with JSON.",
  user: "Hello",
  schema: { type: "object", additionalProperties: false, required: [], properties: {} },
  schemaName: "empty_reply",
};

function recordingFetch(urls: string[]): typeof fetch {
  return ((input: RequestInfo | URL) => {
    urls.push(input instanceof Request ? input.url : String(input));
    return Promise.resolve(
      new Response(
        JSON.stringify({
          model: "m",
          choices: [{ message: { content: "{}" }, finish_reason: "stop" }],
          id: "msg_1",
          type: "message",
          role: "assistant",
          content: [{ type: "text", text: "{}" }],
          stop_reason: "end_turn",
          usage: { input_tokens: 1, output_tokens: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
  }) as typeof fetch;
}

describe("createClient", () => {
  it("keeps the config it was given", () => {
    const config: ProviderConfig = { kind: "anthropic", apiKey: "k", model: "claude-haiku-5-5" };
    expect(createClient(config, { fetch: recordingFetch([]) }).config).toBe(config);
  });

  it("talks to the Anthropic messages endpoint for kind anthropic", async () => {
    const urls: string[] = [];
    const config: ProviderConfig = { kind: "anthropic", apiKey: "k", model: "claude-haiku-5-5" };
    await createClient(config, { fetch: recordingFetch(urls) }).json(request);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toContain("/v1/messages");
  });

  it("talks to the configured chat completions endpoint for kind openai-compatible", async () => {
    const urls: string[] = [];
    const config: ProviderConfig = {
      kind: "openai-compatible",
      apiKey: "k",
      model: "m",
      baseUrl: "https://llm.example.test/v1",
    };
    await createClient(config, { fetch: recordingFetch(urls) }).json(request);
    expect(urls).toEqual(["https://llm.example.test/v1/chat/completions"]);
  });
});
