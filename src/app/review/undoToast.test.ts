import { describe, expect, it } from "vitest";

import type { ReviewAction, ReviewState } from "../../contracts/review";
import { initialReviewState } from "../../core/review/initialState";
import { reduce } from "../../core/review/reducer";
import { toastFor } from "./undoToast";

const at = "2026-12-12T10:00:00.000Z";
const numbers: Record<string, number> = { a: 12, b: 13 };
const numberOf = (id: string) => numbers[id];

function run(state: ReviewState, action: ReviewAction): { message: string | null; state: ReviewState } {
  const next = reduce(state, action);
  return { message: toastFor(state, next, action, numberOf), state: next };
}

describe("toastFor", () => {
  const start = initialReviewState("s1");

  it("says what a step did and to which item, in the reducer's words", () => {
    expect(run(start, { type: "verdict", itemId: "a", verdict: "bad", at }).message).toBe("#12: Marked bad");
  });

  it("leaves out the item number for a step on the tag list alone", () => {
    const tagged = reduce(start, { type: "createTag", tagId: "t1", name: "wrong hours", itemId: "a", at });
    expect(run(tagged, { type: "renameTag", tagId: "t1", name: "wrong opening hours", at }).message).toBe(
      "Renamed tag to “wrong opening hours”",
    );
  });

  it("says nothing for a step that changed nothing", () => {
    const bad = reduce(start, { type: "verdict", itemId: "a", verdict: "bad", at });
    expect(run(bad, { type: "verdict", itemId: "a", verdict: "bad", at }).message).toBeNull();
  });

  it("says nothing while a note is being typed", () => {
    const first = run(start, { type: "setNote", itemId: "a", note: "s", at });
    expect(first.message).toBeNull();
    expect(run(first.state, { type: "setNote", itemId: "a", note: "sa", at }).message).toBeNull();
  });

  it("says nothing for changes that are not review work", () => {
    expect(run(start, { type: "setCursor", itemId: "b" }).message).toBeNull();
    expect(run(start, { type: "setView", view: { search: "helmet" } }).message).toBeNull();
  });

  it("names the step that undo and redo replayed", () => {
    const marked = reduce(start, { type: "verdict", itemId: "b", verdict: "good", at });
    const undone = run(marked, { type: "undo" });
    expect(undone.message).toBe("Undone · #13: Marked good");
    expect(run(undone.state, { type: "redo" }).message).toBe("Redone · #13: Marked good");
  });

  it("says nothing when there was nothing to undo", () => {
    expect(run(start, { type: "undo" }).message).toBeNull();
  });
});
