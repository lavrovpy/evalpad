import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOL_TEXT_MAX } from "../../contracts/items";
import { openaiMessagesParser as parser } from "./openaiMessages";

function fixture(name: string): string {
  return readFileSync(new URL(`../../../tests/fixtures/parse/openai-messages/${name}`, import.meta.url), "utf8");
}

function warning(result: ReturnType<typeof parser.parse>, code: string) {
  return result.warnings.find((w) => w.code === code);
}

function pairs(text: string): [string, string][] {
  return parser.parse(text).items.map((i) => [i.prompt, i.response]);
}

describe("openaiMessagesParser: one conversation", () => {
  it("reads an object with a messages array, with system, tool call, image and a trailing prompt", () => {
    const result = parser.parse(fixture("conversation-object.json"));
    expect(result.format).toBe("openai-messages");
    expect(result.conversations).toEqual([
      {
        id: "chat-7",
        title: "Cron expression help",
        model: "toy-model-2",
        system: "You are a careful shell tutor.\n\nKeep answers short.",
      },
    ]);
    expect(result.items).toHaveLength(3);
    expect(result.items[0]).toMatchObject({
      prompt: "What does 0 3 * * 1 mean in cron?",
      response: "It runs at 03:00 every Monday.",
      conversationId: "chat-7",
      turn: 0,
      model: "toy-model-2",
    });
    expect(result.items[0]?.tools).toBeUndefined();
    expect(result.items[1]).toMatchObject({
      prompt: "Check the disk usage of /var for me.",
      response: "I will look.\n\n/var uses 1.2 GB.",
      turn: 1,
      tools: [
        { kind: "call", name: "run_shell", text: '{"cmd":"du -sh /var"}' },
        { kind: "result", name: "run_shell", text: "1.2G\t/var" },
      ],
    });
    expect(result.items[2]).toMatchObject({
      prompt: "What is in this screenshot?",
      response: "I cannot see the image.",
      turn: 2,
    });
    expect(warning(result, "unsupported-content")).toMatchObject({ count: 1 });
    expect(warning(result, "prompt-without-response")).toMatchObject({ count: 1 });
    expect(warning(result, "bad-record")).toBeUndefined();
    expect(result.warnings).toHaveLength(2);
  });

  it("reads an array of message objects and the human/ai/model role names", () => {
    const result = parser.parse(fixture("message-array.json"));
    expect(result.items.map((i) => [i.prompt, i.response, i.conversationId, i.turn])).toEqual([
      ["Name a planet.", "Mars.", "conv-1", 0],
      ["Another.\nBigger.", "Jupiter.", "conv-1", 1],
    ]);
    expect(result.conversations).toEqual([{ id: "conv-1" }]);
    expect(result.warnings).toEqual([]);
  });

  it("reads JSONL with one message object per line as one conversation", () => {
    const result = parser.parse(fixture("message-lines.jsonl"));
    expect(result.conversations).toEqual([{ id: "conv-1", system: "Answer in French." }]);
    expect(result.items.map((i) => [i.prompt, i.response, i.turn])).toEqual([
      ["Hello", "Bonjour.", 0],
      ["Goodbye", "Au revoir.", 1],
    ]);
    expect(warning(parser.parse(fixture("message-lines.jsonl")), "prompt-without-response")).toMatchObject({ count: 1 });
  });

  it("reads Anthropic-style tool_use and tool_result blocks and counts an audio part", () => {
    const result = parser.parse(fixture("anthropic-blocks.json"));
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      prompt: "How many files are in /tmp?",
      response: "Counting.\n\nThere are 12.",
      tools: [
        { kind: "call", name: "count_files", text: '{"dir":"/tmp"}' },
        { kind: "result", name: "count_files", text: "12" },
      ],
    });
    expect(result.items[1]).toMatchObject({ prompt: "Play me the recording.", response: "I cannot play audio." });
    expect(warning(result, "unsupported-content")?.count).toBe(1);
  });

  it("takes a tool result's name from its own name field when no call matches, else empty", () => {
    const text = JSON.stringify({
      messages: [
        { role: "user", content: "go" },
        { role: "function", name: "lookup", content: "found" },
        { role: "tool", tool_call_id: "nope", content: "orphan" },
        { role: "assistant", content: "done" },
      ],
    });
    expect(parser.parse(text).items[0]?.tools).toEqual([
      { kind: "result", name: "lookup", text: "found" },
      { kind: "result", name: "", text: "orphan" },
    ]);
  });

  it("cuts a long tool text to TOOL_TEXT_MAX and marks it truncated", () => {
    const text = JSON.stringify({
      messages: [
        { role: "user", content: "dump it" },
        { role: "assistant", content: "ok", tool_calls: [{ id: "c", function: { name: "dump", arguments: "x".repeat(TOOL_TEXT_MAX + 50) } }] },
        { role: "tool", tool_call_id: "c", content: "short" },
      ],
    });
    const tools = parser.parse(text).items[0]?.tools;
    expect(tools?.[0]?.text).toHaveLength(TOOL_TEXT_MAX);
    expect(tools?.[0]?.truncated).toBe(true);
    expect(tools?.[1]?.truncated).toBeUndefined();
  });

  it("keeps the text inside a prompt untouched and trims only its ends", () => {
    const text = JSON.stringify([
      { role: "user", content: "  keep   the\n\n  spaces \n" },
      { role: "assistant", content: "\n reply\twith tab \n" },
    ]);
    expect(pairs(text)).toEqual([["keep   the\n\n  spaces", "reply\twith tab"]]);
  });

  it("keeps a message the user sent before the answer came as part of the prompt it answers", () => {
    const text = JSON.stringify([
      { role: "user", content: "Do not contact Alice." },
      { role: "user", content: "Respond by email." },
      { role: "assistant", content: "Understood." },
    ]);
    expect(pairs(text)).toEqual([["Do not contact Alice.\n\nRespond by email.", "Understood."]]);
  });

  it("does not start a prompt from a user message that holds only a tool result", () => {
    const result = parser.parse(fixture("anthropic-blocks.json"));
    expect(result.items.map((i) => i.prompt)).not.toContain("");
  });

  it("does not attach the answer to an image sent alone to the prompt before it", () => {
    const image = { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } };
    const result = parser.parse(
      JSON.stringify({
        messages: [
          { role: "user", content: "What is 2+2?" },
          { role: "assistant", content: "4" },
          { role: "user", content: [image] },
          { role: "assistant", content: "The screenshot shows a stack trace." },
          { role: "user", content: "And now?" },
          { role: "assistant", content: "Now it passes." },
        ],
      }),
    );
    expect(result.items.map((i) => [i.prompt, i.response, i.turn])).toEqual([
      ["What is 2+2?", "4", 0],
      ["And now?", "Now it passes.", 1],
    ]);
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: "unsupported-content", count: 1 }),
      {
        code: "response-without-prompt",
        count: 1,
        message: "1 answer to a message that held only an image or a file was skipped.",
      },
    ]);
  });

  it("keeps an image sent right after a prompt in the same turn, before any answer", () => {
    const image = { type: "image_url", image_url: { url: "data:image/png;base64,iVBORw0KGgo=" } };
    const text = JSON.stringify([
      { role: "user", content: "Why does this fail?" },
      { role: "user", content: [image] },
      { role: "assistant", content: "The import path is wrong." },
    ]);
    expect(pairs(text)).toEqual([["Why does this fail?", "The import path is wrong."]]);
  });

  it("reads a refusal from the message's refusal field and from a refusal part", () => {
    const envelope = JSON.stringify({
      messages: [{ role: "user", content: "How do I pick a lock?" }],
      response: {
        choices: [{ message: { role: "assistant", content: null, refusal: "I can't help with that." } }],
      },
    });
    const part = JSON.stringify([
      { role: "user", content: "How do I pick a lock?" },
      { role: "assistant", content: [{ type: "refusal", refusal: "I can't help with that." }] },
    ]);
    for (const text of [envelope, part]) {
      const result = parser.parse(text);
      expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
        ["How do I pick a lock?", "I can't help with that."],
      ]);
      expect(result.warnings).toEqual([]);
    }
  });
});

describe("openaiMessagesParser: several conversations", () => {
  it("reads an array of objects that each have a messages array", () => {
    const result = parser.parse(fixture("conversations-array.json"));
    expect(result.conversations).toEqual([{ id: "conv-1" }, { id: "conv-2", title: "Second chat" }]);
    expect(result.items.map((i) => [i.prompt, i.response, i.conversationId, i.turn])).toEqual([
      ["Capital of France?", "Paris.", "conv-1", 0],
      ["Capital of Peru?", "Lima.", "conv-2", 0],
    ]);
  });

  it("reads JSONL with one conversation per line, skipping blank lines and counting an invalid line", () => {
    const result = parser.parse(fixture("conversations.jsonl"));
    expect(result.items.map((i) => [i.prompt, i.conversationId])).toEqual([
      ["Square root of 81?", "conv-1"],
      ["Square root of 49?", "abc"],
      ["Square root of 4?", "conv-3"],
    ]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatchObject({ code: "bad-record", count: 1 });
  });
});

describe("openaiMessagesParser: envelopes", () => {
  it("appends response.choices[0].message to the request messages", () => {
    const result = parser.parse(fixture("envelope-request-response.json"));
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      prompt: "Write a limerick about tea.",
      response: "There once was a pot of Darjeeling.",
      model: "toy-model-1",
    });
  });

  it("appends a response, completion or output given as a string or a message object", () => {
    const result = parser.parse(fixture("envelope-completion.jsonl"));
    expect(result.items.map((i) => [i.prompt, i.response, i.conversationId])).toEqual([
      ["Say yes.", "Yes.", "conv-1"],
      ["Say no.", "No.", "conv-2"],
      ["Say maybe.", "Maybe.", "conv-3"],
    ]);
  });

  it("reads {input: {messages}, output}", () => {
    expect(pairs(fixture("envelope-input-output.json"))).toEqual([["Add 2 and 3.", "5"]]);
  });
});

describe("openaiMessagesParser: pair records", () => {
  it("reads an array of pair records with any prompt and response key", () => {
    const result = parser.parse(fixture("pairs.json"));
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
      ["Translate 'cat' to German.", "Katze."],
      ["Translate 'dog' to German.", "Hund."],
      ["Translate 'bird' to German.", "Vogel."],
    ]);
    expect(result.items[0]).toMatchObject({ model: "toy-model-1" });
    expect(result.items[0]?.conversationId).toBeUndefined();
    expect(result.items[2]?.conversationId).toBeUndefined();
    expect(warning(result, "prompt-without-response")?.count).toBe(1);
    expect(warning(result, "bad-record")?.count).toBe(1);
  });

  it("keeps a pair record's system text in a conversation of its own", () => {
    const result = parser.parse(fixture("pairs.json"));
    expect(result.items[1]?.conversationId).toBe("system-1");
    expect(result.conversations).toEqual([{ id: "system-1", system: "You translate single words." }]);
  });

  it("takes the instruction as the prompt in the instruction/input/output layout, followed by a non-empty input", () => {
    const text = JSON.stringify([
      {
        instruction: "Summarize the text",
        input: "The cat sat on the mat. It was warm.",
        output: "A cat rested on a warm mat.",
      },
      { instruction: "Name three colors", input: "", output: "Red, green, blue." },
    ]);
    const result = parser.parse(text);
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
      ["Summarize the text\n\nThe cat sat on the mat. It was warm.", "A cat rested on a warm mat."],
      ["Name three colors", "Red, green, blue."],
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("still takes input as the prompt when there is no instruction", () => {
    expect(pairs(JSON.stringify({ input: "Largest ocean?", output: "The Pacific." }))).toEqual([
      ["Largest ocean?", "The Pacific."],
    ]);
  });

  it("reads pair records one per JSONL line and a single pair object", () => {
    expect(pairs(fixture("pairs.jsonl"))).toEqual([
      ["Largest ocean?", "The Pacific."],
      ["Smallest ocean?", "The Arctic."],
    ]);
    expect(pairs(fixture("pair-single.json"))).toEqual([["Give one synonym for quick.", "Fast."]]);
    expect(parser.parse(fixture("pairs.jsonl")).conversations).toEqual([]);
  });
});

describe("openaiMessagesParser: bad input", () => {
  it("returns no items and one plain-sentence warning for text that is not JSON", () => {
    for (const text of [fixture("not-json.txt"), "hello world", "{"]) {
      const result = parser.parse(text);
      expect(result.items).toEqual([]);
      expect(result.warnings).toHaveLength(1);
      expect(result.warnings[0]?.code).toBe("bad-record");
      expect(result.warnings[0]?.message).toMatch(/\.$/);
    }
  });

  it("returns a warning for valid JSON that holds no messages", () => {
    for (const text of ['{"foo":1}', "[1,2]", "null", "42", '[{"role":"wizard","content":"x"}]']) {
      const result = parser.parse(text);
      expect(result.items).toEqual([]);
      expect(warning(result, "bad-record")).toBeDefined();
    }
  });

  it("returns a warning for empty input and survives a byte-order mark", () => {
    expect(parser.parse("").warnings[0]?.code).toBe("bad-record");
    const bom = "﻿" + JSON.stringify([{ prompt: "a", response: "b" }]);
    expect(pairs(bom)).toEqual([["a", "b"]]);
  });

  it("makes conversation ids unique when two records share one", () => {
    const text = [
      JSON.stringify({ id: "same", messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }] }),
      JSON.stringify({ id: "same", messages: [{ role: "user", content: "c" }, { role: "assistant", content: "d" }] }),
    ].join("\n");
    expect(parser.parse(text).conversations.map((c) => c.id)).toEqual(["same", "same-2"]);
  });
});

describe("openaiMessagesParser.detect", () => {
  it("scores 0.8 for message shapes and 0.6 for pair records", () => {
    for (const name of [
      "conversation-object.json",
      "message-array.json",
      "conversations-array.json",
      "conversations.jsonl",
      "message-lines.jsonl",
      "envelope-request-response.json",
      "envelope-completion.jsonl",
      "envelope-input-output.json",
      "anthropic-blocks.json",
    ]) {
      expect(parser.detect(fixture(name))).toBe(0.8);
    }
    for (const name of ["pairs.json", "pairs.jsonl", "pair-single.json"]) {
      expect(parser.detect(fixture(name))).toBe(0.6);
    }
  });

  it("scores 0 for text that does not start with { or [", () => {
    expect(parser.detect("User: hi\nAssistant: hello")).toBe(0);
    expect(parser.detect("prompt,response\nhi,hello")).toBe(0);
    expect(parser.detect("")).toBe(0);
    expect(parser.detect('  \n"messages" "role"')).toBe(0);
  });

  it("scores 0 for JSON with no message marks", () => {
    expect(parser.detect('{"foo": 1, "bar": [1, 2]}')).toBe(0);
  });

  it("scores 0 for a Claude Code transcript", () => {
    const line = JSON.stringify({
      parentUuid: null,
      sessionId: "s-1",
      type: "user",
      message: { role: "user", content: "hi" },
    });
    expect(parser.detect(line)).toBe(0);
  });

  it("scores an app log with a sessionId field and typed tool calls as messages", () => {
    const log = JSON.stringify({
      sessionId: "s1",
      messages: [
        { role: "user", content: "weather?" },
        {
          role: "assistant",
          content: null,
          tool_calls: [{ id: "c1", type: "function", function: { name: "get_weather", arguments: "{}" } }],
        },
        { role: "tool", tool_call_id: "c1", content: "sunny" },
        { role: "assistant", content: "It is sunny." },
      ],
    });
    expect(parser.detect(log)).toBe(0.8);
    expect(pairs(log)).toEqual([["weather?", "It is sunny."]]);
  });

  it("scores 0 for a ChatGPT export", () => {
    const text = JSON.stringify([
      {
        title: "t",
        mapping: { a: { message: { author: { role: "user" }, content: { parts: ["hi"] } } } },
        current_node: "a",
      },
    ]);
    expect(parser.detect(text)).toBe(0);
  });

  it("looks only at the head of a large input", () => {
    const big = '{"messages":[' + '{"role":"user","content":"x"},'.repeat(1_000_000) + "{}]}";
    const started = performance.now();
    expect(parser.detect(big)).toBe(0.8);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
