import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { TOOL_TEXT_MAX } from "../../contracts/items";
import { chatgptExportParser } from "./chatgptExport";

const fixture = (path: string) =>
  readFileSync(new URL(`../../../tests/fixtures/parse/${path}`, import.meta.url), "utf8");

const exportText = fixture("chatgpt-export/conversations.json");

type Node = { id: string; message: unknown; parent: string | null; children: string[] };

/** A conversation whose nodes follow each other in the order given, from a null root. */
function chain(
  messages: { id: string; role: string; content: unknown; recipient?: string; name?: string }[],
): Record<string, Node> {
  const mapping: Record<string, Node> = {
    root: { id: "root", message: null, parent: null, children: [] },
  };
  let parent = "root";
  for (const m of messages) {
    mapping[parent]?.children.push(m.id);
    mapping[m.id] = {
      id: m.id,
      message: {
        id: m.id,
        author: { role: m.role, name: m.name ?? null },
        create_time: null,
        content: m.content,
        metadata: {},
        ...(m.recipient !== undefined ? { recipient: m.recipient } : {}),
      },
      parent,
      children: [],
    };
    parent = m.id;
  }
  return mapping;
}

const text = (s: string) => ({ content_type: "text", parts: [s] });

describe("chatgptExportParser.parse on a three-conversation export", () => {
  const result = chatgptExportParser.parse(exportText, "conversations.json");

  it("finds one item per answered prompt along the path the user saw", () => {
    expect(result.format).toBe("chatgpt-export");
    expect(result.items.map((i) => [i.conversationId, i.turn, i.prompt])).toEqual([
      [
        "6a1f0c2e-plain-hike",
        0,
        "I'm going on a two-day hike in the Alps in October. What should I pack?",
      ],
      ["6a1f0c2e-plain-hike", 1, "How much water should I carry?"],
      ["7b2e9d41-houseplant", 0, "What plant is this, and how often should I water it?"],
      ["7b2e9d41-houseplant", 1, "Its leaf tips are turning brown. Why?"],
      [
        "conv-3",
        0,
        "Here are my monthly electricity readings in kWh: 312, 298, 340, 365, 401, 389. What is the average, and which month was highest?",
      ],
      ["8c3f0a52-voice-egg", 0, "How long should I boil an egg for a soft yolk?"],
    ]);
  });

  it("reads a voice conversation from its audio transcriptions and counts the audio files as unsupported", () => {
    const voice = result.items.find((i) => i.conversationId === "8c3f0a52-voice-egg");

    expect(voice?.prompt).toBe("How long should I boil an egg for a soft yolk?");
    expect(voice?.response).toBe("Six minutes in boiling water, then straight into cold water.");
    expect(voice?.model).toBe("gpt-5-voice");
    const unsupported = result.warnings.find((w) => w.code === "unsupported-content");
    expect(unsupported?.count).toBe(3);
  });

  it("takes the regenerated answer on the current path, not its discarded sibling", () => {
    expect(result.items[2]?.response).toBe(
      "This looks like a peace lily (Spathiphyllum). Water it when the top 2 cm of soil is dry: about once a week in summer, every 10 to 14 days in winter.",
    );
    expect(result.items.some((i) => i.response.includes("Water it every day."))).toBe(false);
  });

  it("keeps response text verbatim, including its inner line breaks", () => {
    expect(result.items[0]?.response).toBe(
      "For two days in the Alps in October, pack for cold mornings and possible snow above 2000 m:\n\n- Warm layers: a fleece and an insulated jacket\n- A waterproof shell\n- Gloves and a hat\n- A headlamp, because it gets dark before 19:00",
    );
  });

  it("records the python call and its output as tools, and leaves thoughts out of the response", () => {
    expect(result.items[4]?.tools).toEqual([
      {
        kind: "call",
        name: "python",
        text: "readings = [312, 298, 340, 365, 401, 389]\nprint(sum(readings) / len(readings))\nprint(readings.index(max(readings)) + 1, max(readings))",
      },
      { kind: "result", name: "python", text: "350.8333333333333\n5 401" },
    ]);
    expect(result.items[4]?.response).toBe(
      "The average is about 350.8 kWh a month. The highest was month 5, at 401 kWh.",
    );
    expect(result.items[0]?.tools ?? []).toEqual([]);
  });

  it("takes each item's model and time from its own messages", () => {
    expect(result.items.map((i) => [i.model, i.timestamp])).toEqual([
      ["gpt-5-mini", "2026-10-14T18:02:11.000Z"],
      ["gpt-5-mini", "2026-10-14T18:02:40.000Z"],
      ["gpt-5", "2026-10-21T07:40:00.000Z"],
      ["gpt-5", "2026-10-21T07:41:12.000Z"],
      ["o4-mini", "2026-11-03T20:10:05.000Z"],
      ["gpt-5-voice", "2026-11-04T20:10:05.000Z"],
    ]);
  });

  it("describes each conversation, with custom instructions as its system prompt", () => {
    expect(result.conversations).toEqual([
      {
        id: "6a1f0c2e-plain-hike",
        title: "Packing list for a weekend hike",
        startedAt: "2026-10-14T18:02:10.750Z",
      },
      {
        id: "7b2e9d41-houseplant",
        title: "Houseplant care",
        startedAt: "2026-10-21T07:39:59.500Z",
        system:
          "The user provided the additional info about how they would like you to respond:\nAnswer briefly. Use metric units.",
      },
      { id: "conv-3", title: "Average electricity use", startedAt: "2026-11-03T20:10:00.000Z" },
      { id: "8c3f0a52-voice-egg", title: "Boiling an egg", startedAt: "2026-11-04T20:10:00.000Z" },
    ]);
  });

  it("reports the image and the unanswered prompt, each once with a count", () => {
    const byCode = Object.fromEntries(result.warnings.map((w) => [w.code, w.count]));
    expect(byCode).toEqual({ "unsupported-content": 3, "prompt-without-response": 1 });
    for (const w of result.warnings) expect(w.message).toMatch(/^[A-Z0-9][^\n]*\.$/);
  });
});

describe("chatgptExportParser.parse on edge cases", () => {
  it("follows the last child from the root when current_node is missing", () => {
    const mapping = chain([{ id: "u", role: "user", content: text("Pick a colour.") }]);
    for (const [id, answer] of [
      ["a-first", "Blue."],
      ["a-regenerated", "Green."],
    ] as const) {
      mapping.u?.children.push(id);
      mapping[id] = {
        id,
        message: { author: { role: "assistant" }, content: text(answer), metadata: {} },
        parent: "u",
        children: [],
      };
    }
    const result = chatgptExportParser.parse(JSON.stringify([{ title: "Colours", mapping }]));
    expect(result.items.map((i) => i.response)).toEqual(["Green."]);
  });

  it("accepts a single conversation object and treats only recipient all as a response", () => {
    const mapping = chain([
      { id: "u", role: "user", content: text("What is the weather in Oslo?") },
      {
        id: "call",
        role: "assistant",
        content: text('{"query": "weather Oslo"}'),
        recipient: "browser.search",
      },
      {
        id: "quote",
        role: "tool",
        name: "browser",
        content: { content_type: "tether_quote", title: "Forecast", text: "Oslo: 4 °C, light rain." },
      },
      { id: "a", role: "assistant", content: text("It is 4 °C with light rain."), recipient: "all" },
    ]);
    const result = chatgptExportParser.parse(
      JSON.stringify({ id: "single", title: "Weather", mapping, current_node: "a" }),
    );
    expect(result.items).toEqual([
      {
        prompt: "What is the weather in Oslo?",
        response: "It is 4 °C with light rain.",
        conversationId: "single",
        turn: 0,
        tools: [
          { kind: "call", name: "browser.search", text: '{"query": "weather Oslo"}' },
          { kind: "result", name: "browser", text: "Oslo: 4 °C, light rain." },
        ],
      },
    ]);
  });

  it("keeps a message the user sent before the answer came as part of the prompt it answers", () => {
    const mapping = chain([
      { id: "u1", role: "user", content: text("Do not contact Alice.") },
      { id: "u2", role: "user", content: text("Respond by email.") },
      { id: "a", role: "assistant", content: text("Understood: email only, and not to Alice.") },
    ]);
    const result = chatgptExportParser.parse(JSON.stringify({ id: "c", mapping, current_node: "a" }));
    expect(result.items.map((i) => i.prompt)).toEqual(["Do not contact Alice.\n\nRespond by email."]);
    expect(result.warnings.map((w) => w.code)).not.toContain("prompt-without-response");
  });

  it("does not attach the answer to a screenshot sent alone to the prompt before it", () => {
    const screenshot = {
      content_type: "multimodal_text",
      parts: [{ content_type: "image_asset_pointer", asset_pointer: "file-service://file-1", width: 800, height: 600 }],
    };
    const mapping = chain([
      { id: "u1", role: "user", content: text("What is 2+2?") },
      { id: "a1", role: "assistant", content: text("4") },
      { id: "u2", role: "user", content: screenshot },
      { id: "a2", role: "assistant", content: text("The screenshot shows a stack trace.") },
      { id: "u3", role: "user", content: text("And now?") },
      { id: "a3", role: "assistant", content: text("Now it passes.") },
    ]);
    const result = chatgptExportParser.parse(JSON.stringify([{ mapping }]));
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

  it("cuts long tool text to the limit and marks it as cut", () => {
    const longOutput = "7".repeat(TOOL_TEXT_MAX + 10);
    const mapping = chain([
      { id: "u", role: "user", content: text("Print a long number.") },
      {
        id: "c",
        role: "assistant",
        content: { content_type: "code", text: "print('7' * 2010)" },
        recipient: "python",
      },
      {
        id: "o",
        role: "tool",
        name: "python",
        content: { content_type: "execution_output", text: longOutput },
      },
      { id: "a", role: "assistant", content: text("Done.") },
    ]);
    const result = chatgptExportParser.parse(JSON.stringify([{ mapping }]));
    expect(result.items[0]?.tools?.[1]).toEqual({
      kind: "result",
      name: "python",
      text: "7".repeat(TOOL_TEXT_MAX),
      truncated: true,
    });
  });

  it("returns no items and a bad-record warning for broken or foreign JSON, without throwing", () => {
    for (const input of ['[{"title": "cut off', '{"messages": []}', "[1, 2]", "null"]) {
      const result = chatgptExportParser.parse(input, "conversations.json");
      expect(result.items).toEqual([]);
      expect(result.warnings).toEqual([expect.objectContaining({ code: "bad-record" })]);
    }
  });
});

describe("chatgptExportParser.detect", () => {
  it("is certain about a file named conversations.json that holds JSON", () => {
    expect(chatgptExportParser.detect(exportText, "conversations.json")).toBe(1);
  });

  it("recognises a pasted export from the head of the text", () => {
    const score = chatgptExportParser.detect(exportText);
    expect(score).toBeGreaterThanOrEqual(0.9);
    expect(score).toBeLessThan(1);
  });

  it("scores other formats 0", () => {
    expect(chatgptExportParser.detect(fixture("claude-code/session.jsonl"))).toBe(0);
    expect(
      chatgptExportParser.detect(JSON.stringify({ messages: [{ role: "user", content: "Hi" }] })),
    ).toBe(0);
    expect(chatgptExportParser.detect("User: hi\nAssistant: hello", "conversations.json")).toBe(0);
  });
});
