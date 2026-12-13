import { describe, expect, it } from "vitest";

import type { ModelInstructions } from "../../contracts/export";
import type { Item } from "../../contracts/items";
import type { Comment, Review, TagDef } from "../../contracts/review";
import type { Session } from "../../contracts/session";
import { buildEvidence, evidenceHash } from "../../core/export/evidence";
import { checkDraft } from "../../core/export/modelInstructions";
import { templateInstructions } from "../../core/export/template";
import { initialReviewState } from "../../core/review/initialState";
import { exportContent, exportStats, failureRows, pickSource } from "./derive";

// Invented: a support assistant for Larkspur Cycles, a bike shop that does not exist.
const AT = "2026-12-01T10:00:00.000Z";

const items: Item[] = [
  ["Can I return a helmet after 40 days?", "Yes, within 90 days."],
  ["Are you open on Sunday?", "We are open every day from 8 to 20."],
  ["Do you fix e-bikes?", "Yes, including motor firmware."],
  ["Which tube fits 700x28c?", "A 700x25-32c Presta tube."],
  ["Can I return worn gloves?", "Yes, any time."],
  ["Do you rent bikes?", "We rent cargo bikes on weekends."],
  ["Is the Fernway tube in stock?", "Yes, 9 euros."],
].map(([prompt = "", response = ""], i) => ({ id: `item-${i + 1}`, n: i + 1, prompt, response }));

const tags: TagDef[] = [
  { id: "t-tone", name: "Too eager", createdAt: AT },
  { id: "t-policy", name: "Wrong policy", fix: "State the 30-day return window.", createdAt: AT },
  { id: "t-parked", name: "Only on a parked item", createdAt: AT },
];

const comment = (id: string, quote: string, start: number): Comment => ({
  id,
  field: "response",
  start,
  end: start + quote.length,
  quote,
  body: "Not what the policy says.",
  createdAt: AT,
});

const bad = (tagIds: string[], extra: Partial<Review> = {}): Review => ({
  verdict: "bad",
  tags: tagIds,
  comments: [],
  reviewedAt: AT,
  ...extra,
});

function shopSession(): Session {
  const state = initialReviewState("larkspur");
  state.tags = tags;
  state.reviews = {
    "item-1": bad(["t-policy", "t-tone"], { comments: [comment("c1", "within 90 days", 5)] }),
    "item-2": bad(["t-tone"]),
    // Parked: not a label, so its tag forms no pattern, but its comment is still the reviewer's work.
    "item-3": bad(["t-parked"], { parked: true, comments: [comment("c2", "motor firmware", 15)] }),
    "item-4": { verdict: "good", tags: [], comments: [], reviewedAt: AT },
    "item-5": bad(["t-policy"]),
    "item-6": bad([], { comments: [comment("c3", "cargo bikes", 8)] }),
  };
  return {
    meta: {
      id: "larkspur",
      name: "Larkspur support, October",
      createdAt: AT,
      updatedAt: AT,
      format: "openai-messages",
      counts: { total: 7, reviewed: 5, good: 1, bad: 4, parked: 1, commented: 3 },
    },
    corpus: { sessionId: "larkspur", items, conversations: {}, warnings: [] },
    state,
  };
}

describe("failure rows", () => {
  it("lists each tag a bad item carries, in the order of the evidence, with its id and stored fix", () => {
    const session = shopSession();
    const evidence = buildEvidence(session);
    // Equal counts: the evidence orders them by name.
    expect(failureRows(session, evidence)).toEqual([
      { tagId: "t-tone", name: "Too eager", count: 2, items: [1, 2], fix: "" },
      { tagId: "t-policy", name: "Wrong policy", count: 2, items: [1, 5], fix: "State the 30-day return window." },
    ]);
  });

  it("follows the evidence when one tag gains items", () => {
    const session = shopSession();
    session.state.reviews["item-6"] = bad(["t-policy"]);
    const rows = failureRows(session, buildEvidence(session));
    expect(rows.map((r) => [r.tagId, r.items])).toEqual([
      ["t-policy", [1, 5, 6]],
      ["t-tone", [1, 2]],
    ]);
  });
});

describe("export stats", () => {
  it("counts reviewed of total, bad items, failure patterns and every comment the reviewer left", () => {
    const session = shopSession();
    expect(exportStats(session, buildEvidence(session))).toEqual({
      reviewed: 5,
      total: 7,
      bad: 4,
      patterns: 2,
      comments: 3,
    });
  });
});

describe("which instructions the export uses", () => {
  const model = (evidenceHash: string): ModelInstructions => ({
    model: "claude-opus-5-5",
    writtenAt: AT,
    instructions: [],
    evalCases: [],
    check: { droppedCitations: 0, droppedInstructions: 0, droppedForbidden: 0, droppedCases: 0 },
    evidenceHash,
  });

  it("uses the reviewer's words when no model wrote any", () => {
    expect(pickSource({ model: undefined, currentHash: "h1", choice: null })).toEqual({
      source: "reviewer",
      stale: false,
    });
  });

  it("prefers the model's when they were written from the current evidence", () => {
    expect(pickSource({ model: model("h1"), currentHash: "h1", choice: null })).toEqual({
      source: "model",
      stale: false,
    });
  });

  it("judges instructions saved under an older fingerprint rule by that rule's hash", () => {
    expect(pickSource({ model: model("h1"), currentHash: "h2", modelRuleHash: "h1", choice: null })).toEqual({
      source: "model",
      stale: false,
    });
  });

  it("falls back to the reviewer's words when the evidence changed since the model wrote", () => {
    expect(pickSource({ model: model("h1"), currentHash: "h2", choice: null })).toEqual({
      source: "reviewer",
      stale: true,
    });
  });

  it("keeps a choice the visitor made against the current evidence, stale or not", () => {
    expect(
      pickSource({ model: model("h1"), currentHash: "h1", choice: { source: "reviewer", atHash: "h1" } }),
    ).toEqual({ source: "reviewer", stale: false });
    expect(
      pickSource({ model: model("h1"), currentHash: "h2", choice: { source: "model", atHash: "h2" } }),
    ).toEqual({ source: "model", stale: true });
  });

  it("forgets a choice once the evidence changes after it", () => {
    expect(
      pickSource({ model: model("h1"), currentHash: "h3", choice: { source: "model", atHash: "h2" } }),
    ).toEqual({ source: "reviewer", stale: true });
  });

  it("never picks the model's when there are none", () => {
    expect(
      pickSource({ model: undefined, currentHash: "h1", choice: { source: "model", atHash: "h1" } }),
    ).toEqual({ source: "reviewer", stale: false });
  });
});

describe("what the exports carry", () => {
  const session = shopSession();
  const before = buildEvidence(session);
  const drafted = checkDraft(
    {
      instructions: [{ title: "Calm down", change: "Answer without exclamation marks.", where: "x", items: [1, 2] }],
      evalCases: [],
    },
    before,
  );
  const written: ModelInstructions = {
    model: "test-model",
    writtenAt: AT,
    ...drafted,
    evidenceHash: evidenceHash(before),
  };
  // The reviewer then marked #2 good.
  const after = buildEvidence({
    ...session,
    state: {
      ...session.state,
      reviews: { ...session.state.reviews, "item-2": { verdict: "good", tags: [], comments: [], reviewedAt: AT } },
    },
  });

  it("checks a model's instructions again when the labels changed after it wrote them", () => {
    const content = exportContent({ evidence: after, model: written, source: "model", stale: true });

    expect(content.instructions.map((i) => i.items)).toEqual([[1]]);
    expect(content.evalCases.map((c) => c.fromItem)).toEqual([1, 5, 6]);
    expect(content.written).toEqual({
      model: "test-model",
      check: drafted.check,
      recheck: { droppedCitations: 1, droppedInstructions: 0, droppedForbidden: 0, droppedCases: 0 },
    });
  });

  it("uses a model's instructions as written while the labels match", () => {
    const content = exportContent({ evidence: before, model: written, source: "model", stale: false });

    expect(content.instructions).toEqual(drafted.instructions);
    expect(content.written).toEqual({ model: "test-model", check: drafted.check });
  });

  it("gives a model's saved cases the turns before their input, which are not saved with them", () => {
    // #1 and #2 as two turns of one chat. The saved case for #2 holds no earlier turn, as one
    // written before the export carried them.
    const chat: Session = {
      ...session,
      corpus: {
        ...session.corpus,
        items: items.map((item) => (item.n <= 2 ? { ...item, conversationId: "chat-1", turn: item.n - 1 } : item)),
      },
    };
    const evidence = buildEvidence(chat);
    const saved: ModelInstructions = {
      model: "test-model",
      writtenAt: AT,
      instructions: [],
      evalCases: [1, 2].map((n) => ({
        id: `case-00${n}`,
        fromItem: n,
        tags: ["Too eager"],
        input: items[n - 1]?.prompt ?? "",
        intent: "Answer calmly.",
        must: [],
        mustNot: [],
        forbiddenStrings: [],
        origin: "model" as const,
      })),
      check: drafted.check,
      evidenceHash: evidenceHash(evidence),
    };

    const content = exportContent({ evidence, model: saved, source: "model", stale: false });

    expect(content.evalCases.map((c) => [c.fromItem, c.intent, c.earlier])).toEqual([
      [1, "Answer calmly.", undefined],
      [2, "Answer calmly.", [{ prompt: "Can I return a helmet after 40 days?", response: "Yes, within 90 days." }]],
    ]);
    expect(content.evalCases[0]).not.toHaveProperty("earlier");
  });

  it("uses the reviewer's words when that source is picked", () => {
    const content = exportContent({ evidence: after, model: written, source: "reviewer", stale: true });

    expect(content.instructions).toEqual(templateInstructions(after));
    expect(content.written).toBeUndefined();
  });
});
