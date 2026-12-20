import { describe, expect, it } from "vitest";

import type { Item } from "../../contracts/items";
import type { Comment, Review } from "../../contracts/review";
import { SCORES_KIND } from "../../contracts/scoring";
import type { Corpus } from "../../contracts/session";
import { initialReviewState } from "../review/initialState";
import { buildScores, commentText } from "./scores";

const AT = "2026-12-20T08:00:00.000Z";

function item(n: number, sourceId: string, response: string): Item {
  return { id: `h${n}`, n, prompt: "", response, sourceId };
}

const CORPUS: Corpus = {
  sessionId: "s",
  conversations: {},
  warnings: [],
  // Out of order on purpose: scores follow the round's order, which is Item.n.
  items: [item(2, "s2", "I reckon it might work."), item(1, "s1", "Short answer: no."), item(3, "s3", "Ship it.")],
  scoring: { round: "2026-12-20-r1", scale: { min: 1, max: 4, labels: {} } },
};

function comment(partial: Partial<Comment> & Pick<Comment, "quote" | "body">): Comment {
  return { id: partial.quote, field: "response", start: 0, end: partial.quote.length, createdAt: AT, ...partial };
}

function reviewed(reviews: Record<string, Review>) {
  return { ...initialReviewState("s"), reviews };
}

describe("buildScores", () => {
  it("writes scored items by the round's ids, in the round's order, and leaves unscored ones out", () => {
    const state = reviewed({
      h2: { tags: [], comments: [], score: 1, reviewedAt: AT },
      h1: { tags: [], comments: [], score: 4, reviewedAt: AT },
      // Commented but not scored: still left out.
      h3: { tags: [], comments: [comment({ quote: "Ship it.", body: "Too curt." })] },
    });
    expect(buildScores(CORPUS, state, AT)).toEqual({
      kind: SCORES_KIND,
      round: "2026-12-20-r1",
      scoredAt: AT,
      scores: [
        { id: "s1", score: 4 },
        { id: "s2", score: 1 },
      ],
    });
  });

  it("writes no null anywhere", () => {
    const state = reviewed({ h1: { tags: [], comments: [], score: 2, reviewedAt: AT } });
    expect(JSON.stringify(buildScores(CORPUS, state, AT))).not.toContain("null");
  });

  it("carries an item's comments as its comment", () => {
    const state = reviewed({
      h2: { tags: [], comments: [comment({ quote: "I reckon it might work.", body: "Too unsure for me." })], score: 2, reviewedAt: AT },
    });
    expect(buildScores(CORPUS, state, AT)?.scores).toEqual([{ id: "s2", score: 2, comment: "Too unsure for me." }]);
  });

  it("is null for a session that is not a scoring round", () => {
    const { scoring: _scoring, ...plain } = CORPUS;
    expect(buildScores(plain, reviewed({}), AT)).toBeNull();
  });
});

describe("commentText", () => {
  const sentence = "I reckon it might perhaps work.";

  it("gives a comment on the whole sentence as its words alone", () => {
    expect(commentText([comment({ quote: sentence, body: " Not me. " })], sentence)).toBe("Not me.");
  });

  it("names the passage of a passage comment, adds what it should have said, one comment per line", () => {
    const comments = [
      comment({ quote: "reckon", start: 2, end: 8, body: "Never say this.", suggestion: "think" }),
      comment({ quote: "might perhaps", start: 12, end: 25, body: "Double hedge." }),
    ];
    expect(commentText(comments, sentence)).toBe("“reckon”: Never say this. Instead: “think”\n“might perhaps”: Double hedge.");
  });

  it("is undefined with no comments", () => {
    expect(commentText([], sentence)).toBeUndefined();
  });
});
