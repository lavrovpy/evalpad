import { describe, expect, it } from "vitest";

import type { ModelInstructions } from "../../contracts/export";
import type { Comment, Ranking, ReviewAction, ReviewState, TagDef } from "../../contracts/review";
import { UNDO_LIMIT } from "../../contracts/review";
import { initialReviewState } from "./initialState";
import { reduce } from "./reducer";

const T1 = "2026-11-02T09:00:00.000Z";
const T2 = "2026-11-02T09:01:00.000Z";
const T3 = "2026-11-02T09:02:00.000Z";
const T4 = "2026-11-02T09:03:00.000Z";

const WRONG_LANG: TagDef = { id: "t-lang", name: "Wrong language", createdAt: T1 };
const UNSAFE: TagDef = { id: "t-unsafe", name: "Unsafe advice", fix: "Warn before risky steps.", createdAt: T1 };

const COMMENT: Comment = {
  id: "c1",
  field: "response",
  start: 0,
  end: 21,
  quote: "Yes, it is completely",
  body: "Overconfident about token storage.",
  createdAt: T1,
};

function run(state: ReviewState, ...actions: ReviewAction[]): ReviewState {
  return actions.reduce(reduce, state);
}

function withTags(...tags: TagDef[]): ReviewState {
  return { ...initialReviewState("s1"), tags };
}

function last<T>(list: T[]): T | undefined {
  return list[list.length - 1];
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

describe("verdict", () => {
  it("marks an item and records one undo step holding only that item", () => {
    const state = reduce(initialReviewState("s1"), { type: "verdict", itemId: "i1", verdict: "bad", at: T1 });

    expect(state.reviews).toEqual({ i1: { verdict: "bad", reviewedAt: T1, tags: [], comments: [] } });
    expect(state.undo).toStrictEqual([
      {
        label: "Marked bad",
        at: T1,
        itemId: "i1",
        before: { reviews: { i1: null } },
        after: { reviews: { i1: { verdict: "bad", reviewedAt: T1, tags: [], comments: [] } } },
      },
    ]);
  });

  it("clears the tags and the parked flag when an item is marked good", () => {
    const tagged = run(withTags(WRONG_LANG), { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T1 });
    const good = reduce(tagged, { type: "verdict", itemId: "i1", verdict: "good", at: T2 });
    expect(good.reviews.i1).toEqual({ verdict: "good", reviewedAt: T2, tags: [], comments: [] });
    expect(last(good.undo)?.label).toBe("Marked good");

    const parked = run(initialReviewState("s1"), { type: "park", itemId: "i2", parked: true, at: T1 });
    const bad = reduce(parked, { type: "verdict", itemId: "i2", verdict: "bad", at: T2 });
    expect(bad.reviews.i2).toEqual({ verdict: "bad", reviewedAt: T2, tags: [], comments: [] });
  });

  it("changes nothing when the item already has that verdict", () => {
    const state = run(initialReviewState("s1"), { type: "verdict", itemId: "i1", verdict: "good", at: T1 });
    expect(reduce(state, { type: "verdict", itemId: "i1", verdict: "good", at: T2 })).toBe(state);
  });

  it("clears the verdict, its time and the tags, keeping the reviewer's comments", () => {
    const state = run(
      withTags(WRONG_LANG),
      { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T1 },
      { type: "addComment", itemId: "i1", comment: COMMENT, at: T2 },
      { type: "verdict", itemId: "i1", verdict: null, at: T3 },
    );
    expect(state.reviews.i1).toEqual({ tags: [], comments: [COMMENT] });
    expect(last(state.undo)?.label).toBe("Cleared verdict");
  });

  it("removes a review that is left empty", () => {
    const state = run(
      initialReviewState("s1"),
      { type: "verdict", itemId: "i1", verdict: "good", at: T1 },
      { type: "verdict", itemId: "i1", verdict: null, at: T2 },
    );
    expect(state.reviews).toEqual({});
    expect(last(state.undo)?.after).toEqual({ reviews: { i1: null } });
  });
});

describe("score", () => {
  it("scores an item as one undo step and keeps the time", () => {
    const state = run(initialReviewState("s1"), { type: "score", itemId: "a", score: 3, at: T1 });
    expect(state.reviews.a).toEqual({ tags: [], comments: [], score: 3, reviewedAt: T1 });
    expect(state.undo).toHaveLength(1);
    expect(last(state.undo)).toMatchObject({ label: "Scored 3", itemId: "a", before: { reviews: { a: null } } });
  });

  it("changes nothing when the item already has that score", () => {
    const scored = run(initialReviewState("s1"), { type: "score", itemId: "a", score: 3, at: T1 });
    expect(reduce(scored, { type: "score", itemId: "a", score: 3, at: T2 })).toBe(scored);
  });

  it("replaces a score, and undo puts the earlier one back on the same item", () => {
    const state = run(
      initialReviewState("s1"),
      { type: "score", itemId: "a", score: 3, at: T1 },
      { type: "setCursor", itemId: "b" },
      { type: "score", itemId: "a", score: 1, at: T2 },
    );
    expect(state.reviews.a?.score).toBe(1);
    const undone = reduce(state, { type: "undo" });
    expect(undone.reviews.a).toMatchObject({ score: 3, reviewedAt: T1 });
    expect(undone.cursor).toBe("a");
  });

  it("removes a review that only held the score when the score is cleared, keeping a commented one", () => {
    const cleared = run(
      initialReviewState("s1"),
      { type: "score", itemId: "a", score: 2, at: T1 },
      { type: "score", itemId: "a", score: null, at: T2 },
    );
    expect(cleared.reviews.a).toBeUndefined();
    expect(last(cleared.undo)?.label).toBe("Cleared score");

    const commented = run(
      initialReviewState("s1"),
      { type: "score", itemId: "a", score: 2, at: T1 },
      { type: "addComment", itemId: "a", comment: COMMENT, at: T2 },
      { type: "score", itemId: "a", score: null, at: T3 },
    );
    expect(commented.reviews.a).toEqual({ tags: [], comments: [COMMENT] });
  });
});

describe("park", () => {
  it("sets an item aside instead of labelling it, keeping its note and comments", () => {
    const state = run(
      withTags(WRONG_LANG),
      { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T1 },
      { type: "setNote", itemId: "i1", note: "Ask a native speaker.", at: T2 },
      { type: "addComment", itemId: "i1", comment: COMMENT, at: T2 },
      { type: "park", itemId: "i1", parked: true, at: T3 },
    );
    expect(state.reviews.i1).toEqual({
      parked: true,
      tags: [],
      note: "Ask a native speaker.",
      comments: [COMMENT],
    });
    expect(last(state.undo)?.label).toBe("Set aside as not sure");
  });

  it("returns an item to the queue, and does nothing for an item that is not parked", () => {
    const parked = run(initialReviewState("s1"), { type: "park", itemId: "i1", parked: true, at: T1 });
    const back = reduce(parked, { type: "park", itemId: "i1", parked: false, at: T2 });
    expect(back.reviews).toEqual({});
    expect(last(back.undo)?.label).toBe("Returned to the queue");

    expect(reduce(back, { type: "park", itemId: "i1", parked: false, at: T3 })).toBe(back);
  });
});

describe("toggleTag", () => {
  it("does nothing for a tag that does not exist", () => {
    const state = withTags(WRONG_LANG);
    expect(reduce(state, { type: "toggleTag", itemId: "i1", tagId: "t-missing", at: T1 })).toBe(state);
  });

  it("marks an item bad in the same step when it adds a tag, as one undo entry", () => {
    const parked = run(withTags(WRONG_LANG), { type: "park", itemId: "i1", parked: true, at: T1 });
    const state = reduce(parked, { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T2 });

    expect(state.reviews.i1).toEqual({ verdict: "bad", reviewedAt: T2, tags: ["t-lang"], comments: [] });
    expect(state.undo).toHaveLength(2);
    expect(last(state.undo)).toStrictEqual({
      label: "Tagged “Wrong language”",
      at: T2,
      itemId: "i1",
      before: { reviews: { i1: { parked: true, tags: [], comments: [] } } },
      after: { reviews: { i1: { verdict: "bad", reviewedAt: T2, tags: ["t-lang"], comments: [] } } },
    });
  });

  it("keeps the verdict time of an item that is already bad", () => {
    const state = run(
      withTags(WRONG_LANG, UNSAFE),
      { type: "verdict", itemId: "i1", verdict: "bad", at: T1 },
      { type: "toggleTag", itemId: "i1", tagId: "t-unsafe", at: T2 },
      { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T3 },
    );
    expect(state.reviews.i1).toEqual({
      verdict: "bad",
      reviewedAt: T1,
      tags: ["t-unsafe", "t-lang"],
      comments: [],
    });
  });

  it("leaves the item bad when its last tag is removed", () => {
    const state = run(
      withTags(WRONG_LANG),
      { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T1 },
      { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T2 },
    );
    expect(state.reviews.i1).toEqual({ verdict: "bad", reviewedAt: T1, tags: [], comments: [] });
    expect(last(state.undo)?.label).toBe("Removed tag “Wrong language”");
  });
});

describe("createTag", () => {
  it("appends a trimmed tag and applies it to the item in one step", () => {
    const state = reduce(withTags(WRONG_LANG), {
      type: "createTag",
      tagId: "t-made-up",
      name: "  Made-up API  ",
      itemId: "i4",
      at: T2,
    });

    const created = { id: "t-made-up", name: "Made-up API", createdAt: T2 };
    expect(state.tags).toEqual([WRONG_LANG, created]);
    expect(state.reviews.i4).toEqual({ verdict: "bad", reviewedAt: T2, tags: ["t-made-up"], comments: [] });
    expect(state.undo).toStrictEqual([
      {
        label: "Created tag “Made-up API”",
        at: T2,
        itemId: "i4",
        before: { tags: [WRONG_LANG], reviews: { i4: null } },
        after: {
          tags: [WRONG_LANG, created],
          reviews: { i4: { verdict: "bad", reviewedAt: T2, tags: ["t-made-up"], comments: [] } },
        },
      },
    ]);
  });

  it("creates a tag without applying it when there is no item", () => {
    const state = reduce(withTags(), { type: "createTag", tagId: "t-vague", name: "Too vague", at: T1 });
    expect(state.tags).toEqual([{ id: "t-vague", name: "Too vague", createdAt: T1 }]);
    expect(state.reviews).toEqual({});
    expect(state.undo[0]?.itemId).toBeUndefined();
  });

  it("ignores an empty name", () => {
    const state = withTags(WRONG_LANG);
    expect(reduce(state, { type: "createTag", tagId: "t-x", name: "   ", itemId: "i1", at: T1 })).toBe(state);
  });

  it("reuses a tag with the same name in any case", () => {
    const state = reduce(withTags(WRONG_LANG), {
      type: "createTag",
      tagId: "t-dup",
      name: "wrong LANGUAGE ",
      itemId: "i2",
      at: T2,
    });
    expect(state.tags).toEqual([WRONG_LANG]);
    expect(state.reviews.i2?.tags).toEqual(["t-lang"]);
    expect(last(state.undo)?.label).toBe("Tagged “Wrong language”");

    expect(reduce(state, { type: "createTag", tagId: "t-dup", name: "Wrong language", itemId: "i2", at: T3 })).toBe(state);
    expect(reduce(state, { type: "createTag", tagId: "t-dup", name: "Wrong language", at: T3 })).toBe(state);
  });
});

describe("renameTag and setTagFix", () => {
  it("renames a tag to a trimmed name, and refuses an empty name", () => {
    const state = withTags(WRONG_LANG, UNSAFE);
    const renamed = reduce(state, { type: "renameTag", tagId: "t-lang", name: " Replied in English ", at: T2 });
    expect(renamed.tags[0]).toEqual({ ...WRONG_LANG, name: "Replied in English" });
    expect(last(renamed.undo)?.label).toBe("Renamed tag to “Replied in English”");

    expect(reduce(state, { type: "renameTag", tagId: "t-lang", name: "  ", at: T2 })).toBe(state);
    expect(reduce(state, { type: "renameTag", tagId: "t-lang", name: "wrong language", at: T2 }).tags[0]?.name).toBe(
      "wrong language",
    );
  });

  it("merges a tag renamed to another tag's name into that tag, as one undoable step", () => {
    const state = run(
      withTags(WRONG_LANG, UNSAFE),
      { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T1 },
      { type: "toggleTag", itemId: "i2", tagId: "t-lang", at: T1 },
      { type: "toggleTag", itemId: "i2", tagId: "t-unsafe", at: T1 },
    );

    const merged = reduce(state, { type: "renameTag", tagId: "t-lang", name: "unsafe ADVICE", at: T2 });

    expect(merged.tags).toEqual([UNSAFE]);
    expect(merged.reviews.i1?.tags).toEqual(["t-unsafe"]);
    expect(merged.reviews.i2?.tags).toEqual(["t-unsafe"]);
    expect(last(merged.undo)?.label).toBe("Merged “Wrong language” into “Unsafe advice”");
    expect(reduce(merged, { type: "undo" }).reviews).toEqual(state.reviews);
    expect(reduce(merged, { type: "undo" }).tags).toEqual(state.tags);
  });

  it("moves a queue filtered by the merged tag to the other tag, and undo and redo move it with the tags", () => {
    const state = run(
      withTags(WRONG_LANG, UNSAFE),
      { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T1 },
      { type: "setView", view: { tag: "t-lang" } },
    );

    const merged = reduce(state, { type: "renameTag", tagId: "t-lang", name: "Unsafe advice", at: T2 });
    expect(merged.view.tag).toBe("t-unsafe");

    const undone = reduce(merged, { type: "undo" });
    expect(undone.view.tag).toBe("t-lang");
    expect(reduce(undone, { type: "redo" }).view.tag).toBe("t-unsafe");
  });

  it("clears a queue filtered by a deleted tag, and undo filters by it again", () => {
    const state = run(withTags(WRONG_LANG), { type: "setView", view: { tag: "t-lang" } });
    const deleted = reduce(state, { type: "deleteTag", tagId: "t-lang", at: T2 });
    expect(deleted.view.tag).toBeNull();
    expect(reduce(deleted, { type: "undo" }).view.tag).toBe("t-lang");
  });

  it("gives the merged tag the other's fix when it has none of its own", () => {
    const merged = reduce(withTags(UNSAFE, WRONG_LANG), {
      type: "renameTag",
      tagId: "t-unsafe",
      name: "Wrong language",
      at: T2,
    });
    expect(merged.tags).toEqual([{ ...WRONG_LANG, fix: "Warn before risky steps." }]);
  });

  it("stores the fix trimmed and removes it when empty", () => {
    const fixed = reduce(withTags(WRONG_LANG), {
      type: "setTagFix",
      tagId: "t-lang",
      fix: " Answer in the language of the question. ",
      at: T2,
    });
    expect(fixed.tags[0]?.fix).toBe("Answer in the language of the question.");
    expect(last(fixed.undo)?.label).toBe("Edited the fix for “Wrong language”");

    const cleared = reduce(withTags(UNSAFE), { type: "setTagFix", tagId: "t-unsafe", fix: "  ", at: T2 });
    expect(cleared.tags[0]).toStrictEqual({ id: "t-unsafe", name: "Unsafe advice", createdAt: T1 });
  });

  it("folds consecutive fix edits of one tag into one undo step", () => {
    const typed = run(
      withTags(WRONG_LANG, UNSAFE),
      { type: "setTagFix", tagId: "t-lang", fix: "A", at: T1 },
      { type: "setTagFix", tagId: "t-lang", fix: "Ans", at: T2 },
      { type: "setTagFix", tagId: "t-lang", fix: "Answer in kind.", at: T3 },
    );
    expect(typed.undo).toHaveLength(1);
    expect(typed.undo[0]?.after.tags?.[0]?.fix).toBe("Answer in kind.");

    const undone = reduce(typed, { type: "undo" });
    expect(undone.tags).toEqual([WRONG_LANG, UNSAFE]);

    const other = reduce(typed, { type: "setTagFix", tagId: "t-unsafe", fix: "Say what can go wrong.", at: T4 });
    expect(other.undo).toHaveLength(2);
  });
});

describe("deleteTag", () => {
  const tagged = run(
    withTags(WRONG_LANG, UNSAFE),
    { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T1 },
    { type: "toggleTag", itemId: "i1", tagId: "t-unsafe", at: T1 },
    { type: "toggleTag", itemId: "i2", tagId: "t-lang", at: T2 },
    { type: "toggleTag", itemId: "i3", tagId: "t-unsafe", at: T2 },
  );

  it("removes the tag from the list and from every item, which stay bad", () => {
    const state = reduce(tagged, { type: "deleteTag", tagId: "t-lang", at: T3 });
    expect(state.tags).toEqual([UNSAFE]);
    expect(state.reviews.i1?.tags).toEqual(["t-unsafe"]);
    expect(state.reviews.i2).toEqual({ verdict: "bad", reviewedAt: T2, tags: [], comments: [] });
    expect(state.reviews.i3).toBe(tagged.reviews.i3);

    const entry = last(state.undo);
    expect(entry?.label).toBe("Deleted tag “Wrong language”");
    expect(Object.keys(entry?.before.reviews ?? {}).sort()).toEqual(["i1", "i2"]);
    expect(entry?.itemId).toBeUndefined();
  });

  it("undoes in one step across every item, and redoes it", () => {
    const deleted = reduce(tagged, { type: "deleteTag", tagId: "t-lang", at: T3 });
    const undone = reduce(deleted, { type: "undo" });

    expect(undone.tags).toEqual(tagged.tags);
    expect(undone.reviews).toEqual(tagged.reviews);
    expect(undone.undo).toEqual(tagged.undo);
    expect(undone.redo).toHaveLength(1);

    const redone = reduce(undone, { type: "redo" });
    expect(redone.tags).toEqual(deleted.tags);
    expect(redone.reviews).toEqual(deleted.reviews);
    expect(redone.redo).toEqual([]);
  });

  it("does nothing for an unknown tag", () => {
    expect(reduce(tagged, { type: "deleteTag", tagId: "t-missing", at: T3 })).toBe(tagged);
  });
});

describe("setNote", () => {
  it("stores the note as typed and removes a blank one", () => {
    const typed = reduce(initialReviewState("s1"), {
      type: "setNote",
      itemId: "i1",
      note: "  Should cite the refund policy.\n",
      at: T1,
    });
    expect(typed.reviews.i1?.note).toBe("  Should cite the refund policy.\n");
    expect(last(typed.undo)?.label).toBe("Edited note");

    const blank = reduce(typed, { type: "setNote", itemId: "i1", note: " \n ", at: T2 });
    expect(blank.reviews).toEqual({});
  });

  it("folds a run of keystrokes into one undo step that restores the note from before typing", () => {
    const start = run(
      initialReviewState("s1"),
      { type: "verdict", itemId: "i1", verdict: "bad", at: T1 },
      { type: "setNote", itemId: "i1", note: "Too long.", at: T1 },
      { type: "verdict", itemId: "i2", verdict: "good", at: T2 },
    );
    const typed = run(
      start,
      { type: "setNote", itemId: "i1", note: "Too long. S", at: T3 },
      { type: "setNote", itemId: "i1", note: "Too long. Sh", at: T3 },
      { type: "setNote", itemId: "i1", note: "Too long. Shorten it.", at: T4 },
    );

    expect(typed.undo).toHaveLength(start.undo.length + 1);
    const undone = reduce(typed, { type: "undo" });
    expect(undone.reviews.i1?.note).toBe("Too long.");
    expect(undone.cursor).toBe("i1");

    const redone = reduce(undone, { type: "redo" });
    expect(redone.reviews.i1?.note).toBe("Too long. Shorten it.");
  });

  it("leaves no undo step when typing ends with the note it began with", () => {
    const start = run(
      initialReviewState("s1"),
      { type: "setNote", itemId: "i1", note: "Use 30 days", at: T1 },
      { type: "verdict", itemId: "i2", verdict: "good", at: T2 },
    );
    const typed = run(
      start,
      { type: "setNote", itemId: "i1", note: "Use 30 days.", at: T3 },
      { type: "setNote", itemId: "i1", note: "Use 30 days", at: T3 },
    );
    expect(typed.undo).toEqual(start.undo);
  });

  it("starts a new step for another item's note", () => {
    const state = run(
      initialReviewState("s1"),
      { type: "setNote", itemId: "i1", note: "Good tone.", at: T1 },
      { type: "setNote", itemId: "i2", note: "Wrong currency.", at: T2 },
    );
    expect(state.undo.map((e) => e.itemId)).toEqual(["i1", "i2"]);
  });
});

describe("comments", () => {
  const withComment = run(initialReviewState("s1"), { type: "addComment", itemId: "i5", comment: COMMENT, at: T1 });

  it("adds a comment", () => {
    expect(withComment.reviews.i5).toEqual({ tags: [], comments: [COMMENT] });
    expect(last(withComment.undo)?.label).toBe("Added comment");
  });

  it("edits a comment, removing an empty suggestion and a false forbid", () => {
    const edited = run(withComment, {
      type: "editComment",
      itemId: "i5",
      commentId: "c1",
      changes: { body: "States a risk as safe.", suggestion: "It depends on XSS exposure.", forbid: true },
      at: T2,
    });
    expect(edited.reviews.i5?.comments[0]).toEqual({
      ...COMMENT,
      body: "States a risk as safe.",
      suggestion: "It depends on XSS exposure.",
      forbid: true,
    });
    expect(last(edited.undo)?.label).toBe("Edited comment");

    const unset = reduce(edited, {
      type: "editComment",
      itemId: "i5",
      commentId: "c1",
      changes: { suggestion: "", forbid: false },
      at: T3,
    });
    expect(unset.reviews.i5?.comments[0]).toStrictEqual({ ...COMMENT, body: "States a risk as safe." });
  });

  it("does nothing for an unknown comment", () => {
    const edit: ReviewAction = { type: "editComment", itemId: "i5", commentId: "c9", changes: { body: "x" }, at: T2 };
    expect(reduce(withComment, edit)).toBe(withComment);
    expect(reduce(withComment, { type: "deleteComment", itemId: "i5", commentId: "c9", at: T2 })).toBe(withComment);
  });

  it("deletes a comment and drops the review it leaves empty", () => {
    const state = reduce(withComment, { type: "deleteComment", itemId: "i5", commentId: "c1", at: T2 });
    expect(state.reviews).toEqual({});
    expect(last(state.undo)?.label).toBe("Deleted comment");
  });
});

describe("undo and redo", () => {
  const two = run(
    initialReviewState("s1"),
    { type: "verdict", itemId: "i1", verdict: "good", at: T1 },
    { type: "verdict", itemId: "i2", verdict: "bad", at: T2 },
    { type: "setCursor", itemId: "i3" },
  );

  it("restores the step before and shows its item, then reapplies it", () => {
    const undone = reduce(two, { type: "undo" });
    expect(undone.reviews).toEqual({ i1: two.reviews.i1 });
    expect(undone.cursor).toBe("i2");
    expect(undone.undo).toHaveLength(1);
    expect(undone.redo.map((e) => e.label)).toEqual(["Marked bad"]);

    const redone = reduce({ ...undone, cursor: "i1" }, { type: "redo" });
    expect(redone.reviews).toEqual(two.reviews);
    expect(redone.cursor).toBe("i2");
    expect(redone.undo).toEqual(two.undo);
    expect(redone.redo).toEqual([]);
  });

  it("changes nothing with nothing to undo or redo", () => {
    const fresh = initialReviewState("s1");
    expect(reduce(fresh, { type: "undo" })).toBe(fresh);
    expect(reduce(two, { type: "redo" })).toBe(two);
  });

  it("clears redo on a new change but not on a move", () => {
    const undone = reduce(two, { type: "undo" });
    expect(reduce(undone, { type: "setCursor", itemId: "i4" }).redo).toHaveLength(1);
    expect(reduce(undone, { type: "setNote", itemId: "i4", note: "Check later.", at: T3 }).redo).toEqual([]);
  });

  it("keeps at most UNDO_LIMIT steps, dropping the oldest", () => {
    const actions: ReviewAction[] = Array.from({ length: UNDO_LIMIT + 3 }, (_, i) => ({
      type: "verdict",
      itemId: `i${i}`,
      verdict: "good",
      at: T1,
    }));
    const state = run(initialReviewState("s1"), ...actions);
    expect(state.undo).toHaveLength(UNDO_LIMIT);
    expect(state.undo[0]?.itemId).toBe("i3");
    expect(last(state.undo)?.itemId).toBe(`i${UNDO_LIMIT + 2}`);
  });
});

describe("settings that are not review work", () => {
  const ranking: Ranking = { source: "signals", createdAt: T1, entries: { i1: { score: 70, reasons: ["Short"] } } };
  const instructions: ModelInstructions = {
    model: "claude-sonnet-5-5",
    writtenAt: T2,
    instructions: [],
    evalCases: [],
    check: { droppedCitations: 0, droppedInstructions: 0, droppedForbidden: 0, droppedCases: 0 },
    evidenceHash: "0abc123def4",
  };
  const base = reduce(
    run(
      initialReviewState("s1"),
      { type: "verdict", itemId: "i1", verdict: "good", at: T1 },
      { type: "verdict", itemId: "i2", verdict: "good", at: T1 },
    ),
    { type: "undo" },
  );

  it("sets the field without touching undo or redo", () => {
    const state = run(
      base,
      { type: "setCursor", itemId: "i7" },
      { type: "setView", view: { status: "bad", search: "refund" } },
      { type: "setRanking", ranking },
      { type: "setTarget", target: "prompts/support-agent.md" },
      { type: "setModelInstructions", value: instructions },
    );
    expect(state.cursor).toBe("i7");
    expect(state.view).toEqual({ order: "imported", status: "bad", tag: null, search: "refund" });
    expect(state.ranking).toBe(ranking);
    expect(state.target).toBe("prompts/support-agent.md");
    expect(state.modelInstructions).toBe(instructions);
    expect(state.undo).toBe(base.undo);
    expect(state.redo).toBe(base.redo);

    const cleared = run(state, { type: "setRanking", ranking: undefined }, { type: "setModelInstructions", value: undefined });
    expect("ranking" in cleared).toBe(false);
    expect("modelInstructions" in cleared).toBe(false);
  });

  it("returns the same state when the value is unchanged", () => {
    const state = run(base, { type: "setCursor", itemId: "i7" }, { type: "setTarget", target: "agent.md" });
    expect(reduce(state, { type: "setCursor", itemId: "i7" })).toBe(state);
    expect(reduce(state, { type: "setTarget", target: "agent.md" })).toBe(state);
    expect(reduce(state, { type: "setView", view: { status: "all" } })).toBe(state);
  });
});

describe("purity", () => {
  it("never mutates the state it is given", () => {
    const frozen = deepFreeze(
      run(
        withTags(WRONG_LANG, UNSAFE),
        { type: "toggleTag", itemId: "i1", tagId: "t-lang", at: T1 },
        { type: "addComment", itemId: "i1", comment: COMMENT, at: T1 },
        { type: "setNote", itemId: "i1", note: "Mixed languages.", at: T1 },
        { type: "verdict", itemId: "i2", verdict: "good", at: T1 },
        { type: "undo" },
      ),
    );
    const actions: ReviewAction[] = [
      { type: "verdict", itemId: "i1", verdict: "good", at: T2 },
      { type: "park", itemId: "i1", parked: true, at: T2 },
      { type: "toggleTag", itemId: "i1", tagId: "t-unsafe", at: T2 },
      { type: "createTag", tagId: "t-new", name: "Off topic", itemId: "i1", at: T2 },
      { type: "renameTag", tagId: "t-lang", name: "Language", at: T2 },
      { type: "setTagFix", tagId: "t-lang", fix: "Match the user.", at: T2 },
      { type: "deleteTag", tagId: "t-lang", at: T2 },
      { type: "setNote", itemId: "i1", note: "Mixed languages, twice.", at: T2 },
      { type: "editComment", itemId: "i1", commentId: "c1", changes: { body: "Edited" }, at: T2 },
      { type: "deleteComment", itemId: "i1", commentId: "c1", at: T2 },
      { type: "undo" },
      { type: "redo" },
      { type: "setView", view: { order: "likely-problems" } },
    ];
    for (const action of actions) expect(() => reduce(frozen, action)).not.toThrow();
  });
});
