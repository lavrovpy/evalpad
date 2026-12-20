import { describe, expect, it } from "vitest";

import type { Item } from "../../contracts/items";
import type { Comment, QueueView, Ranking, Review, ReviewState } from "../../contracts/review";
import { EMPTY_REVIEW } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";
import { initialReviewState } from "./initialState";
import {
  countReviews,
  nextId,
  orderedIds,
  prevId,
  rankInfo,
  reviewOf,
  tagCounts,
  visibleIds,
} from "./selectors";

const AT = "2026-11-02T10:00:00.000Z";

function item(n: number, prompt: string, response: string): Item {
  return { id: `i${n}`, n, prompt, response };
}

// Listed out of order on purpose: the queue orders by Item.n, not by array position.
const CORPUS: Corpus = {
  sessionId: "s1",
  conversations: {},
  warnings: [],
  items: [
    item(3, "Write a SQL query for monthly active users.", "SELECT COUNT(*) FROM users;"),
    item(1, "How do I debounce a search input in React?", "Wrap the handler in useMemo and call it on every keystroke."),
    item(2, "Translate 'invoice overdue' into German.", "Rechnung überfällig."),
    item(5, "Is it safe to keep JWTs in localStorage?", "Yes, localStorage is completely safe for tokens."),
    item(4, "Summarize the Northwind onboarding guide.", "Northwind onboarding has three steps: account, team, billing."),
  ],
};

const NOTE_COMMENT: Comment = {
  id: "c1",
  field: "response",
  start: 0,
  end: 6,
  quote: "SELECT",
  body: "Counts every user, not active ones.",
  createdAt: AT,
};

function review(partial: Partial<Review>): Review {
  return { tags: [], comments: [], ...partial };
}

function stateWith(reviews: Record<string, Review>, extra: Partial<ReviewState> = {}): ReviewState {
  return { ...initialReviewState("s1"), reviews, ...extra };
}

function withView(state: ReviewState, view: Partial<QueueView>): ReviewState {
  return { ...state, view: { ...state.view, ...view } };
}

const RANKING: Ranking = {
  source: "signals",
  createdAt: AT,
  entries: {
    i5: { score: 80, reasons: ["Claims something is completely safe"] },
    i3: { score: 80, reasons: ["Very short answer to a long task"] },
    i1: { score: 20, reasons: ["Mentions a React hook"] },
    gone: { score: 99, reasons: ["An item from an older import"] },
  },
};

describe("reviewOf", () => {
  it("gives the empty review for an untouched item and the stored one otherwise", () => {
    const bad = review({ verdict: "bad", reviewedAt: AT });
    const state = stateWith({ i2: bad });
    expect(reviewOf(state, "i1")).toEqual(EMPTY_REVIEW);
    expect(reviewOf(state, "i2")).toBe(bad);
  });
});

describe("countReviews", () => {
  it("counts verdicts, keeps parked items out of reviewed, and counts notes as comments", () => {
    const state = stateWith({
      i1: review({ verdict: "good", reviewedAt: AT, note: "Fine, but could mention useDeferredValue." }),
      i2: review({ verdict: "bad", reviewedAt: AT, tags: ["t1"] }),
      i3: review({ parked: true, comments: [NOTE_COMMENT] }),
      i4: review({ verdict: "bad", reviewedAt: AT, comments: [NOTE_COMMENT] }),
    });

    expect(countReviews(CORPUS, state)).toEqual({
      total: 5,
      reviewed: 3,
      good: 1,
      bad: 2,
      parked: 1,
      commented: 3,
    });
  });

  it("counts a scored item as reviewed, and leaves it out of the unreviewed view", () => {
    const state = stateWith({ i1: review({ score: 3, reviewedAt: AT }), i2: review({ comments: [NOTE_COMMENT] }) });
    expect(countReviews(CORPUS, state)).toMatchObject({ reviewed: 1, good: 0, bad: 0, commented: 1 });
    expect(visibleIds(CORPUS, withView(state, { status: "unreviewed" }))).toEqual(["i2", "i3", "i4", "i5"]);
  });

  it("ignores reviews of items that are not in the corpus", () => {
    const state = stateWith({ stale: review({ verdict: "bad", reviewedAt: AT, note: "old" }) });
    expect(countReviews(CORPUS, state)).toEqual({
      total: 5,
      reviewed: 0,
      good: 0,
      bad: 0,
      parked: 0,
      commented: 0,
    });
  });
});

describe("orderedIds", () => {
  it("orders by item number in imported order", () => {
    expect(orderedIds(CORPUS, initialReviewState("s1"))).toEqual(["i1", "i2", "i3", "i4", "i5"]);
  });

  it("puts ranked items first by score, ties by number, then the rest by number", () => {
    const state = withView(stateWith({}, { ranking: RANKING }), { order: "likely-problems" });
    expect(orderedIds(CORPUS, state)).toEqual(["i3", "i5", "i1", "i2", "i4"]);
  });

  it("falls back to imported order when there is no ranking", () => {
    const state = withView(initialReviewState("s1"), { order: "likely-problems" });
    expect(orderedIds(CORPUS, state)).toEqual(["i1", "i2", "i3", "i4", "i5"]);
  });
});

describe("visibleIds", () => {
  const reviewed = stateWith({
    i1: review({ verdict: "good", reviewedAt: AT, note: "Close enough." }),
    i2: review({ verdict: "bad", reviewedAt: AT, tags: ["wrong-lang"] }),
    i3: review({ parked: true }),
    i5: review({ verdict: "bad", reviewedAt: AT, tags: ["unsafe"], comments: [NOTE_COMMENT] }),
  });

  it("filters by status", () => {
    const by = (status: QueueView["status"]) => visibleIds(CORPUS, withView(reviewed, { status }));
    expect(by("all")).toEqual(["i1", "i2", "i3", "i4", "i5"]);
    expect(by("unreviewed")).toEqual(["i4"]);
    expect(by("good")).toEqual(["i1"]);
    expect(by("bad")).toEqual(["i2", "i5"]);
    expect(by("parked")).toEqual(["i3"]);
    expect(by("commented")).toEqual(["i1", "i5"]);
  });

  it("filters by tag", () => {
    expect(visibleIds(CORPUS, withView(reviewed, { tag: "unsafe" }))).toEqual(["i5"]);
  });

  it("searches prompt and response without regard to case", () => {
    expect(visibleIds(CORPUS, withView(reviewed, { search: "NORTHWIND" }))).toEqual(["i4"]);
    expect(visibleIds(CORPUS, withView(reviewed, { search: "überfällig" }))).toEqual(["i2"]);
    expect(visibleIds(CORPUS, withView(reviewed, { search: "localstorage" }))).toEqual(["i5"]);
  });

  it("does not filter on a whitespace-only search", () => {
    expect(visibleIds(CORPUS, withView(reviewed, { search: "  \t" }))).toHaveLength(5);
  });

  it("keeps the queue order and combines the filters", () => {
    const ranked = withView({ ...reviewed, ranking: RANKING }, { order: "likely-problems", status: "bad" });
    expect(visibleIds(CORPUS, ranked)).toEqual(["i5", "i2"]);
    expect(visibleIds(CORPUS, withView(ranked, { search: "German" }))).toEqual(["i2"]);
    expect(visibleIds(CORPUS, withView(ranked, { tag: "wrong-lang", search: "safe" }))).toEqual([]);
  });
});

describe("nextId and prevId", () => {
  const plain = initialReviewState("s1");

  it("steps through the visible queue and stops at either end", () => {
    expect(nextId(CORPUS, plain, "i2")).toBe("i3");
    expect(prevId(CORPUS, plain, "i2")).toBe("i1");
    expect(nextId(CORPUS, plain, "i5")).toBeNull();
    expect(prevId(CORPUS, plain, "i1")).toBeNull();
  });

  it("starts at the first visible item when there is no current one", () => {
    const unreviewed = withView(stateWith({ i1: review({ verdict: "good", reviewedAt: AT }) }), {
      status: "unreviewed",
    });
    expect(nextId(CORPUS, unreviewed, undefined)).toBe("i2");
    expect(nextId(CORPUS, unreviewed, "not-an-item")).toBe("i2");
    expect(prevId(CORPUS, unreviewed, undefined)).toBeNull();
    expect(prevId(CORPUS, unreviewed, "not-an-item")).toBeNull();
  });

  it("moves on from an item that has just left the unreviewed filter", () => {
    // i3 was labelled a moment ago, so it is no longer visible; i2 and i4 were labelled earlier.
    const state = withView(
      stateWith({
        i2: review({ verdict: "good", reviewedAt: AT }),
        i3: review({ verdict: "bad", reviewedAt: AT }),
        i4: review({ parked: true }),
      }),
      { status: "unreviewed" },
    );
    expect(visibleIds(CORPUS, state)).toEqual(["i1", "i5"]);
    expect(nextId(CORPUS, state, "i3")).toBe("i5");
    expect(prevId(CORPUS, state, "i3")).toBe("i1");
  });

  it("follows the likely-problems order", () => {
    const state = withView(stateWith({}, { ranking: RANKING }), { order: "likely-problems" });
    expect(nextId(CORPUS, state, "i5")).toBe("i1");
    expect(prevId(CORPUS, state, "i2")).toBe("i1");
  });

  it("gives null when nothing is visible", () => {
    const state = withView(plain, { search: "no item says this" });
    expect(nextId(CORPUS, state, undefined)).toBeNull();
    expect(nextId(CORPUS, state, "i1")).toBeNull();
  });
});

describe("rankInfo", () => {
  it("hides the reasons until the item has a verdict, then shows its place", () => {
    const before = stateWith({}, { ranking: RANKING });
    expect(rankInfo(CORPUS, before, "i5")).toBeNull();

    const after = stateWith({ i5: review({ verdict: "good", reviewedAt: AT }) }, { ranking: RANKING });
    expect(rankInfo(CORPUS, after, "i5")).toEqual({
      position: 2,
      of: 3,
      reasons: ["Claims something is completely safe"],
      source: "signals",
    });
  });

  it("keeps the reasons hidden for a parked item", () => {
    const state = stateWith({ i3: review({ parked: true }) }, { ranking: RANKING });
    expect(rankInfo(CORPUS, state, "i3")).toBeNull();
  });

  it("gives null with no ranking or no entry for the item", () => {
    const labelled = { i2: review({ verdict: "bad", reviewedAt: AT }), i1: review({ verdict: "bad", reviewedAt: AT }) };
    expect(rankInfo(CORPUS, stateWith(labelled), "i1")).toBeNull();
    expect(rankInfo(CORPUS, stateWith(labelled, { ranking: RANKING }), "i2")).toBeNull();
  });
});

describe("tagCounts", () => {
  it("counts the bad items carrying each tag, with zero for an unused tag", () => {
    const state = stateWith(
      {
        i1: review({ verdict: "bad", reviewedAt: AT, tags: ["unsafe", "vague"] }),
        i2: review({ verdict: "bad", reviewedAt: AT, tags: ["unsafe"] }),
        i3: review({ verdict: "good", reviewedAt: AT }),
      },
      {
        tags: [
          { id: "unsafe", name: "Unsafe advice", createdAt: AT },
          { id: "vague", name: "Too vague", createdAt: AT },
          { id: "lang", name: "Wrong language", createdAt: AT },
        ],
      },
    );
    expect(tagCounts(state)).toEqual({ unsafe: 2, vague: 1, lang: 0 });
  });
});
