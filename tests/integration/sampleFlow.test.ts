// The whole keyless path without a browser: the built-in sample goes through the real
// parser, a review is applied through the reducer, and the export is built from it.

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { ReviewAction, ReviewState } from "../../src/contracts/review";
import type { Session } from "../../src/contracts/session";
import { buildEvidence } from "../../src/core/export/evidence";
import { buildMarkdown } from "../../src/core/export/markdown";
import { templateEvalCases, templateInstructions } from "../../src/core/export/template";
import { parseInput } from "../../src/core/parse/index";
import { makeComment } from "../../src/core/review/anchor";
import { reduce } from "../../src/core/review/reducer";
import { orderedIds, rankInfo } from "../../src/core/review/selectors";
import { createSession } from "../../src/core/session/create";
import { rankBySignals } from "../../src/core/triage/signals";
import { SAMPLE_FILE_NAME, SAMPLE_NAME, sampleText } from "../../src/sample/index";

interface KeyEntry {
  n: number;
  pattern: string;
  quote: string;
  comment: string;
  suggestion: string;
}

const answerKey = JSON.parse(
  readFileSync(new URL("../fixtures/sample/answer-key.json", import.meta.url), "utf8"),
) as KeyEntry[];

const NOW = "2026-12-12T12:00:00.000Z";

function sampleSession(): Session {
  const outcome = parseInput(sampleText, SAMPLE_FILE_NAME);
  if (!outcome.ok) throw new Error(outcome.hint);
  return createSession({ id: "sample", name: SAMPLE_NAME, now: NOW, result: outcome.result, sample: true });
}

function review(session: Session): ReviewState {
  let state = session.state;
  const apply = (action: ReviewAction) => {
    state = reduce(state, action);
  };
  const bad = new Set(answerKey.map((entry) => entry.n));
  for (const item of session.corpus.items) {
    if (!bad.has(item.n)) apply({ type: "verdict", itemId: item.id, verdict: "good", at: NOW });
  }
  for (const entry of answerKey) {
    const item = session.corpus.items[entry.n - 1];
    if (!item) throw new Error(`The answer key names item ${entry.n}, which the sample does not have.`);
    apply({ type: "createTag", tagId: `tag-${entry.pattern}`, name: entry.pattern, itemId: item.id, at: NOW });
    const start = item.response.indexOf(entry.quote);
    const comment = makeComment({
      id: `c-${entry.n}`,
      field: "response",
      text: item.response,
      start,
      end: start + entry.quote.length,
      body: entry.comment,
      suggestion: entry.suggestion,
      now: NOW,
    });
    if (!comment) throw new Error(`The quote for item ${entry.n} is not in its response.`);
    apply({ type: "addComment", itemId: item.id, comment, at: NOW });
  }
  return state;
}

describe("the built-in sample, end to end without a key", () => {
  it("parses through the ordinary parser into 24 items that all carry the system prompt", () => {
    const session = sampleSession();
    expect(session.meta.format).toBe("openai-messages");
    expect(session.corpus.items).toHaveLength(24);
    for (const item of session.corpus.items) {
      const conversation = item.conversationId ? session.corpus.conversations[item.conversationId] : undefined;
      expect(conversation?.system, `item ${item.n}`).toBeTruthy();
    }
  });

  it("puts a failure the customer pushed back on at the front of the keyless ranking", () => {
    const session = sampleSession();
    const ranking = rankBySignals(session.corpus, NOW);
    const state = reduce(reduce(session.state, { type: "setRanking", ranking }), {
      type: "setView",
      view: { order: "likely-problems" },
    });
    const top = orderedIds(session.corpus, state).slice(0, 4);
    const topNumbers = top.map((id) => session.corpus.items.find((item) => item.id === id)?.n);
    const failures = new Set(answerKey.map((entry) => entry.n));
    expect(topNumbers.filter((n) => n !== undefined && failures.has(n)).length).toBeGreaterThanOrEqual(2);

    // Item 1 is followed by "thats wrong, the site says 30 days??", typed without an apostrophe.
    const firstItem = session.corpus.items[0];
    expect(firstItem && ranking.entries[firstItem.id]?.reasons).toContain("the user pushed back in the next message");

    // The reason stays hidden until the reviewer has answered.
    const first = top[0] as string;
    expect(rankInfo(session.corpus, state, first)).toBeNull();
    const answered = reduce(state, { type: "verdict", itemId: first, verdict: "bad", at: NOW });
    expect(rankInfo(session.corpus, answered, first)?.position).toBe(1);
  });

  it("turns the intended review into an export that cites every failure", () => {
    const session = sampleSession();
    const reviewed: Session = { ...session, state: review(session) };
    const evidence = buildEvidence(reviewed);
    expect(evidence.counts).toMatchObject({ total: 24, reviewed: 24, good: 16, bad: 8 });
    expect(evidence.patterns).toHaveLength(4);

    const instructions = templateInstructions(evidence);
    const evalCases = templateEvalCases(evidence);
    const markdown = buildMarkdown({
      evidence,
      instructions,
      evalCases,
      options: { includeEvalCases: true, clipAt: 700, exportedAt: NOW },
    });

    expect(instructions).toHaveLength(4);
    expect(evalCases).toHaveLength(8);
    for (const entry of answerKey) {
      expect(markdown).toContain(`#${entry.n}`);
      expect(markdown).toContain(entry.quote);
      expect(markdown).toContain(entry.comment);
    }
    if (process.env.PRINT_EXPORT) console.log(markdown);
  });
});
