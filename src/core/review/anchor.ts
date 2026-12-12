// Comments on a selected passage of a prompt or response, as in a document editor: making
// one from a selection, finding it again in the text, and splitting the text for rendering.
// Offsets are UTF-16 code units, the same units as String.prototype.slice and DOM ranges.

import type { Comment } from "../../contracts/review";

export interface Segment {
  start: number;
  end: number;
  text: string;
  commentIds: string[];
}

const WHITESPACE = /\s/;

export function makeComment(input: {
  id: string;
  field: "prompt" | "response";
  text: string;
  start: number;
  end: number;
  body: string;
  suggestion?: string;
  forbid?: boolean;
  now: string;
}): Comment | null {
  const { text } = input;
  let start = clamp(Math.min(input.start, input.end), 0, text.length);
  let end = clamp(Math.max(input.start, input.end), 0, text.length);
  while (start < end && WHITESPACE.test(text.charAt(start))) start++;
  while (end > start && WHITESPACE.test(text.charAt(end - 1))) end--;

  const body = input.body.trim();
  if (start === end || body === "") return null;

  const comment: Comment = {
    id: input.id,
    field: input.field,
    start,
    end,
    quote: text.slice(start, end),
    body,
    createdAt: input.now,
  };
  const suggestion = input.suggestion?.trim();
  if (suggestion) comment.suggestion = suggestion;
  if (input.forbid === true) comment.forbid = true;
  return comment;
}

export function anchorComment(
  comment: Comment,
  text: string,
): { comment: Comment; status: "live" | "moved" | "orphaned" } {
  if (comment.quote === "") return { comment, status: "orphaned" };
  if (isLiveIn(comment, text)) return { comment, status: "live" };

  const at = text.indexOf(comment.quote);
  // A second match starting inside the first still makes the passage ambiguous ("haha" in "hahaha").
  if (at === -1 || text.indexOf(comment.quote, at + 1) !== -1) return { comment, status: "orphaned" };
  return { comment: { ...comment, start: at, end: at + comment.quote.length }, status: "moved" };
}

export function anchorComments(
  comments: Comment[],
  text: string,
): { live: Comment[]; orphaned: Comment[] } {
  const live: Comment[] = [];
  const orphaned: Comment[] = [];
  for (const original of comments) {
    const { comment, status } = anchorComment(original, text);
    (status === "orphaned" ? orphaned : live).push(comment);
  }
  live.sort((a, b) => a.start - b.start || a.end - b.end);
  return { live, orphaned };
}

/**
 * Splits `text` at the edges of every comment that is live in it. Pass comments already
 * re-anchored by anchorComments: one whose quote is not at its offsets is ignored here.
 */
export function segmentText(text: string, comments: Comment[]): Segment[] {
  if (text === "") return [];
  const live = comments.filter((c) => c.quote !== "" && isLiveIn(c, text));

  const edges = new Set([0, text.length]);
  for (const c of live) {
    edges.add(c.start);
    edges.add(c.end);
  }
  const sorted = [...edges].sort((a, b) => a - b);

  const segments: Segment[] = [];
  for (let i = 1; i < sorted.length; i++) {
    const start = sorted[i - 1] ?? 0;
    const end = sorted[i] ?? text.length;
    segments.push({
      start,
      end,
      text: text.slice(start, end),
      commentIds: live.filter((c) => c.start <= start && c.end >= end).map((c) => c.id),
    });
  }
  return segments;
}

/** slice() reads negative offsets from the end, so the bounds are checked before the quote. */
function isLiveIn(comment: Comment, text: string): boolean {
  return (
    comment.start >= 0 &&
    comment.end <= text.length &&
    comment.start <= comment.end &&
    text.slice(comment.start, comment.end) === comment.quote
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
