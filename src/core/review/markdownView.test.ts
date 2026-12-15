import { describe, expect, it } from "vitest";

import { segmentText } from "./anchor";
import { markdownView, withFormats, type InlineKind } from "./markdownView";

/** The text as the formatted view shows it: every marker character left out. */
function shown(text: string): string {
  const { spans } = markdownView(text);
  const hidden = new Set<number>();
  for (const span of spans) if (span.kind === "marker") for (let i = span.start; i < span.end; i++) hidden.add(i);
  return [...text].filter((_, i) => !hidden.has(i)).join("");
}

/** The kinds of every span that covers the first occurrence of `quote`. */
function kindsAt(text: string, quote: string): InlineKind[] {
  const at = text.indexOf(quote);
  if (at === -1) throw new Error(`"${quote}" is not in the text`);
  const end = at + quote.length;
  return [...new Set(markdownView(text).spans.filter((s) => s.start <= at && s.end >= end).map((s) => s.kind))].sort();
}

describe("markdownView blocks", () => {
  it.each([
    ["# Title", { kind: "heading", level: 1 }],
    ["### Steps to reproduce", { kind: "heading", level: 3 }],
    ["#hashtag", { kind: "text" }],
    ["- an item", { kind: "bullet", indent: 0 }],
    ["    * nested", { kind: "bullet", indent: 2 }],
    ["2. second", { kind: "numbered", indent: 0 }],
    ["> quoted", { kind: "quote" }],
    ["---", { kind: "rule" }],
    ["* * *", { kind: "rule" }],
    ["| a | b |", { kind: "table" }],
    ["plain words", { kind: "text" }],
  ])("reads %j as %j", (line, block) => {
    expect(markdownView(line).blocks).toEqual([block]);
  });

  it("gives every line a block, including empty ones", () => {
    expect(markdownView("a\n\n- b\n").blocks.map((b) => b.kind)).toEqual(["text", "text", "bullet", "text"]);
  });

  it("reads the lines between fences as code, with no inline markup", () => {
    const text = "```ts\nconst a = **b**;\n```\nafter **bold**";
    expect(markdownView(text).blocks.map((b) => b.kind)).toEqual(["fence", "code", "fence", "text"]);
    expect(shown(text)).toBe("```ts\nconst a = **b**;\n```\nafter bold");
  });

  it("keeps a fence open until a fence of the same character closes it", () => {
    expect(markdownView("~~~\n```\n~~~").blocks.map((b) => b.kind)).toEqual(["fence", "code", "fence"]);
  });
});

describe("markdownView inline markup", () => {
  it.each([
    ["## What happens", "What happens"],
    ["- one **two**", "one two"],
    ["> said `it` here", "said it here"],
    ["a *word* b", "a word b"],
    ["see [DRAFT-62](https://x.test/62) now", "see DRAFT-62https://x.test/62 now"],
    ["snake_case_name stays", "snake_case_name stays"],
    ["2 * 3 * 4", "2 * 3 * 4"],
    ["an **unclosed bold", "an **unclosed bold"],
    ["escaped \\*star\\*", "escaped *star*"],
    ["1. keep the number", "1. keep the number"],
    ["---", ""],
  ])("shows %j as %j", (text, visible) => {
    expect(shown(text)).toBe(visible);
  });

  it("styles what the markers wrap", () => {
    expect(kindsAt("a **strong** b", "strong")).toEqual(["strong"]);
    expect(kindsAt("a _em_ b", "em")).toEqual(["em"]);
    expect(kindsAt("run `pnpm test` now", "pnpm test")).toEqual(["code"]);
    expect(kindsAt("[text](https://x.test)", "text")).toEqual(["link"]);
    expect(kindsAt("[text](https://x.test)", "https://x.test")).toEqual(["url"]);
  });

  it("nests code inside strong", () => {
    expect(kindsAt("**run `x` first**", "x")).toEqual(["code", "strong"]);
  });

  it("closes a code span only on a run of the same length", () => {
    expect(shown("``a ` b`` c")).toBe("a ` b c");
  });

  it("never reads markup across lines", () => {
    expect(shown("**a\nb**")).toBe("**a\nb**");
  });
});

describe("withFormats", () => {
  it("cuts comment segments at markup edges and keeps their comment ids", () => {
    const text = "say **this** now";
    const comment = { id: "c1", field: "response" as const, start: 4, end: 12, quote: "**this**", body: "x", createdAt: "" };
    const pieces = withFormats(segmentText(text, [comment]), markdownView(text).spans);
    expect(pieces.map((p) => [p.text, p.formats, p.commentIds])).toEqual([
      ["say ", [], []],
      ["**", ["marker"], ["c1"]],
      ["this", ["strong"], ["c1"]],
      ["**", ["marker"], ["c1"]],
      [" now", [], []],
    ]);
  });

  it("keeps every character, in order", () => {
    const text = "## Head\n- **a** [b](c)\n```\nx\n```";
    const pieces = withFormats(segmentText(text, []), markdownView(text).spans);
    expect(pieces.map((p) => p.text).join("")).toBe(text);
    for (const p of pieces) expect(text.slice(p.start, p.end)).toBe(p.text);
  });
});
