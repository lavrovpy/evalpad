// The DOM-free half of commenting on selected text. A field's text is rendered one block per
// line, so a comment card can sit directly under the line where its passage ends; these
// helpers split the text into lines and turn the two ends of a DOM selection back into
// offsets of the whole text.

import type { Segment } from "../../core/review/anchor";

/** A line of the text, without its newline: `text.slice(start, end)`. */
export interface LineSpan {
  start: number;
  end: number;
}

/**
 * One end of a selection. `text`: an offset into the whole text. `gap`: a point between the
 * text of line `before - 1` and line `before`, such as a comment card under a line, or the
 * line element itself when a triple click ends a selection there.
 */
export type Boundary = { kind: "text"; offset: number } | { kind: "gap"; before: number };

const WHITESPACE = /\s/;

export function splitLines(text: string): LineSpan[] {
  const lines: LineSpan[] = [];
  let start = 0;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", start)) {
    lines.push({ start, end: at });
    start = at + 1;
  }
  lines.push({ start, end: text.length });
  return lines;
}

/** The segments of the whole text cut at line breaks, one list per line. An empty line gets none. */
export function linePieces(lines: LineSpan[], segments: Segment[]): Segment[][] {
  return lines.map((line) => {
    const pieces: Segment[] = [];
    for (const segment of segments) {
      if (segment.end <= line.start) continue;
      if (segment.start >= line.end) break;
      const start = Math.max(segment.start, line.start);
      const end = Math.min(segment.end, line.end);
      if (start === end) continue;
      pieces.push({
        start,
        end,
        text: segment.text.slice(start - segment.start, end - segment.start),
        commentIds: segment.commentIds,
      });
    }
    return pieces;
  });
}

/** The line an offset falls on. The newline at the end of a line belongs to that line. */
export function lineIndexAt(lines: LineSpan[], offset: number): number {
  let low = 0;
  let high = lines.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((lines[mid]?.start ?? 0) <= offset) low = mid;
    else high = mid - 1;
  }
  return low;
}

/**
 * The passage between two ends of a selection, with whitespace trimmed from both ends as
 * makeComment trims it. Null when nothing but whitespace is selected.
 */
export function rangeFromBoundaries(
  text: string,
  lines: LineSpan[],
  startAt: Boundary,
  endAt: Boundary,
): { start: number; end: number } | null {
  let start = resolve(text, lines, startAt, "start");
  let end = resolve(text, lines, endAt, "end");
  while (start < end && WHITESPACE.test(text.charAt(start))) start++;
  while (end > start && WHITESPACE.test(text.charAt(end - 1))) end--;
  return start < end ? { start, end } : null;
}

/** A gap opens onto the next line's text when it starts a selection, and closes the previous line's when it ends one. */
function resolve(text: string, lines: LineSpan[], boundary: Boundary, side: "start" | "end"): number {
  if (boundary.kind === "text") return Math.min(Math.max(boundary.offset, 0), text.length);
  if (side === "start") return lines[boundary.before]?.start ?? text.length;
  return lines[boundary.before - 1]?.end ?? 0;
}
