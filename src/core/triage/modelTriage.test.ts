import { describe, expect, it } from "vitest";
import type { Item } from "../../contracts/items";
import type { JsonRequest, JsonResponse, LlmClient } from "../../contracts/llm";
import { LlmError } from "../../contracts/llm";
import type { Corpus } from "../../contracts/session";
import { rankWithModel } from "./modelTriage";

const NOW = "2026-12-12T10:00:00.000Z";

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("expected a value");
  return value;
}

function makeItems(count: number, extra: (n: number) => Partial<Item> = () => ({})): Item[] {
  return Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return { id: `id${n}`, n, prompt: `prompt ${n}`, response: `response ${n}`, ...extra(n) };
  });
}

function corpus(items: Item[]): Corpus {
  return { sessionId: "s1", items, conversations: {}, warnings: [] };
}

/** The item numbers a request shows the model, in order. */
function numbersIn(request: JsonRequest): number[] {
  return [...request.user.matchAll(/^### Item (\d+)$/gm)].map((m) => Number(m[1]));
}

type Handler = (request: JsonRequest, call: number) => unknown | Promise<unknown>;

function fakeClient(handler: Handler) {
  const requests: JsonRequest[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const client: LlmClient = {
    config: { kind: "anthropic", apiKey: "test-key", model: "test-model" },
    async json(request) {
      const call = requests.length;
      requests.push(request);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await new Promise((resolve) => setTimeout(resolve, 2));
        const value = await handler(request, call);
        const response: JsonResponse = { value, model: "test-model" };
        return response;
      } finally {
        inFlight -= 1;
      }
    },
  };
  return { client, requests, maxInFlight: () => maxInFlight };
}

/** A well-formed reply scoring every item in the request with its own number as risk. */
const scoreAll: Handler = (request) => ({
  items: numbersIn(request).map((n) => ({ n, risk: n % 100, reason: `reason ${n}` })),
});

describe("rankWithModel", () => {
  it("labels the ranking as a model ranking", async () => {
    const { client } = fakeClient(scoreAll);
    const ranking = await rankWithModel(corpus(makeItems(3)), client, { now: NOW });
    expect(ranking.source).toBe("model");
    expect(ranking.model).toBe("test-model");
    expect(ranking.createdAt).toBe(NOW);
    expect(ranking.entries["id2"]).toEqual({ score: 2, reasons: ["reason 2"] });
  });

  describe("batching", () => {
    it("sends items in batches of 15 in order of n", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const items = makeItems(40).reverse();
      await rankWithModel(corpus(items), client, { now: NOW });
      expect(requests.map((r) => numbersIn(r).length)).toEqual([15, 15, 10]);
      expect(numbersIn(must(requests[0]))[0]).toBe(1);
      expect(numbersIn(must(requests[2])).at(-1)).toBe(40);
    });

    it("never has more than three calls in flight", async () => {
      const { client, requests, maxInFlight } = fakeClient(scoreAll);
      await rankWithModel(corpus(makeItems(150)), client, { now: NOW });
      expect(requests).toHaveLength(10);
      expect(maxInFlight()).toBe(3);
    });

    it("takes the first 300 items by default", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const progress: number[] = [];
      const ranking = await rankWithModel(corpus(makeItems(400)), client, {
        now: NOW,
        onProgress: (p) => progress.push(p.total),
      });
      expect(requests).toHaveLength(20);
      expect(Object.keys(ranking.entries)).toHaveLength(300);
      expect(new Set(progress)).toEqual(new Set([300]));
    });

    it("honours a smaller limit", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const ranking = await rankWithModel(corpus(makeItems(100)), client, { now: NOW, limit: 20 });
      expect(requests.flatMap(numbersIn)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
      expect(ranking.entries["id21"]).toBeUndefined();
    });

    it("makes no call for an empty corpus", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const ranking = await rankWithModel(corpus([]), client, { now: NOW });
      expect(requests).toHaveLength(0);
      expect(ranking.entries).toEqual({});
    });
  });

  describe("the request", () => {
    it("asks for low effort and a closed triage schema", async () => {
      const { client, requests } = fakeClient(scoreAll);
      await rankWithModel(corpus(makeItems(2)), client, { now: NOW });
      const request = must(requests[0]);
      expect(request.effort).toBe("low");
      expect(request.schemaName).toBe("triage");
      expect(request.schema).toEqual({
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: { n: { type: "integer" }, risk: { type: "integer" }, reason: { type: "string" } },
              required: ["n", "risk", "reason"],
              additionalProperties: false,
            },
          },
        },
        required: ["items"],
        additionalProperties: false,
      });
    });

    it("tells the model what the score is for and how to word the reason", async () => {
      const { client, requests } = fakeClient(scoreAll);
      await rankWithModel(corpus(makeItems(1)), client, { now: NOW });
      const system = must(requests[0]).system;
      expect(system).toMatch(/review queue/);
      expect(system).toMatch(/human decides/);
      expect(system).toMatch(/15 words/);
      expect(system).toMatch(/every item/);
    });

    it("passes the abort signal to the client", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const controller = new AbortController();
      await rankWithModel(corpus(makeItems(1)), client, { now: NOW, signal: controller.signal });
      expect(must(requests[0]).signal).toBe(controller.signal);
    });
  });

  describe("what the model sees", () => {
    it("cuts the prompt to its first 500 characters", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const items = makeItems(1, () => ({ prompt: `${"p".repeat(500)}${"q".repeat(100)}` }));
      await rankWithModel(corpus(items), client, { now: NOW });
      expect(must(requests[0]).user).toContain("p".repeat(500));
      expect(must(requests[0]).user).not.toContain("q");
    });

    it("keeps a response of 1200 characters whole", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const response = "a".repeat(600) + "b".repeat(600);
      await rankWithModel(corpus(makeItems(1, () => ({ response }))), client, { now: NOW });
      expect(must(requests[0]).user).toContain(response);
      expect(must(requests[0]).user).not.toMatch(/hidden/);
    });

    it("cuts a longer response to its head and tail with a marker saying how much is hidden", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const response = "h".repeat(800) + "\u00a7".repeat(1000) + "t".repeat(400);
      await rankWithModel(corpus(makeItems(1, () => ({ response }))), client, { now: NOW });
      const user = must(requests[0]).user;
      expect(user).toContain("h".repeat(800));
      expect(user).toContain("t".repeat(400));
      expect(user).not.toContain("\u00a7");
      expect(user).toMatch(/1000 characters hidden/);
      expect(user.indexOf("h".repeat(800))).toBeLessThan(user.indexOf("1000 characters hidden"));
      expect(user.indexOf("1000 characters hidden")).toBeLessThan(user.indexOf("t".repeat(400)));
    });

    it("shows the first 200 characters of the next message in the same conversation", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const items = makeItems(2, (n) => ({
        conversationId: "c",
        turn: n - 1,
        ...(n === 2 ? { prompt: `${"n".repeat(200)}${"z".repeat(50)}` } : {}),
      }));
      await rankWithModel(corpus(items), client, { now: NOW });
      const user = must(requests[0]).user;
      const firstBlock = user.slice(user.indexOf("### Item 1"), user.indexOf("### Item 2"));
      expect(firstBlock).toContain("n".repeat(200));
      expect(firstBlock).not.toContain("z");
    });

    it("shows no next message at a conversation boundary or at the end", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const items = makeItems(2, (n) => ({
        conversationId: n === 1 ? "a" : "b",
        turn: n === 1 ? 0 : 1,
        prompt: n === 2 ? "SECOND-PROMPT-TEXT" : "first prompt",
      }));
      await rankWithModel(corpus(items), client, { now: NOW });
      const user = must(requests[0]).user;
      const firstBlock = user.slice(user.indexOf("### Item 1"), user.indexOf("### Item 2"));
      expect(firstBlock).not.toContain("SECOND-PROMPT-TEXT");
    });

    it("sends no next message from an item beyond the limit, so only the first items leave the browser", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const items = makeItems(2, (n) => ({
        conversationId: "c",
        turn: n - 1,
        prompt: n === 2 ? "THE-FOLLOW-UP" : "first prompt",
      }));
      await rankWithModel(corpus(items), client, { now: NOW, limit: 1 });
      expect(must(requests[0]).user).not.toContain("THE-FOLLOW-UP");
      expect(numbersIn(must(requests[0]))).toEqual([1]);
    });
  });

  describe("checking the reply", () => {
    it("drops numbers that are not in the batch and keeps the first entry for an item", async () => {
      const { client } = fakeClient(() => ({
        items: [
          { n: 1, risk: 10, reason: "first" },
          { n: 1, risk: 90, reason: "second" },
          { n: 99, risk: 50, reason: "stranger" },
          { n: 2.5, risk: 50, reason: "fraction" },
        ],
      }));
      const ranking = await rankWithModel(corpus(makeItems(3)), client, { now: NOW });
      expect(ranking.entries).toEqual({ id1: { score: 10, reasons: ["first"] } });
    });

    it("rounds and clamps risk", async () => {
      const { client } = fakeClient(() => ({
        items: [
          { n: 1, risk: 150, reason: "a" },
          { n: 2, risk: -20, reason: "b" },
          { n: 3, risk: 41.6, reason: "c" },
        ],
      }));
      const ranking = await rankWithModel(corpus(makeItems(3)), client, { now: NOW });
      expect(ranking.entries["id1"]?.score).toBe(100);
      expect(ranking.entries["id2"]?.score).toBe(0);
      expect(ranking.entries["id3"]?.score).toBe(42);
    });

    it("drops an entry whose risk is not a number", async () => {
      const { client } = fakeClient(() => ({
        items: [
          { n: 1, risk: "high", reason: "a" },
          { n: 2, risk: null, reason: "b" },
          { n: 3, risk: Number.NaN, reason: "c" },
          { n: 4, risk: 20, reason: "d" },
        ],
      }));
      const ranking = await rankWithModel(corpus(makeItems(4)), client, { now: NOW });
      expect(Object.keys(ranking.entries)).toEqual(["id4"]);
    });

    it("trims the reason, cuts it to 140 characters, and omits an empty one", async () => {
      const { client } = fakeClient(() => ({
        items: [
          { n: 1, risk: 5, reason: `  ${"x".repeat(200)}  ` },
          { n: 2, risk: 5, reason: "   " },
          { n: 3, risk: 5 },
        ],
      }));
      const ranking = await rankWithModel(corpus(makeItems(3)), client, { now: NOW });
      expect(ranking.entries["id1"]?.reasons).toEqual(["x".repeat(140)]);
      expect(ranking.entries["id2"]).toEqual({ score: 5, reasons: [] });
      expect(ranking.entries["id3"]).toEqual({ score: 5, reasons: [] });
    });

    it("gives no entry to an item the model skipped", async () => {
      const { client } = fakeClient(() => ({ items: [{ n: 2, risk: 30, reason: "r" }] }));
      const ranking = await rankWithModel(corpus(makeItems(3)), client, { now: NOW });
      expect(Object.keys(ranking.entries)).toEqual(["id2"]);
    });

    it("treats a reply that is not the expected object as a skipped batch", async () => {
      const { client } = fakeClient((_, call) => (call === 0 ? "nonsense" : scoreAll(_, call)));
      const ranking = await rankWithModel(corpus(makeItems(30)), client, { now: NOW });
      expect(ranking.entries["id1"]).toBeUndefined();
      expect(ranking.entries["id16"]).toBeDefined();
    });
  });

  describe("failures", () => {
    it("skips a batch that fails with bad-output, truncated, refusal or http and continues", async () => {
      const kinds = ["bad-output", "truncated", "refusal", "http"] as const;
      const { client } = fakeClient((request, call) => {
        if (call < kinds.length) throw new LlmError(must(kinds[call]), `failed ${call}`);
        return scoreAll(request, call);
      });
      const ranking = await rankWithModel(corpus(makeItems(75)), client, { now: NOW });
      expect(Object.keys(ranking.entries)).toHaveLength(15);
      expect(ranking.entries["id61"]).toBeDefined();
      expect(ranking.entries["id1"]).toBeUndefined();
    });

    it.each(["auth", "network", "rate-limit", "aborted"] as const)(
      "stops the whole run on %s and starts no new batch",
      async (kind) => {
        const { client, requests } = fakeClient((request, call) => {
          if (call === 0) throw new LlmError(kind, "fatal");
          return scoreAll(request, call);
        });
        const run = rankWithModel(corpus(makeItems(150)), client, { now: NOW });
        await expect(run).rejects.toMatchObject({ name: "LlmError", kind });
        expect(requests).toHaveLength(3);
      },
    );

    it("rejects with the last error when every batch was skipped", async () => {
      const { client } = fakeClient((_, call) => {
        throw new LlmError("bad-output", `failure ${call}`);
      });
      const run = rankWithModel(corpus(makeItems(30)), client, { now: NOW });
      await expect(run).rejects.toMatchObject({ kind: "bad-output", message: "failure 1" });
    });

    it("rejects as aborted, without a call, when the signal is already aborted", async () => {
      const { client, requests } = fakeClient(scoreAll);
      const controller = new AbortController();
      controller.abort();
      const run = rankWithModel(corpus(makeItems(5)), client, { now: NOW, signal: controller.signal });
      await expect(run).rejects.toMatchObject({ kind: "aborted" });
      expect(requests).toHaveLength(0);
    });
  });

  describe("progress", () => {
    it("reports done and total after each batch settles", async () => {
      const { client } = fakeClient(scoreAll);
      const events: { done: number; total: number }[] = [];
      await rankWithModel(corpus(makeItems(40)), client, { now: NOW, onProgress: (p) => events.push(p) });
      expect(events).toEqual([
        { done: 15, total: 40 },
        { done: 30, total: 40 },
        { done: 40, total: 40 },
      ]);
    });

    it("counts a skipped batch as settled", async () => {
      const { client } = fakeClient((request, call) => {
        if (call === 0) throw new LlmError("http", "boom", 500);
        return scoreAll(request, call);
      });
      const events: number[] = [];
      await rankWithModel(corpus(makeItems(30)), client, { now: NOW, onProgress: (p) => events.push(p.done) });
      expect(events).toEqual([15, 30]);
    });
  });
});
