// The reviewer's work on a session: verdicts, failure tags, comments, and the state the
// review screen needs to resume after a reload (queue view, cursor, undo history).

import type { ModelInstructions } from "./export";

export type Verdict = "good" | "bad";

/** A failure tag in the reviewer's own words. Keys 1-9 apply the first nine, in this order. */
export interface TagDef {
  id: string;
  name: string;
  /** What should change, in the reviewer's words. Becomes the instruction in the keyless export. */
  fix?: string;
  createdAt: string;
}

/**
 * A comment on a passage of an item's prompt or response.
 *
 * It stores the quote as well as the offsets. A comment whose quote is no longer the text
 * at its offsets is kept as orphaned: never dropped, never attached to another passage.
 */
export interface Comment {
  id: string;
  field: "prompt" | "response";
  /** UTF-16 offsets into the field's text, start inclusive, end exclusive. */
  start: number;
  end: number;
  /** Exactly `text.slice(start, end)` when the comment was made. */
  quote: string;
  /** What is wrong here. */
  body: string;
  /** What it should have said. */
  suggestion?: string;
  /** The quote is an exact string a good answer must never contain. */
  forbid?: boolean;
  createdAt: string;
}

export interface Review {
  /** Absent: not reviewed yet. */
  verdict?: Verdict;
  /** "Not sure": set aside to come back to. It is not a label and never counts as reviewed. */
  parked?: boolean;
  /** In a scoring round, the reviewer's score on the round's scale. Such an item has no verdict. */
  score?: number;
  /** Tag ids. Only a bad item carries tags. */
  tags: string[];
  /** What a good answer would have done, for the whole item. */
  note?: string;
  comments: Comment[];
  /** ISO 8601, of the last verdict or score. */
  reviewedAt?: string;
}

export const EMPTY_REVIEW: Review = { tags: [], comments: [] };

/** Where triage puts an item, and why. The reasons stay hidden until the item has a verdict. */
export interface RankEntry {
  /** 0 to 100: how likely the response is a problem. */
  score: number;
  /** Short plain phrases, most telling first. */
  reasons: string[];
}

export interface Ranking {
  /** `signals`: computed in the browser with no key. `model`: a triage pass with the user's key. */
  source: "signals" | "model";
  model?: string;
  createdAt: string;
  /** By item id. An item with no entry ranks after every scored item. */
  entries: Record<string, RankEntry>;
}

export type StatusFilter = "all" | "unreviewed" | "good" | "bad" | "parked" | "commented";

export interface QueueView {
  order: "imported" | "likely-problems";
  status: StatusFilter;
  /** A tag id, or null for any. */
  tag: string | null;
  /** Case-insensitive substring of the prompt or the response. */
  search: string;
}

export const DEFAULT_VIEW: QueueView = { order: "imported", status: "all", tag: null, search: "" };

/**
 * One undoable step. `before` holds the values to restore: a review by item id (null means
 * the item had none) and, when the step changed the tag list, the whole list.
 */
export interface UndoEntry {
  /** What the step did, as the reducer words it: "Marked bad". The UI adds the item number from `itemId`. */
  label: string;
  at: string;
  before: UndoPatch;
  after: UndoPatch;
  /** The item to show again after undoing. */
  itemId?: string;
}

export interface UndoPatch {
  reviews?: Record<string, Review | null>;
  tags?: TagDef[];
  /** The queue's tag filter, when the step removed the tag it filtered by. */
  viewTag?: string | null;
}

export const UNDO_LIMIT = 200;

/** Everything about a session that changes while reviewing. Saved on every change. */
export interface ReviewState {
  sessionId: string;
  tags: TagDef[];
  /** By item id. An item never touched has no entry. */
  reviews: Record<string, Review>;
  ranking?: Ranking;
  /** Where the prompt or code that produced these answers lives, in the reviewer's words. */
  target?: string;
  view: QueueView;
  /** The id of the item on screen. */
  cursor?: string;
  /** The last instructions a model wrote for this review, kept so a reload does not spend a second call. */
  modelInstructions?: ModelInstructions;
  undo: UndoEntry[];
  redo: UndoEntry[];
}

/**
 * Every change to a ReviewState. The reducer is pure: an action carries its own time and
 * any new id, so the same actions always give the same state.
 */
export type ReviewAction =
  /** `null` clears the verdict. `good` also removes the item's tags. */
  | { type: "verdict"; itemId: string; verdict: Verdict | null; at: string }
  | { type: "park"; itemId: string; parked: boolean; at: string }
  /** A scoring round's score; `null` clears it. */
  | { type: "score"; itemId: string; score: number | null; at: string }
  /** Adding a tag to an item that is not bad marks it bad in the same step. */
  | { type: "toggleTag"; itemId: string; tagId: string; at: string }
  /** Creates the tag and, with `itemId`, applies it. A name that exists (any case) reuses that tag. */
  | { type: "createTag"; tagId: string; name: string; itemId?: string; at: string }
  | { type: "renameTag"; tagId: string; name: string; at: string }
  | { type: "setTagFix"; tagId: string; fix: string; at: string }
  /** Removes the tag from every item too. */
  | { type: "deleteTag"; tagId: string; at: string }
  | { type: "setNote"; itemId: string; note: string; at: string }
  | { type: "addComment"; itemId: string; comment: Comment; at: string }
  | {
      type: "editComment";
      itemId: string;
      commentId: string;
      changes: Partial<Pick<Comment, "body" | "suggestion" | "forbid">>;
      at: string;
    }
  | { type: "deleteComment"; itemId: string; commentId: string; at: string }
  | { type: "undo" }
  | { type: "redo" }
  /** The five below are not undoable: they are not review work. */
  | { type: "setCursor"; itemId: string }
  | { type: "setView"; view: Partial<QueueView> }
  | { type: "setRanking"; ranking: Ranking | undefined }
  | { type: "setTarget"; target: string }
  | { type: "setModelInstructions"; value: ModelInstructions | undefined };

export interface ReviewCounts {
  total: number;
  /** Items with a verdict, or in a scoring round, a score. */
  reviewed: number;
  good: number;
  bad: number;
  parked: number;
  commented: number;
}
