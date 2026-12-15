// How a response reads as Markdown, without changing a character of it. Each line gets a block
// kind and the inline markup gets spans of offsets into the text; the review screen hides the
// markers and styles the rest. Every character stays in the page, in order, so a selection still
// maps back to the verbatim offsets a comment stores (app/review/selection.ts).
//
// It covers what chat models write: headings, lists, quotes, rules, fenced code, tables as
// aligned source, and inline code, strong, emphasis and links. Anything else stays as written.

import type { Segment } from "./anchor";

export type BlockKind = "text" | "heading" | "bullet" | "numbered" | "quote" | "rule" | "fence" | "code" | "table";

export interface BlockFormat {
  kind: BlockKind;
  /** A heading's level, 1 to 6. */
  level?: number;
  /** A list item's nesting: its leading whitespace in steps of two columns. */
  indent?: number;
}

/** `marker` is hidden in the formatted view; `url` is a link's target, shown beside its text. */
export type InlineKind = "marker" | "strong" | "em" | "code" | "link" | "url";

export interface InlineSpan {
  start: number;
  end: number;
  kind: InlineKind;
}

export interface MarkdownView {
  /** One per line, as the text splits at "\n". */
  blocks: BlockFormat[];
  /** Offsets into the whole text. Spans nest: a strong passage can hold a code span. */
  spans: InlineSpan[];
}

export interface FormattedSegment extends Segment {
  formats: InlineKind[];
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*\r?$/;
const QUOTE = /^ {0,3}>[ \t]?/;
const BULLET = /^([ \t]*)[-*+][ \t]+/;
const NUMBERED = /^([ \t]*)\d{1,9}[.)][ \t]+/;
const TABLE = /^ {0,3}\|.*\|[ \t]*\r?$/;
const LINK = /^\[([^\]\n]+)\]\(([^()\s]+)(?:[ \t]+"[^"\n]*")?\)/;
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|>~]/;

export function markdownView(text: string): MarkdownView {
  const blocks: BlockFormat[] = [];
  const spans: InlineSpan[] = [];
  let fence: string | null = null;
  let start = 0;
  for (;;) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    const line = text.slice(start, end);

    if (fence !== null) {
      const closing = FENCE.exec(line);
      if (closing?.[1]?.startsWith(fence) && line.trim() === closing[1]) {
        fence = null;
        blocks.push({ kind: "fence" });
      } else {
        blocks.push({ kind: "code" });
      }
    } else {
      blocks.push(readBlock(line, start, end, spans, (opened) => (fence = opened)));
    }

    if (newline === -1) break;
    start = newline + 1;
  }
  return { blocks, spans };
}

function readBlock(
  line: string,
  start: number,
  end: number,
  spans: InlineSpan[],
  openFence: (marker: string) => void,
): BlockFormat {
  const fence = FENCE.exec(line);
  if (fence?.[1]) {
    openFence(fence[1]);
    return { kind: "fence" };
  }
  const heading = HEADING.exec(line);
  if (heading?.[1]) {
    spans.push({ start, end: start + heading[0].length, kind: "marker" });
    readInline(line, start, start + heading[0].length, end, spans);
    return { kind: "heading", level: heading[1].length };
  }
  if (RULE.test(line)) {
    spans.push({ start, end, kind: "marker" });
    return { kind: "rule" };
  }
  const quote = QUOTE.exec(line);
  if (quote) {
    spans.push({ start, end: start + quote[0].length, kind: "marker" });
    readInline(line, start, start + quote[0].length, end, spans);
    return { kind: "quote" };
  }
  const bullet = BULLET.exec(line);
  if (bullet) {
    spans.push({ start, end: start + bullet[0].length, kind: "marker" });
    readInline(line, start, start + bullet[0].length, end, spans);
    return { kind: "bullet", indent: indentOf(bullet[1] ?? "") };
  }
  const numbered = NUMBERED.exec(line);
  if (numbered) {
    // The number stays: "step 3" is part of what the answer says.
    const leading = numbered[1] ?? "";
    if (leading !== "") spans.push({ start, end: start + leading.length, kind: "marker" });
    readInline(line, start, start + numbered[0].length, end, spans);
    return { kind: "numbered", indent: indentOf(leading) };
  }
  readInline(line, start, start, end, spans);
  return { kind: TABLE.test(line) ? "table" : "text" };
}

function indentOf(leading: string): number {
  let columns = 0;
  for (const char of leading) columns += char === "\t" ? 4 : 1;
  return Math.floor(columns / 2);
}

/**
 * Inline markup of `line` (which starts at `lineStart` in the whole text) between `from` and
 * `to`. An opener with no closer on the same line is text.
 */
function readInline(line: string, lineStart: number, from: number, to: number, spans: InlineSpan[]): void {
  const at = (offset: number) => line.charAt(offset - lineStart);
  let i = from;
  while (i < to) {
    const char = at(i);

    if (char === "\\" && i + 1 < to && ESCAPABLE.test(at(i + 1))) {
      spans.push({ start: i, end: i + 1, kind: "marker" });
      i += 2;
      continue;
    }

    if (char === "`") {
      let ticks = 1;
      while (at(i + ticks) === "`") ticks++;
      const close = closingTicks(line, lineStart, i + ticks, to, ticks);
      if (close !== -1 && close > i + ticks) {
        spans.push({ start: i, end: i + ticks, kind: "marker" });
        spans.push({ start: i + ticks, end: close, kind: "code" });
        spans.push({ start: close, end: close + ticks, kind: "marker" });
        i = close + ticks;
        continue;
      }
      i += ticks;
      continue;
    }

    if (char === "[") {
      const link = LINK.exec(line.slice(i - lineStart, to - lineStart));
      if (link?.[1] && link[2]) {
        const textEnd = i + 1 + link[1].length;
        const urlStart = textEnd + 2;
        const linkEnd = i + link[0].length;
        spans.push({ start: i, end: i + 1, kind: "marker" });
        spans.push({ start: i + 1, end: textEnd, kind: "link" });
        readInline(line, lineStart, i + 1, textEnd, spans);
        // "](" and ")" hide; the target stays, because an invented link is a failure to see.
        spans.push({ start: textEnd, end: urlStart, kind: "marker" });
        spans.push({ start: urlStart, end: linkEnd - 1, kind: "url" });
        spans.push({ start: linkEnd - 1, end: linkEnd, kind: "marker" });
        i = linkEnd;
        continue;
      }
    }

    if (char === "*" || char === "_") {
      const double = at(i + 1) === char;
      const width = double ? 2 : 1;
      const close = closingDelimiter(line, lineStart, i, to, char, width);
      if (close !== -1) {
        spans.push({ start: i, end: i + width, kind: "marker" });
        spans.push({ start: i + width, end: close, kind: double ? "strong" : "em" });
        readInline(line, lineStart, i + width, close, spans);
        spans.push({ start: close, end: close + width, kind: "marker" });
        i = close + width;
        continue;
      }
      i += width;
      continue;
    }

    i++;
  }
}

function closingTicks(line: string, lineStart: number, from: number, to: number, ticks: number): number {
  const run = "`".repeat(ticks);
  for (let j = line.indexOf(run, from - lineStart); j !== -1 && j + lineStart + ticks <= to; j = line.indexOf(run, j + 1)) {
    const before = line.charAt(j - 1);
    const after = line.charAt(j + ticks);
    if (before !== "`" && after !== "`") return j + lineStart;
  }
  return -1;
}

/**
 * Where the delimiter opened at `open` closes, or -1. The opener must be followed by a
 * non-space and the closer preceded by one; `_` also needs a non-word character outside each
 * end, so snake_case stays text.
 */
function closingDelimiter(line: string, lineStart: number, open: number, to: number, char: string, width: number): number {
  const at = (offset: number) => line.charAt(offset - lineStart);
  const first = open + width;
  if (first >= to || SPACE.test(at(first)) || at(first) === char) return -1;
  if (char === "_" && WORD.test(at(open - 1))) return -1;
  const run = char.repeat(width);
  for (let j = first + 1; j + width <= to; j++) {
    if (line.slice(j - lineStart, j - lineStart + width) !== run) continue;
    // Part of a longer run: "**" inside "***" is not this closer.
    if (at(j + width) === char || (width === 1 && at(j - 1) === char)) continue;
    if (SPACE.test(at(j - 1))) continue;
    if (char === "_" && WORD.test(at(j + width))) continue;
    return j;
  }
  return -1;
}

/** Cuts `segments` at the edges of `spans` and gives each piece the kinds that cover it. */
export function withFormats(segments: Segment[], spans: InlineSpan[]): FormattedSegment[] {
  if (spans.length === 0) return segments.map((segment) => ({ ...segment, formats: [] }));
  const edges = [...new Set(spans.flatMap((span) => [span.start, span.end]))].sort((a, b) => a - b);
  const pieces: FormattedSegment[] = [];
  for (const segment of segments) {
    let start = segment.start;
    for (const edge of edges) {
      if (edge <= start) continue;
      if (edge >= segment.end) break;
      pieces.push(piece(segment, start, edge, spans));
      start = edge;
    }
    pieces.push(piece(segment, start, segment.end, spans));
  }
  return pieces;
}

function piece(segment: Segment, start: number, end: number, spans: InlineSpan[]): FormattedSegment {
  const formats = [...new Set(spans.filter((s) => s.start <= start && s.end >= end).map((s) => s.kind))];
  return {
    start,
    end,
    text: segment.text.slice(start - segment.start, end - segment.start),
    commentIds: segment.commentIds,
    formats,
  };
}
