import { describe, expect, it } from "vitest";

import type { ReviewCounts } from "../../contracts/review";
import { everyItemDecided, queueRowName } from "./status";

describe("queueRowName", () => {
  it("is the number and the prompt for an item with no verdict and no comment", () => {
    expect(queueRowName({ n: 3, snippet: "how do I reverse a list", mark: undefined, comments: 0 })).toBe(
      "#3 how do I reverse a list",
    );
  });

  it("says the verdict after the number, so it is not carried by colour alone", () => {
    expect(queueRowName({ n: 3, snippet: "how do I reverse a list", mark: "bad", comments: 0 })).toBe(
      "#3 bad: how do I reverse a list",
    );
    expect(queueRowName({ n: 4, snippet: "hi", mark: "good", comments: 0 })).toBe("#4 good: hi");
    expect(queueRowName({ n: 5, snippet: "hi", mark: "parked", comments: 0 })).toBe("#5 not sure: hi");
  });

  it("counts the comments", () => {
    expect(queueRowName({ n: 3, snippet: "hi", mark: "bad", comments: 2 })).toBe("#3 bad, 2 comments: hi");
    expect(queueRowName({ n: 7, snippet: "hi", mark: undefined, comments: 1 })).toBe("#7 1 comment: hi");
  });

  it("says the score of a scoring round's item", () => {
    expect(queueRowName({ n: 2, snippet: "Ship it.", mark: undefined, comments: 1, score: 3 })).toBe(
      "#2 scored 3, 1 comment: Ship it.",
    );
  });
});

describe("everyItemDecided", () => {
  const counts = (over: Partial<ReviewCounts>): ReviewCounts => ({
    total: 24,
    reviewed: 0,
    good: 0,
    bad: 0,
    parked: 0,
    commented: 0,
    ...over,
  });

  it("is true once every item has a verdict or is set aside", () => {
    expect(everyItemDecided(counts({ reviewed: 20, good: 15, bad: 5, parked: 4 }))).toBe(true);
    expect(everyItemDecided(counts({ reviewed: 24, good: 24 }))).toBe(true);
  });

  it("is false while any item is still open", () => {
    expect(everyItemDecided(counts({ reviewed: 20, good: 20, parked: 3 }))).toBe(false);
    expect(everyItemDecided(counts({}))).toBe(false);
  });

  it("is false for a session with no items", () => {
    expect(everyItemDecided(counts({ total: 0 }))).toBe(false);
  });
});
