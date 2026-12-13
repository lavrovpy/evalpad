import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { ParseResult } from "../../contracts/items";
import { type JsonRequest, type LlmClient, LlmError } from "../../contracts/llm";
import { markWithModel } from "./markWithModel";

const fixture = (name: string) =>
  readFileSync(new URL(`../../../tests/fixtures/assist/${name}`, import.meta.url), "utf8");

type WireSpan = { start_line: number; end_line: number; starts_with: string; ends_with: string };

/** A span as the model sends it. */
const at = (start_line: number, end_line = start_line, starts_with = "", ends_with = ""): WireSpan => ({
  start_line,
  end_line,
  starts_with,
  ends_with,
});
/** A reply whose items all continue one chat; the first item of a paste always starts one. */
const reply = (...items: [WireSpan, WireSpan][]) => ({
  items: items.map(([prompt, response]) => ({ new_chat: false, prompt, response })),
});

/** A fake client that records each request and answers with the queued replies, in order. */
function scripted(...replies: unknown[]) {
  const requests: JsonRequest[] = [];
  const client: LlmClient = {
    config: { kind: "anthropic", apiKey: "sk-test", model: "claude-haiku-5-5" },
    json(request) {
      requests.push(request);
      if (replies.length === 0) throw new Error(`no reply queued for call ${requests.length}`);
      const next = replies.shift();
      if (next instanceof LlmError) return Promise.reject(next);
      return Promise.resolve({ value: next, model: "claude-haiku-5-5" });
    },
  };
  return { client, requests };
}

/** The numbered lines of a request's listing, as [number, shown text]. */
function listing(request: JsonRequest | undefined): [number, string][] {
  return (request?.user ?? "")
    .split("\n")
    .flatMap((line) => {
      const match = /^(\d+)\| (.*)$/.exec(line);
      return match ? [[Number(match[1]), match[2] ?? ""] as [number, string]] : [];
    });
}

const pairs = (result: ParseResult) => result.items.map((i) => [i.prompt, i.response]);

/** Lines from..to of `text`, joined as they are in it. */
const linesOf = (text: string, from: number, to: number) =>
  text.split("\n").slice(from - 1, to).join("\n");

/**
 * A paste of `count` lines where `lines` puts given text at given line numbers and every other
 * line is filler the model would not mark.
 */
function paste(count: number, lines: Record<number, string>) {
  return Array.from({ length: count }, (_, i) => lines[i + 1] ?? `note ${i + 1}: still the same answer`).join(
    "\n",
  );
}

describe("markWithModel", () => {
  it("marks a ChatGPT web paste: every prompt and response is the paste's own text", async () => {
    const input = fixture("chatgpt-web.txt");
    const { client, requests } = scripted(reply([at(2), at(4, 10)], [at(12), at(14)], [at(16), at(18)]));

    const { result, refusals, calls } = await markWithModel(input, client);

    expect(calls).toBe(1);
    expect(refusals).toEqual([]);
    expect(result.format).toBe("model-marked");
    expect(result.conversations).toEqual([{ id: "paste-1" }]);
    expect(result.warnings).toEqual([]);
    expect(pairs(result)).toEqual([
      ["What's a good name for a cat that only sleeps in the laundry basket?", linesOf(input, 4, 10)],
      [
        "no, just one. which of those is easiest to call out across a flat?",
        linesOf(input, 14, 14),
      ],
      ["Thanks!", "You're welcome. Say hi to Tumble from me."],
    ]);
    expect(result.items.map((i) => [i.conversationId, i.turn])).toEqual([
      ["paste-1", 0],
      ["paste-1", 1],
      ["paste-1", 2],
    ]);
    expect(listing(requests[0]).slice(0, 3)).toEqual([
      [1, "You said:"],
      [2, "What's a good name for a cat that only sleeps in the laundry basket?"],
      [3, "ChatGPT said:"],
    ]);
  });

  it("starts a chat where the model says an exchange does not continue the one before it", async () => {
    const input = "Q: one\nA: first\nQ: two\nA: second\nQ: three\nA: third";
    const { client } = scripted({
      items: [
        { new_chat: true, prompt: at(1, 1, "one"), response: at(2, 2, "first") },
        { new_chat: false, prompt: at(3, 3, "two"), response: at(4, 4, "second") },
        { new_chat: true, prompt: at(5, 5, "three"), response: at(6, 6, "third") },
      ],
    });

    const { result } = await markWithModel(input, client);

    expect(result.conversations).toEqual([{ id: "paste-1" }, { id: "paste-2" }]);
    expect(result.items.map((i) => [i.conversationId, i.turn])).toEqual([
      ["paste-1", 0],
      ["paste-1", 1],
      ["paste-2", 0],
    ]);
  });

  it("keeps a reply without new_chat as one chat, as a provider that ignores the schema sends it", async () => {
    const input = "Q: one\nA: first\nQ: two\nA: second";
    const { client } = scripted({
      items: [
        { prompt: at(1, 1, "one"), response: at(2, 2, "first") },
        { prompt: at(3, 3, "two"), response: at(4, 4, "second") },
      ],
    });

    const { result } = await markWithModel(input, client);

    expect(result.items.map((i) => [i.conversationId, i.turn])).toEqual([
      ["paste-1", 0],
      ["paste-1", 1],
    ]);
  });

  it("keeps a chat boundary for an item read again in the next window, where its separator is out of view", async () => {
    const input = paste(460, {
      1: "User: can I get a refund?",
      2: "Assistant: within 30 days",
      3: "=== New chat: Shipping ===",
      4: "User: Do you ship to Canada?",
      5: "Assistant: yes, and here is how",
    });
    const shipping = (end: number) => ({
      new_chat: false,
      prompt: at(4, 4, "Do you"),
      response: at(5, end, "yes"),
    });
    const { client } = scripted(
      {
        items: [
          { new_chat: false, prompt: at(1, 1, "can I"), response: at(2, 2, "within") },
          { ...shipping(400), new_chat: true },
        ],
      },
      // The later windows start at line 4: the separator is not shown, so the model says the chat continues.
      { items: [shipping(403)] },
      { items: [shipping(460)] },
    );

    const { result } = await markWithModel(input, client);

    expect(result.items.map((i) => [i.prompt, i.conversationId, i.turn])).toEqual([
      ["can I get a refund?", "paste-1", 0],
      ["Do you ship to Canada?", "paste-2", 0],
    ]);
  });

  it("tells the model in a later window that the text began before it", async () => {
    const input = paste(410, { 1: "User: hi", 2: "Assistant: hello", 393: "User: next", 395: "Assistant: ok" });
    const { client, requests } = scripted(
      reply([at(1, 1, "hi"), at(2, 2, "hello")]),
      reply([at(393, 393), at(395, 395, "ok")]),
      reply(),
    );

    await markWithModel(input, client);

    expect(requests[0]?.user.split("\n")[0]).not.toContain("began before");
    expect(requests[1]?.user.split("\n")[0]).toMatch(/The text began before line \d+, so the first exchange here may continue/);
  });

  it("asks for line ranges with a closed schema, at low effort, under a stable system prompt", async () => {
    const { client, requests } = scripted(reply());
    const signal = new AbortController().signal;

    await markWithModel("hello?\nhi!", client, { signal });

    const request = requests[0];
    expect(request).toMatchObject({ schemaName: "marked_items", effort: "low", signal });
    expect(request?.system).toMatch(/character for character/);
    expect(request?.system).toMatch(/refuses/);
    expect(request?.user.split("\n")[0]).toMatch(/1 to 2 of 2\. The text ends here\./);

    const objects: Record<string, unknown>[] = [];
    const walk = (node: unknown) => {
      if (typeof node !== "object" || node === null) return;
      const record = node as Record<string, unknown>;
      if (record["type"] === "object") objects.push(record);
      Object.values(record).forEach(walk);
    };
    walk(request?.schema);
    expect(objects).toHaveLength(4);
    for (const object of objects) {
      expect(object["additionalProperties"]).toBe(false);
      expect(object["required"]).toEqual(Object.keys(object["properties"] as object));
    }
  });

  it("refuses an item whose anchor the model rewrote and keeps the other items", async () => {
    const input = fixture("freeform.txt");
    const { client } = scripted(
      reply(
        [at(6), at(10, 12)],
        [at(16), at(20, 22)],
        // Line 27 opens with a curly apostrophe; the model straightened it.
        [at(27, 27, "What's the difference"), at(31)],
        [at(35), at(39, 45)],
        [at(49), at(54)],
        [at(58, 58, "ok last one"), at(62)],
      ),
    );

    const { result, refusals } = await markWithModel(input, client);

    expect(refusals.map((r) => [r.index, r.field, r.reason])).toEqual([[2, "prompt", "anchor-not-found"]]);
    expect(result.warnings).toEqual([
      { code: "refused-mark", count: 1, message: expect.stringMatching(/did not match/) },
    ]);
    expect(pairs(result)).toEqual([
      [
        "I'm moving my team's standup from 9:30 to 10:00. Can you draft a two-line message for the channel?",
        linesOf(input, 10, 12),
      ],
      ["make it less formal, it's a small team", linesOf(input, 20, 22)],
      ["in bash, how do I list files changed in the last day?", linesOf(input, 39, 45)],
      [
        "Count the weekdays between 3 March and 14 March 2025, both included.",
        "From Monday 3 March to Friday 14 March 2025 there are two full working weeks, so 10 weekdays.",
      ],
      [
        'ok last one. translate "the build is green again" into Ukrainian, casual',
        "«Збірка знову зелена» — or, more casually, «білд знову зелений».",
      ],
    ]);
    expect(result.items.map((i) => i.turn)).toEqual([0, 1, 2, 3, 4]);
  });

  it.each([
    ["null", null],
    ["a string", "1-2, 3-4"],
    ["an object without items", { marks: [] }],
    ["items that are not a list", { items: { prompt: at(1), response: at(2) } }],
    ["an item without a response", { items: [{ prompt: at(1) }] }],
    ["a line number sent as text", { items: [{ prompt: { ...at(1), start_line: "1" }, response: at(2) }] }],
    ["an anchor that is not text", { items: [{ prompt: { ...at(1), starts_with: 7 }, response: at(2) }] }],
  ])("rejects %s as bad-output", async (_case, value) => {
    const { client } = scripted(value);

    const run = markWithModel("hello?\nhi!", client);

    await expect(run).rejects.toBeInstanceOf(LlmError);
    await expect(run).rejects.toMatchObject({ kind: "bad-output" });
  });

  it("passes an error from the client through unchanged", async () => {
    const error = new LlmError("rate-limit", "Too many requests.", 429);
    const { client } = scripted(error);

    await expect(markWithModel("hello?\nhi!", client)).rejects.toBe(error);
  });

  it("returns no items and no warnings when the model finds no exchange", async () => {
    const { client } = scripted(reply());

    const { result, refusals, calls } = await markWithModel(fixture("freeform.txt"), client);

    expect(result).toEqual({
      format: "model-marked",
      conversations: [],
      items: [],
      warnings: [],
    });
    expect(refusals).toEqual([]);
    expect(calls).toBe(1);
  });

  describe("the listing", () => {
    it("shortens a line over 240 characters to its head, a count of what is hidden, and its tail", async () => {
      const long = "Bot: " + "a".repeat(155) + "b".repeat(80) + "c".repeat(60);
      const whole = "d".repeat(240);
      const input = ["User: tell me everything", long, whole].join("\n");
      const { client, requests } = scripted(reply([at(1, 1, "tell"), at(2, 2, "a".repeat(155))]));

      const { result } = await markWithModel(input, client);

      expect(listing(requests[0])).toEqual([
        [1, "User: tell me everything"],
        [2, `Bot: ${"a".repeat(155)} ⟪+80 chars⟫ ${"c".repeat(60)}`],
        [3, whole],
      ]);
      // The anchor came from the visible head; the text still comes from the real line.
      expect(result.items[0]?.response).toBe(long.slice(5));
    });

    it("never cuts an emoji in half where it shortens a line", async () => {
      const line = "a".repeat(159) + "😀" + "b".repeat(100) + "😀" + "c".repeat(59);
      const { client, requests } = scripted(reply());

      await markWithModel(line, client);

      expect(listing(requests[0])).toEqual([[1, `${"a".repeat(159)} ⟪+104 chars⟫ ${"c".repeat(59)}`]]);
    });
  });

  describe("windows over a long paste", () => {
    it("recovers whole, in the next window, an item cut at the end of the first", async () => {
      const input = paste(410, {
        1: "User: plan the move of the billing tables to the new cluster",
        2: "Assistant:",
        392: "User:",
        393: "and how long will it take?",
        394: "Assistant:",
      });
      const { client, requests } = scripted(
        reply([at(1, 1, "plan"), at(3, 390)], [at(393), at(395, 400)]),
        reply([at(393), at(395, 410)]),
      );
      const progress: { line: number; lines: number }[] = [];

      const { result, calls } = await markWithModel(input, client, { onProgress: (p) => progress.push(p) });

      expect(calls).toBe(2);
      expect(pairs(result)).toEqual([
        ["plan the move of the billing tables to the new cluster", linesOf(input, 3, 390)],
        ["and how long will it take?", linesOf(input, 395, 410)],
      ]);
      expect(result.items.map((i) => i.turn)).toEqual([0, 1]);
      expect(requests[0]?.user.split("\n")[0]).toMatch(/1 to 400 of 410\. The text continues/);
      expect(listing(requests[0]).at(-1)?.[0]).toBe(400);
      expect(listing(requests[1]).map(([n]) => n)).toEqual(Array.from({ length: 18 }, (_, i) => 393 + i));
      expect(progress).toEqual([
        { line: 400, lines: 410 },
        { line: 410, lines: 410 },
      ]);
    });

    it("starts the next window after the last item, so a prompt split from its answer is read again", async () => {
      const input = paste(402, {
        1: "User: what does the retry policy do?",
        397: "",
        398: "User:",
        399: "and if the queue is full?",
        400: "",
        401: "Assistant:",
        402: "It drops the oldest job and logs it.",
      });
      const { client, requests } = scripted(
        // The model cannot see the answer to line 399, so it leaves that prompt out.
        reply([at(1, 1, "what"), at(2, 396)]),
        // It repeats the first item, which it was not shown this time.
        reply([at(1, 1, "what"), at(2, 396)], [at(399), at(402)]),
      );

      const { result, refusals } = await markWithModel(input, client);

      expect(listing(requests[1])[0]).toEqual([398, "User:"]);
      expect(pairs(result).map(([prompt]) => prompt)).toEqual([
        "what does the retry policy do?",
        "and if the queue is full?",
      ]);
      expect(refusals.map((r) => [r.index, r.reason])).toEqual([[1, "bad-lines"]]);
    });

    it("reads a window that holds no exchange again with a larger one, which here reaches the end", async () => {
      const { client, requests } = scripted(reply(), reply());

      const { result, calls } = await markWithModel(paste(600, {}), client);

      expect(calls).toBe(2);
      expect(listing(requests[1])[0]?.[0]).toBe(1);
      expect(listing(requests[1]).at(-1)?.[0]).toBe(600);
      expect(result.warnings).toEqual([]);
    });

    it("finds an exchange whose prompt is longer than the first window", async () => {
      const input = paste(460, {
        1: "User: here is our whole config, why does the worker not start?",
        451: "Assistant:",
        452: "The queue name in line 12 has a typo.",
      });
      const { client, requests } = scripted(
        // The window shows only the start of the prompt, so the model leaves it out.
        reply(),
        reply([at(1, 450, "here is"), at(452, 460)]),
      );

      const { result, calls } = await markWithModel(input, client);

      expect(calls).toBe(2);
      expect(listing(requests[1]).map(([n]) => n)).toEqual(Array.from({ length: 460 }, (_, i) => i + 1));
      expect(pairs(result)).toEqual([
        [linesOf(input, 1, 450).slice("User: ".length), linesOf(input, 452, 460)],
      ]);
      expect(result.warnings).toEqual([]);
    });

    it("does not count twice a refused mark in a window that is read again from the same line", async () => {
      const input = paste(460, {
        1: "User: here is our whole config, why does the worker not start?",
        451: "Assistant:",
        452: "The queue name in line 12 has a typo.",
      });
      const { client } = scripted(
        reply([at(1, 1, "Here is"), at(2, 400)]),
        reply([at(1, 1, "Here is"), at(2, 400)], [at(1, 450, "here is"), at(452, 460)]),
      );

      const { result, refusals } = await markWithModel(input, client);

      expect(refusals.map((r) => [r.index, r.reason])).toEqual([[1, "anchor-not-found"]]);
      expect(result.items).toHaveLength(1);
    });

    it("names the lines where no exchange was found when a prompt is longer than 3200 lines", async () => {
      const input = paste(3500, {
        1: "User: here is the whole log",
        3401: "Assistant:",
        3402: "It failed at step 3.",
      });
      const { client, requests } = scripted(reply(), reply(), reply(), reply(), reply());

      const { result, calls } = await markWithModel(input, client);

      expect(calls).toBe(5);
      expect(requests.map((r) => [listing(r)[0]?.[0], listing(r).at(-1)?.[0]])).toEqual([
        [1, 400],
        [1, 800],
        [1, 1600],
        [1, 3200],
        [3201, 3500],
      ]);
      expect(result.items).toEqual([]);
      expect(result.warnings).toEqual([
        {
          code: "truncated",
          message:
            "The model found no exchange in lines 1 to 3500 of 3500. It reads at most 3200 lines at once, so a prompt longer than that, and its answer, may be missing.",
        },
      ]);
    });

    it("doubles the window for one exchange longer than it, until the exchange fits", async () => {
      const input = paste(1000, { 1: "User: write the full migration log" });
      const { client, requests } = scripted(
        reply([at(1, 1, "write"), at(2, 400)]),
        reply([at(1, 1, "write"), at(2, 800)]),
        reply([at(1, 1, "write"), at(2, 1000)]),
      );

      const { result, calls } = await markWithModel(input, client);

      expect(calls).toBe(3);
      expect(requests.map((r) => [listing(r)[0]?.[0], listing(r).at(-1)?.[0]])).toEqual([
        [1, 400],
        [1, 800],
        [1, 1000],
      ]);
      expect(pairs(result)).toEqual([["write the full migration log", linesOf(input, 2, 1000)]]);
      expect(result.warnings).toEqual([]);
    });

    it("keeps an exchange longer than 3200 lines with a truncated warning, and reads on after it", async () => {
      const input = paste(3302, {
        1: "User: dump the whole log",
        3301: "User: thanks, and the summary?",
        3302: "Bot: Two errors, both retried.",
      });
      const { client, requests } = scripted(
        reply([at(1, 1, "dump"), at(2, 400)]),
        reply([at(1, 1, "dump"), at(2, 800)]),
        reply([at(1, 1, "dump"), at(2, 1600)]),
        reply([at(1, 1, "dump"), at(2, 3200)]),
        reply([at(3301, 3301, "thanks"), at(3302, 3302, "Two")]),
      );

      const { result, calls } = await markWithModel(input, client);

      expect(calls).toBe(5);
      expect(listing(requests[4])[0]?.[0]).toBe(3201);
      expect(pairs(result)).toEqual([
        ["dump the whole log", linesOf(input, 2, 3200)],
        ["thanks, and the summary?", "Two errors, both retried."],
      ]);
      expect(result.warnings).toEqual([
        { code: "truncated", count: 1, message: expect.stringMatching(/3200 lines/) },
      ]);
    });

    it("stops after 40 calls and says how many lines were read", async () => {
      const { client } = scripted(...Array.from({ length: 40 }, () => reply()));

      // Each 3200 lines with no exchange take four calls: 400, 800, 1600 and 3200 lines.
      const { result, calls } = await markWithModel(paste(40000, {}), client);

      expect(calls).toBe(40);
      expect(result.warnings).toEqual([
        { code: "truncated", message: expect.stringMatching(/no exchange in lines 1 to 32000 of 40000\./) },
        { code: "truncated", message: expect.stringMatching(/lines 1 to 32000 of 40000/) },
      ]);
    });

    it("numbers refusals across windows and does not count twice a mark it reads again", async () => {
      const input = paste(410, {
        1: "User: plan the move of the billing tables to the new cluster",
        393: "and how long will it take?",
      });
      const { client } = scripted(
        reply(
          [at(1, 1, "plan"), at(3, 390)],
          [at(2, 2, "Plan the move"), at(3)],
          [at(393), at(395, 400)],
          // Inside the cut item, which the next window reads again.
          [at(396, 396, "nothing like this"), at(397)],
        ),
        reply([at(393, 393, "And how long"), at(395)], [at(393), at(395, 410)]),
      );

      const { result, refusals } = await markWithModel(input, client);

      expect(refusals.map((r) => [r.index, r.field, r.reason])).toEqual([
        [1, "prompt", "anchor-not-found"],
        [4, "prompt", "anchor-not-found"],
      ]);
      expect(refusals[1]?.message).toMatch(/^Item 5: /);
      expect(result.items).toHaveLength(2);
      expect(result.warnings).toEqual([
        { code: "refused-mark", count: 2, message: expect.stringMatching(/did not match/) },
      ]);
    });
  });
});
