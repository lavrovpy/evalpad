import { describe, expect, it } from "vitest";

import type { Item } from "../../contracts/items";
import type { JsonRequest, LlmClient } from "../../contracts/llm";
import type { RankEntry, Ranking } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";
import { rankWithModel } from "../../core/triage/modelTriage";
import { mergeRanking, modelCoverage, retryCorpus } from "./rankCoverage";

const NOW = "2026-12-12T10:00:00.000Z";

/** Items in conversations of four turns, so each item but the last of one has a next message. */
function makeCorpus(count: number): Corpus {
  const items: Item[] = Array.from({ length: count }, (_, i) => ({
    id: `id${i + 1}`,
    n: i + 1,
    prompt: `prompt ${i + 1}`,
    response: `response ${i + 1}`,
    conversationId: `c${Math.floor(i / 4)}`,
    turn: i % 4,
  }));
  return { sessionId: "s1", items, conversations: {}, warnings: [] };
}

function rankingOf(corpus: Corpus, skip: number[]): Ranking {
  const entries: Record<string, RankEntry> = {};
  for (const item of corpus.items) {
    if (!skip.includes(item.n)) entries[item.id] = { score: 10, reasons: [] };
  }
  return { source: "model", model: "test-model", createdAt: NOW, entries };
}

function fakeClient() {
  const requests: JsonRequest[] = [];
  const client: LlmClient = {
    config: { kind: "anthropic", apiKey: "test-key", model: "test-model" },
    json(request) {
      requests.push(request);
      const numbers = [...request.user.matchAll(/^### Item (\d+)$/gm)].map((m) => Number(m[1]));
      return Promise.resolve({
        value: { items: numbers.map((n) => ({ n, risk: 80, reason: `retried ${n}` })) },
        model: "test-model",
      });
    },
  };
  return { client, requests };
}

describe("modelCoverage", () => {
  it("counts the items of the ranked range that the model left without an entry", () => {
    const corpus = makeCorpus(40);
    const coverage = modelCoverage(corpus, rankingOf(corpus, [5, 33]), 300);
    expect(coverage.ranked).toBe(38);
    expect(coverage.of).toBe(40);
    expect(coverage.missing.map((item) => item.n)).toEqual([5, 33]);
  });

  it("only counts the first `limit` items, which are all a model pass ranks", () => {
    const corpus = makeCorpus(12);
    const ranking = rankingOf(corpus, [2, 9, 10, 11, 12]);
    const coverage = modelCoverage(corpus, ranking, 8);
    expect(coverage).toMatchObject({ ranked: 7, of: 8 });
    expect(coverage.missing.map((item) => item.n)).toEqual([2]);
  });

  it("finds nothing missing when every item was ranked", () => {
    const corpus = makeCorpus(10);
    expect(modelCoverage(corpus, rankingOf(corpus, []), 300)).toMatchObject({ ranked: 10, of: 10, missing: [] });
  });
});

describe("a retry of the missing items", () => {
  it("sends only the missing items, each with the user's real next message", async () => {
    const corpus = makeCorpus(40);
    const { missing } = modelCoverage(corpus, rankingOf(corpus, [5, 33]), 300);
    const { client, requests } = fakeClient();

    const retry = retryCorpus(corpus, missing, 300);
    await rankWithModel(retry.corpus, client, { now: NOW, limit: retry.limit, nextAllowed: retry.nextAllowed });

    const sent = requests.map((request) => request.user).join("\n");
    expect([...sent.matchAll(/^### Item (\d+)$/gm)].map((m) => Number(m[1]))).toEqual([5, 33]);
    // Item 5 is turn 0 of its conversation: the user's next message is item 6's prompt.
    expect(sent).toContain("Response:\nresponse 5\nThe user's next message:\nprompt 6");
  });

  it("sends no next message from past the range a first pass ranks", async () => {
    const corpus = makeCorpus(12);
    // Item 7 is turn 2 of its conversation, and item 8, its next turn, is past the range of 7.
    const { missing } = modelCoverage(corpus, rankingOf(corpus, [7]), 7);
    const { client, requests } = fakeClient();

    const retry = retryCorpus(corpus, missing, 7);
    await rankWithModel(retry.corpus, client, { now: NOW, limit: retry.limit, nextAllowed: retry.nextAllowed });

    const sent = requests.map((request) => request.user).join("\n");
    expect(sent).toContain("response 7");
    expect(sent).not.toContain("prompt 8");
  });

  it("fills the gaps of the first ranking and keeps every entry it had", async () => {
    const corpus = makeCorpus(40);
    const first = rankingOf(corpus, [5, 33]);
    const { client } = fakeClient();
    const retry = retryCorpus(corpus, modelCoverage(corpus, first, 300).missing, 300);

    const merged = mergeRanking(first, await rankWithModel(retry.corpus, client, { now: NOW, limit: retry.limit }));

    expect(modelCoverage(corpus, merged, 300).missing).toEqual([]);
    expect(merged.entries["id5"]).toEqual({ score: 80, reasons: ["retried 5"] });
    expect(merged.entries["id1"]).toEqual({ score: 10, reasons: [] });
    expect(merged.model).toBe("test-model");
  });
});
