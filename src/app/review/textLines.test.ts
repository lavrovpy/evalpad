import { describe, expect, it } from "vitest";

import type { Comment } from "../../contracts/review";
import { segmentText } from "../../core/review/anchor";
import { lineIndexAt, linePieces, rangeFromBoundaries, splitLines } from "./textLines";

const comment = (id: string, text: string, start: number, end: number): Comment => ({
  id,
  field: "response",
  start,
  end,
  quote: text.slice(start, end),
  body: "wrong",
  createdAt: "2026-12-12T10:00:00.000Z",
});

describe("splitLines", () => {
  it("gives each line its offsets in the whole text, leaving the newline out", () => {
    expect(splitLines("ab\n\ncd")).toEqual([
      { start: 0, end: 2 },
      { start: 3, end: 3 },
      { start: 4, end: 6 },
    ]);
  });

  it("gives an empty text one empty line", () => {
    expect(splitLines("")).toEqual([{ start: 0, end: 0 }]);
  });

  it("ends with an empty line when the text ends with a newline", () => {
    expect(splitLines("a\n")).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 2 },
    ]);
  });
});

describe("linePieces", () => {
  it("gives a text with no comments one plain piece per non-empty line", () => {
    const text = "first line\n\nthird";
    const pieces = linePieces(splitLines(text), segmentText(text, []));
    expect(pieces).toEqual([
      [{ start: 0, end: 10, text: "first line", commentIds: [] }],
      [],
      [{ start: 12, end: 17, text: "third", commentIds: [] }],
    ]);
  });

  it("cuts a comment that spans a line break into one piece per line", () => {
    const text = "one two\nthree four";
    const c = comment("c1", text, 4, 13);
    const pieces = linePieces(splitLines(text), segmentText(text, [c]));
    expect(pieces).toEqual([
      [
        { start: 0, end: 4, text: "one ", commentIds: [] },
        { start: 4, end: 7, text: "two", commentIds: ["c1"] },
      ],
      [
        { start: 8, end: 13, text: "three", commentIds: ["c1"] },
        { start: 13, end: 18, text: " four", commentIds: [] },
      ],
    ]);
  });
});

describe("lineIndexAt", () => {
  const lines = splitLines("ab\n\ncd");

  it("finds the line an offset falls on, counting the newline with the line it ends", () => {
    expect([0, 1, 2, 3, 4, 5].map((offset) => lineIndexAt(lines, offset))).toEqual([0, 0, 0, 1, 2, 2]);
  });

  it("puts the end of the text on the last line", () => {
    expect(lineIndexAt(lines, 6)).toBe(2);
    expect(lineIndexAt(lines, 99)).toBe(2);
  });
});

describe("rangeFromBoundaries", () => {
  const text = "alpha beta\n\ngamma delta\nlast";
  const lines = splitLines(text);
  const at = (offset: number) => ({ kind: "text", offset }) as const;
  const gap = (before: number) => ({ kind: "gap", before }) as const;

  it("takes a selection inside one piece as it is", () => {
    expect(rangeFromBoundaries(text, lines, at(6), at(10))).toEqual({ start: 6, end: 10 });
  });

  it("keeps a selection that spans three lines, the empty one included", () => {
    const range = rangeFromBoundaries(text, lines, at(6), at(17));
    expect(range).toEqual({ start: 6, end: 17 });
    expect(text.slice(6, 17)).toBe("beta\n\ngamma");
  });

  it("ends a selection that stops before the next line at the end of the line it covers", () => {
    // A triple click, as browsers report it: from the start of "gamma delta", or from the gap
    // before it, to the gap before "last".
    expect(rangeFromBoundaries(text, lines, at(12), gap(3))).toEqual({ start: 12, end: 23 });
    expect(rangeFromBoundaries(text, lines, gap(2), gap(3))).toEqual({ start: 12, end: 23 });
  });

  it("starts a selection that begins between lines at the start of the next line", () => {
    expect(rangeFromBoundaries(text, lines, gap(2), at(17))).toEqual({ start: 12, end: 17 });
  });

  it("reads a gap after the last line as the end of the text", () => {
    expect(rangeFromBoundaries(text, lines, at(24), gap(4))).toEqual({ start: 24, end: 28 });
  });

  it("trims whitespace at both ends, the way a saved comment does", () => {
    expect(rangeFromBoundaries(text, lines, at(5), at(12))).toEqual({ start: 6, end: 10 });
  });

  it("refuses a selection of nothing but whitespace", () => {
    expect(rangeFromBoundaries(text, lines, at(10), at(12))).toBeNull();
    expect(rangeFromBoundaries(text, lines, at(3), at(3))).toBeNull();
  });

  it("refuses a selection that lies wholly between lines, such as one inside a comment card", () => {
    expect(rangeFromBoundaries(text, lines, gap(1), gap(1))).toBeNull();
  });
});
