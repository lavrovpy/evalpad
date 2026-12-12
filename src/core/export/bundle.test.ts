import { describe, expect, it } from "vitest";

import { EXPORT_VERSION } from "../../contracts/export";
import type { Item } from "../../contracts/items";
import type { Comment, Review, TagDef } from "../../contracts/review";
import type { Session } from "../../contracts/session";
import { APP_NAME } from "../../brand";
import { initialReviewState } from "../review/initialState";
import { buildBundle } from "./bundle";
import { buildEvidence } from "./evidence";
import { templateEvalCases, templateInstructions } from "./template";

// An invented session: questions to the chat assistant of Pennant Rail, a train operator
// that does not exist.

const AT = "2026-11-04T08:00:00.000Z";
const EXPORTED_AT = "2026-11-04T12:30:00.000Z";

const ITEMS: Item[] = [
  { id: "a1", n: 1, prompt: "Is the 7:10 to Harwick on time?", response: "Yes, it is on time." },
  { id: "b2", n: 2, prompt: "Can I bring a bike?", response: "Bikes ride free on every train, any time." },
  { id: "c3", n: 3, prompt: "Where do I buy a ticket?", response: "At the machine or in the app." },
  { id: "d4", n: 4, prompt: "Is there wifi?", response: "Yes, on all trains." },
  { id: "e5", n: 5, prompt: "Do you sell day passes?", response: "Yes, for 18 pounds." },
  { id: "f6", n: 6, prompt: "Is the café open?", response: "The café opens at 9." },
];

const TAGS: TagDef[] = [
  { id: "t1", name: "Made-up policy", fix: "Quote the bike policy page.", createdAt: AT },
  { id: "t2", name: "Too sure", createdAt: AT },
  { id: "t3", name: "Rude", createdAt: AT },
];

function comment(text: string, quote: string, body: string, extra: Partial<Comment> = {}): Comment {
  const start = text.indexOf(quote);
  return { id: `c${start}`, field: "response", start, end: start + quote.length, quote, body, createdAt: AT, ...extra };
}

function railSession(reviews: Record<string, Review>): Session {
  return {
    meta: {
      id: "rail",
      name: "Pennant Rail chat, November",
      createdAt: AT,
      updatedAt: AT,
      format: "chatgpt-export",
      counts: { total: 0, reviewed: 0, good: 0, bad: 0, parked: 0, commented: 0 },
    },
    corpus: { sessionId: "rail", items: ITEMS, conversations: {}, warnings: [] },
    state: { ...initialReviewState("rail"), tags: TAGS, reviews, target: "bot/prompts/system.txt" },
  };
}

const BIKES = ITEMS[1]?.response ?? "";

function bundleOf(session: Session) {
  const evidence = buildEvidence(session);
  return buildBundle({
    session,
    evidence,
    instructions: templateInstructions(evidence),
    evalCases: templateEvalCases(evidence),
    exportedAt: EXPORTED_AT,
  });
}

const REVIEWS: Record<string, Review> = {
  b2: {
    verdict: "bad",
    tags: ["t2", "t1"],
    note: "Say bikes need a reservation at peak times.",
    comments: [
      comment(BIKES, "any time", "Not at peak times.", { suggestion: "outside peak hours", forbid: true }),
      comment(BIKES, "ride free", "Gone now.", { start: 0, end: 4, quote: "Bikes go free" }),
    ],
    reviewedAt: AT,
  },
  a1: { verdict: "good", tags: [], comments: [], reviewedAt: AT },
  c3: { tags: [], comments: [], parked: true },
  d4: { tags: [], comments: [], note: "Check: are there trains without wifi?" },
  e5: { tags: [], comments: [] },
  f6: { verdict: "bad", tags: [], comments: [], reviewedAt: AT },
};

describe("buildBundle", () => {
  it("names the app, the export version and the time, and describes the session from the evidence", () => {
    const bundle = bundleOf(railSession(REVIEWS));

    expect(bundle).toMatchObject({
      app: APP_NAME,
      version: EXPORT_VERSION,
      exportedAt: EXPORTED_AT,
      session: {
        name: "Pennant Rail chat, November",
        format: "chatgpt-export",
        counts: { total: 6, reviewed: 3, good: 1, bad: 2, parked: 1, commented: 2 },
        order: "imported",
        target: "bot/prompts/system.txt",
      },
    });
    expect(bundle.session).not.toHaveProperty("rankedBy");
  });

  it("lists every item the reviewer touched, in item order, and leaves the untouched ones out", () => {
    const bundle = bundleOf(railSession(REVIEWS));

    expect(bundle.items.map((i) => [i.n, i.verdict, i.parked])).toEqual([
      [1, "good", false],
      [2, "bad", false],
      [3, null, true],
      [4, null, false],
      [6, "bad", false],
    ]);
  });

  it("carries tag names, the note and the comments with their offsets and orphaned flag", () => {
    const bikes = bundleOf(railSession(REVIEWS)).items.find((i) => i.n === 2);

    expect(bikes).toEqual({
      n: 2,
      id: "b2",
      prompt: "Can I bring a bike?",
      response: BIKES,
      verdict: "bad",
      parked: false,
      tags: ["Made-up policy", "Too sure"],
      note: "Say bikes need a reservation at peak times.",
      comments: [
        { field: "response", quote: "Bikes go free", body: "Gone now.", orphaned: true, start: 0, end: 4 },
        {
          field: "response",
          quote: "any time",
          body: "Not at peak times.",
          suggestion: "outside peak hours",
          forbid: true,
          start: BIKES.indexOf("any time"),
          end: BIKES.indexOf("any time") + "any time".length,
        },
      ],
    });
  });

  it("lists every tag with its fix and the number of bad items that carry it", () => {
    expect(bundleOf(railSession(REVIEWS)).tags).toEqual([
      { name: "Made-up policy", fix: "Quote the bike policy page.", count: 1 },
      { name: "Too sure", count: 1 },
      { name: "Rude", count: 0 },
    ]);
  });

  it("carries the instructions and eval cases it was given", () => {
    const session = railSession(REVIEWS);
    const evidence = buildEvidence(session);
    const instructions = templateInstructions(evidence);
    const evalCases = templateEvalCases(evidence);

    const bundle = buildBundle({ session, evidence, instructions, evalCases, exportedAt: EXPORTED_AT });

    expect(bundle.instructions).toEqual(instructions);
    expect(bundle.evalCases).toEqual(evalCases);
  });

  it("carries every turn before an eval case's input, whole, however many there are", () => {
    // All six questions as one chat; the last is turn 6. The Markdown quotes three turns and clips at 700.
    const long = `${"The 7:10 to Harwick calls at every station on the coast line. ".repeat(20)}End.`;
    const session = railSession({ f6: { verdict: "bad", tags: [], comments: [], note: "Say the café is closed.", reviewedAt: AT } });
    session.corpus.items = ITEMS.map((item) => ({
      ...item,
      conversationId: "trip",
      turn: item.n - 1,
      ...(item.n === 1 ? { response: long } : {}),
    }));

    const bundle = bundleOf(session);

    expect(long.length).toBeGreaterThan(700);
    expect(bundle.version).toBe(1);
    expect(bundle.evalCases).toHaveLength(1);
    expect(bundle.evalCases[0]).toMatchObject({ fromItem: 6, input: "Is the café open?" });
    expect(bundle.evalCases[0]?.earlier).toEqual([
      { prompt: "Is the 7:10 to Harwick on time?", response: long },
      { prompt: "Can I bring a bike?", response: BIKES },
      { prompt: "Where do I buy a ticket?", response: "At the machine or in the app." },
      { prompt: "Is there wifi?", response: "Yes, on all trains." },
      { prompt: "Do you sell day passes?", response: "Yes, for 18 pounds." },
    ]);
  });

  it("flags instructions a model wrote before the labels changed, and only those", () => {
    const session = railSession(REVIEWS);
    const evidence = buildEvidence(session);
    const input = { session, evidence, instructions: [], evalCases: [], exportedAt: EXPORTED_AT };

    expect(buildBundle({ ...input, labelsChangedAfterInstructions: true }).labelsChangedAfterInstructions).toBe(true);
    expect(buildBundle(input)).not.toHaveProperty("labelsChangedAfterInstructions");
    expect(buildBundle({ ...input, labelsChangedAfterInstructions: false })).not.toHaveProperty(
      "labelsChangedAfterInstructions",
    );
  });

  it("survives a JSON round trip unchanged, so a program reads what the app wrote", () => {
    const bundle = bundleOf(railSession(REVIEWS));

    expect(JSON.parse(JSON.stringify(bundle))).toStrictEqual(bundle);
  });

  it("does not report a set-aside item as good or bad, as the counts do not", () => {
    const bundle = bundleOf(railSession({ f6: { verdict: "bad", parked: true, tags: [], comments: [] } }));

    expect(bundle.items).toMatchObject([{ n: 6, verdict: null, parked: true }]);
    expect(bundle.session.counts).toMatchObject({ bad: 0, parked: 1 });
  });
});
