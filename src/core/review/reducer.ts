// Every change to a review goes through reduce(). Review work (labels, tags, notes,
// comments) is undoable: each step records the reviews and tag list it changed, before and
// after, so undo and redo replay a patch instead of re-running an action.

import {
  UNDO_LIMIT,
  type Comment,
  type QueueView,
  type Review,
  type ReviewAction,
  type ReviewState,
  type TagDef,
  type UndoEntry,
  type UndoPatch,
} from "../../contracts/review";

const NOTE_LABEL = "Edited note";

/** What an undoable action wants the state to become, before it is compared with the state. */
interface Change {
  label: string;
  itemId?: string;
  /** New reviews by item id; null removes the review. */
  reviews?: Record<string, Review | null>;
  tags?: TagDef[];
  /** Where the queue's tag filter goes when the change removes the tag it filters by. */
  viewTag?: string | null;
}

export function reduce(state: ReviewState, action: ReviewAction): ReviewState {
  switch (action.type) {
    case "undo":
      return replay(state, "undo");
    case "redo":
      return replay(state, "redo");
    case "setCursor":
      return state.cursor === action.itemId ? state : { ...state, cursor: action.itemId };
    case "setView": {
      const view: QueueView = { ...state.view };
      for (const [key, value] of Object.entries(action.view)) {
        if (value !== undefined) Object.assign(view, { [key]: value });
      }
      return same(view, state.view) ? state : { ...state, view };
    }
    case "setRanking": {
      if (state.ranking === action.ranking) return state;
      const { ranking: _old, ...rest } = state;
      return action.ranking ? { ...rest, ranking: action.ranking } : rest;
    }
    case "setTarget":
      return state.target === action.target ? state : { ...state, target: action.target };
    case "setModelInstructions": {
      if (state.modelInstructions === action.value) return state;
      const { modelInstructions: _old, ...rest } = state;
      return action.value ? { ...rest, modelInstructions: action.value } : rest;
    }
    default:
      return commit(state, change(state, action), action);
  }
}

type WorkAction = Exclude<
  ReviewAction,
  { type: "undo" | "redo" | "setCursor" | "setView" | "setRanking" | "setTarget" | "setModelInstructions" }
>;

function change(state: ReviewState, action: WorkAction): Change | null {
  switch (action.type) {
    case "verdict": {
      const current = reviewOf(state, action.itemId);
      if (action.verdict !== null && current.verdict === action.verdict) return null;
      const next =
        action.verdict === null
          ? { ...current, verdict: undefined, reviewedAt: undefined, tags: [] }
          : {
              ...current,
              verdict: action.verdict,
              reviewedAt: action.at,
              parked: undefined,
              tags: action.verdict === "good" ? [] : current.tags,
            };
      const label =
        action.verdict === "good" ? "Marked good" : action.verdict === "bad" ? "Marked bad" : "Cleared verdict";
      return onItem(action.itemId, label, next);
    }

    case "park": {
      const current = reviewOf(state, action.itemId);
      return action.parked
        ? onItem(action.itemId, "Set aside as not sure", {
            ...current,
            parked: true,
            verdict: undefined,
            reviewedAt: undefined,
            tags: [],
          })
        : onItem(action.itemId, "Returned to the queue", { ...current, parked: undefined });
    }

    case "score": {
      const current = reviewOf(state, action.itemId);
      if (action.score !== null && current.score === action.score) return null;
      return action.score === null
        ? onItem(action.itemId, "Cleared score", { ...current, score: undefined, reviewedAt: undefined })
        : onItem(action.itemId, `Scored ${String(action.score)}`, {
            ...current,
            score: action.score,
            reviewedAt: action.at,
          });
    }

    case "toggleTag": {
      const tag = state.tags.find((t) => t.id === action.tagId);
      if (!tag) return null;
      const current = reviewOf(state, action.itemId);
      if (current.tags.includes(tag.id)) {
        return onItem(action.itemId, `Removed tag “${tag.name}”`, {
          ...current,
          tags: current.tags.filter((id) => id !== tag.id),
        });
      }
      return onItem(action.itemId, `Tagged “${tag.name}”`, withTag(current, tag.id, action.at));
    }

    case "createTag": {
      const name = action.name.trim();
      if (name === "") return null;
      const existing = findByName(state.tags, name);
      if (existing) {
        if (action.itemId === undefined) return null;
        const current = reviewOf(state, action.itemId);
        if (current.tags.includes(existing.id)) return null;
        return onItem(action.itemId, `Tagged “${existing.name}”`, withTag(current, existing.id, action.at));
      }
      const created: Change = {
        label: `Created tag “${name}”`,
        tags: [...state.tags, { id: action.tagId, name, createdAt: action.at }],
      };
      if (action.itemId !== undefined) {
        created.itemId = action.itemId;
        created.reviews = {
          [action.itemId]: normalize(withTag(reviewOf(state, action.itemId), action.tagId, action.at)),
        };
      }
      return created;
    }

    case "renameTag": {
      const name = action.name.trim();
      if (name === "") return null;
      const clash = findByName(state.tags, name);
      if (clash && clash.id !== action.tagId) return mergeTag(state, action.tagId, clash);
      return onTag(state, action.tagId, `Renamed tag to “${name}”`, (tag) => ({ ...tag, name }));
    }

    case "setTagFix": {
      const fix = action.fix.trim();
      return onTag(state, action.tagId, (tag) => fixLabel(tag), ({ fix: _old, ...tag }) =>
        fix === "" ? tag : { ...tag, fix },
      );
    }

    case "deleteTag": {
      const tag = state.tags.find((t) => t.id === action.tagId);
      if (!tag) return null;
      const reviews: Record<string, Review | null> = {};
      for (const [itemId, review] of Object.entries(state.reviews)) {
        if (review.tags.includes(tag.id)) {
          reviews[itemId] = normalize({ ...review, tags: review.tags.filter((id) => id !== tag.id) });
        }
      }
      return {
        label: `Deleted tag “${tag.name}”`,
        tags: state.tags.filter((t) => t !== tag),
        reviews,
        ...(state.view.tag === tag.id ? { viewTag: null } : {}),
      };
    }

    case "setNote": {
      const note = action.note.trim() === "" ? undefined : action.note;
      return onItem(action.itemId, NOTE_LABEL, { ...reviewOf(state, action.itemId), note });
    }

    case "addComment": {
      const current = reviewOf(state, action.itemId);
      return onItem(action.itemId, "Added comment", {
        ...current,
        comments: [...current.comments, action.comment],
      });
    }

    case "editComment": {
      const current = reviewOf(state, action.itemId);
      const target = current.comments.find((c) => c.id === action.commentId);
      // A comment says what is wrong; an edit that empties that is refused, as a new one is.
      if (!target || action.changes.body?.trim() === "") return null;
      const edited = editComment(target, action.changes);
      return onItem(action.itemId, "Edited comment", {
        ...current,
        comments: current.comments.map((c) => (c === target ? edited : c)),
      });
    }

    case "deleteComment": {
      const current = reviewOf(state, action.itemId);
      if (!current.comments.some((c) => c.id === action.commentId)) return null;
      return onItem(action.itemId, "Deleted comment", {
        ...current,
        comments: current.comments.filter((c) => c.id !== action.commentId),
      });
    }
  }
}

/**
 * Applies a change and records it. A change that leaves the state as it was returns the
 * same state, so callers can skip saving and the undo stack never holds an empty step.
 */
function commit(state: ReviewState, next: Change | null, action: WorkAction): ReviewState {
  if (!next) return state;

  const before: UndoPatch = {};
  const after: UndoPatch = {};
  if (next.tags && !same(next.tags, state.tags)) {
    before.tags = state.tags;
    after.tags = next.tags;
  }
  // Part of the step, so undo puts the filter back on the tag it restores, and redo moves it again.
  if (next.viewTag !== undefined && next.viewTag !== state.view.tag) {
    before.viewTag = state.view.tag;
    after.viewTag = next.viewTag;
  }
  for (const [itemId, review] of Object.entries(next.reviews ?? {})) {
    const old = state.reviews[itemId] ?? null;
    if (same(old, review)) continue;
    (before.reviews ??= {})[itemId] = old;
    (after.reviews ??= {})[itemId] = review;
  }
  if (!before.tags && !before.reviews) return state;

  const applied = apply(state, after);
  const newest = state.undo[state.undo.length - 1];
  if (newest && continuesTyping(newest, next, action)) {
    // Typing back to the text from before typing began leaves nothing to undo.
    const undo = same(newest.before, after) ? state.undo.slice(0, -1) : [...state.undo.slice(0, -1), { ...newest, after }];
    return { ...applied, undo, redo: [] };
  }

  const entry: UndoEntry = { label: next.label, at: action.at, before, after };
  if (next.itemId !== undefined) entry.itemId = next.itemId;
  return { ...applied, undo: push(state.undo, entry), redo: [] };
}

/**
 * Typing sends one action per keystroke. A note or fix edit that follows an edit of the same
 * note or fix extends that step, so one undo restores the text from before typing began.
 * The newest entry is matched by its label: tag names are unique, so the fix label names
 * one tag.
 */
function continuesTyping(newest: UndoEntry, next: Change, action: WorkAction): boolean {
  if (action.type === "setNote") return newest.label === NOTE_LABEL && newest.itemId === action.itemId;
  if (action.type === "setTagFix") return newest.label === next.label;
  return false;
}

function replay(state: ReviewState, direction: "undo" | "redo"): ReviewState {
  const from = direction === "undo" ? state.undo : state.redo;
  const entry = from[from.length - 1];
  if (!entry) return state;

  const restored = apply(state, direction === "undo" ? entry.before : entry.after);
  const rest = from.slice(0, -1);
  const next: ReviewState =
    direction === "undo"
      ? { ...restored, undo: rest, redo: push(state.redo, entry) }
      : { ...restored, undo: push(state.undo, entry), redo: rest };
  return entry.itemId === undefined ? next : { ...next, cursor: entry.itemId };
}

function apply(state: ReviewState, patch: UndoPatch): ReviewState {
  const next = { ...state };
  if (patch.tags) next.tags = patch.tags;
  if (patch.viewTag !== undefined) next.view = { ...state.view, tag: patch.viewTag };
  if (patch.reviews) {
    const merged = Object.entries({ ...state.reviews, ...patch.reviews });
    next.reviews = Object.fromEntries(merged.filter((entry): entry is [string, Review] => entry[1] !== null));
  }
  return next;
}

function push(stack: UndoEntry[], entry: UndoEntry): UndoEntry[] {
  const next = [...stack, entry];
  return next.length > UNDO_LIMIT ? next.slice(next.length - UNDO_LIMIT) : next;
}

function onItem(itemId: string, label: string, review: Draft): Change {
  return { label, itemId, reviews: { [itemId]: normalize(review) } };
}

function onTag(
  state: ReviewState,
  tagId: string,
  label: string | ((tag: TagDef) => string),
  update: (tag: TagDef) => TagDef,
): Change | null {
  const tag = state.tags.find((t) => t.id === tagId);
  if (!tag) return null;
  return {
    label: typeof label === "string" ? label : label(tag),
    tags: state.tags.map((t) => (t === tag ? update(t) : t)),
  };
}

/**
 * Renaming a tag to another tag's name merges the two: synonyms written on different days
 * would otherwise split one failure pattern into two smaller ones. The other tag keeps its
 * place and its fix, and takes this tag's fix when it has none.
 */
function mergeTag(state: ReviewState, fromId: string, into: TagDef): Change | null {
  const from = state.tags.find((t) => t.id === fromId);
  if (!from) return null;
  const reviews: Record<string, Review | null> = {};
  for (const [itemId, review] of Object.entries(state.reviews)) {
    if (!review.tags.includes(from.id)) continue;
    const tags = review.tags.includes(into.id)
      ? review.tags.filter((id) => id !== from.id)
      : review.tags.map((id) => (id === from.id ? into.id : id));
    reviews[itemId] = normalize({ ...review, tags });
  }
  const merged: TagDef = into.fix === undefined && from.fix !== undefined ? { ...into, fix: from.fix } : into;
  return {
    label: `Merged “${from.name}” into “${into.name}”`,
    tags: state.tags.filter((t) => t !== from).map((t) => (t === into ? merged : t)),
    reviews,
    // A queue filtered by this tag follows its items to the other one.
    ...(state.view.tag === from.id ? { viewTag: into.id } : {}),
  };
}

function fixLabel(tag: TagDef): string {
  return `Edited the fix for “${tag.name}”`;
}

function findByName(tags: TagDef[], name: string): TagDef | undefined {
  const wanted = name.toLowerCase();
  return tags.find((t) => t.name.toLowerCase() === wanted);
}

/** Not the selector: EMPTY_REVIEW's arrays would end up shared by every review built from it. */
function reviewOf(state: ReviewState, itemId: string): Review {
  return state.reviews[itemId] ?? { tags: [], comments: [] };
}

/** Adding a tag makes the item bad; an item that is already bad keeps its verdict time. */
function withTag(review: Review, tagId: string, at: string): Draft {
  return {
    ...review,
    tags: [...review.tags, tagId],
    verdict: "bad",
    reviewedAt: review.verdict === "bad" ? review.reviewedAt : at,
    parked: undefined,
  };
}

function editComment(comment: Comment, changes: Partial<Pick<Comment, "body" | "suggestion" | "forbid">>): Comment {
  const { suggestion: _suggestion, forbid: _forbid, ...rest } = comment;
  const edited: Comment = { ...rest, body: changes.body ?? comment.body };
  const suggestion = changes.suggestion === undefined ? comment.suggestion : changes.suggestion.trim();
  if (suggestion) edited.suggestion = suggestion;
  if ((changes.forbid ?? comment.forbid) === true) edited.forbid = true;
  return edited;
}

/** A review being built: an optional field set to undefined is removed. */
type Draft = { [K in keyof Review]: Review[K] | undefined } & Pick<Review, "tags" | "comments">;

/** Drops cleared fields, and returns null for a review with nothing left in it. */
function normalize(draft: Draft): Review | null {
  const review: Review = { tags: draft.tags, comments: draft.comments };
  if (draft.verdict) review.verdict = draft.verdict;
  if (draft.reviewedAt !== undefined) review.reviewedAt = draft.reviewedAt;
  if (draft.parked) review.parked = true;
  if (draft.score !== undefined) review.score = draft.score;
  if (draft.note !== undefined) review.note = draft.note;
  const empty =
    !review.verdict &&
    !review.parked &&
    review.score === undefined &&
    review.tags.length === 0 && review.note === undefined && review.comments.length === 0;
  return empty ? null : review;
}

/** Structural equality for JSON-shaped values; a key holding undefined counts as absent. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const entriesOf = (value: object) => Object.entries(value).filter(([, v]) => v !== undefined);
  const left = entriesOf(a);
  const right = new Map(entriesOf(b));
  return left.length === right.size && left.every(([key, value]) => right.has(key) && same(value, right.get(key)));
}
