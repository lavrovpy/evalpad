import { describe, expect, it } from "vitest";

import type { MarkedItem, MarkRefusal, ResolvedItem, SpanMark } from "../../contracts/llm";
import { type ResolveOptions, resolveMarks } from "./resolveMarks";

// Every case goes through here, so the evidence invariant is checked on every result:
// what the app shows is exactly the input at the offsets it reports.
function resolve(input: string, marks: MarkedItem[], options?: ResolveOptions) {
  const out = resolveMarks(input, marks, options);
  for (const item of out.items) {
    expect(item.prompt).toBe(input.slice(item.promptSpan.start, item.promptSpan.end));
    expect(item.response).toBe(input.slice(item.responseSpan.start, item.responseSpan.end));
    expect(item.prompt).toBe(item.prompt.trim());
    expect(item.response).toBe(item.response.trim());
    expect(item.prompt).not.toBe("");
    expect(item.response).not.toBe("");
  }
  return out;
}

const texts = (items: ResolvedItem[]) => items.map((i) => [i.prompt, i.response]);
const why = (refusals: MarkRefusal[]) => refusals.map((r) => [r.index, r.field, r.reason]);

const lines = (startLine: number, endLine: number, anchors: Partial<SpanMark> = {}): SpanMark => ({
  startLine,
  endLine,
  ...anchors,
});

const LABELLED = [
  "User: How do I pin a dependancy in pnpm?",
  "Assistant: Use an exact version in package.json,",
  'for example "zod": "3.23.8" instead of "^3.23.8".',
  "User: And for a transitive one?",
  "Assistant: Add it under pnpm.overrides.",
].join("\n");

const FIRST: MarkedItem = {
  prompt: lines(1, 1, { startsWith: "How do I pin" }),
  response: lines(2, 3, { startsWith: "Use an exact" }),
};
const SECOND: MarkedItem = {
  prompt: lines(4, 4, { startsWith: "And for a" }),
  response: lines(5, 5, { startsWith: "Add it under" }),
};
const LABELLED_MARKS = [FIRST, SECOND];

/** LABELLED_MARKS with one field of one item changed. */
function changed(index: number, field: "prompt" | "response", change: Partial<SpanMark>): MarkedItem[] {
  return LABELLED_MARKS.map((m, i) => (i === index ? { ...m, [field]: { ...m[field], ...change } } : m));
}

describe("resolveMarks", () => {
  it("slices each prompt and response out of the input, skipping speaker labels with startsWith", () => {
    const { items, refusals } = resolve(LABELLED, LABELLED_MARKS);

    expect(refusals).toEqual([]);
    expect(texts(items)).toEqual([
      [
        "How do I pin a dependancy in pnpm?",
        'Use an exact version in package.json,\nfor example "zod": "3.23.8" instead of "^3.23.8".',
      ],
      ["And for a transitive one?", "Add it under pnpm.overrides."],
    ]);
    expect(items[0]?.promptSpan).toEqual({ start: 6, end: 40 });
  });

  it("covers whole lines when a mark has no anchors, and an empty anchor counts as none", () => {
    const input = "what is a monad?\nA monoid in the category of endofunctors.\n";
    const { items } = resolve(input, [
      { prompt: lines(1, 1), response: lines(2, 2, { startsWith: "", endsWith: "" }) },
    ]);

    expect(texts(items)).toEqual([["what is a monad?", "A monoid in the category of endofunctors."]]);
  });

  it("refuses a startsWith that fixes a typo the input has, and still resolves the other items", () => {
    const marks = changed(0, "prompt", { startsWith: "How do I pin a dependency" });

    const { items, refusals } = resolve(LABELLED, marks);

    expect(why(refusals)).toEqual([[0, "prompt", "anchor-not-found"]]);
    expect(texts(items)).toEqual([["And for a transitive one?", "Add it under pnpm.overrides."]]);
  });

  it("refuses an anchor that paraphrases the opening words", () => {
    const marks = changed(1, "response", { startsWith: "You can add it under" });

    const { items, refusals } = resolve(LABELLED, marks);

    expect(why(refusals)).toEqual([[1, "response", "anchor-not-found"]]);
    expect(items).toHaveLength(1);
  });

  it("refuses an anchor that is in the input but on another line than the one named", () => {
    const marks = changed(0, "response", { startsWith: "Add it under" });

    expect(why(resolve(LABELLED, marks).refusals)).toEqual([[0, "response", "anchor-not-found"]]);
  });

  it("refuses an endsWith that is not on the end line", () => {
    const marks = changed(0, "response", { endsWith: "package.json," });

    expect(why(resolve(LABELLED, marks).refusals)).toEqual([[0, "response", "anchor-not-found"]]);
  });

  it.each([
    ["case folding", "how do I pin"],
    ["quote straightening", "it's pinned"],
    ["whitespace normalisation", "pin  a"],
    ["Unicode normalisation", "caf\u00e9"],
  ])("compares anchors exactly, with no %s", (_case, anchor) => {
    const input = "User: How do I pin a cafe\u0301 dependency? it\u2019s pinned\nAssistant: Like this.";
    const marks: MarkedItem[] = [{ prompt: lines(1, 1, { startsWith: anchor }), response: lines(2, 2) }];

    expect(why(resolve(input, marks).refusals)).toEqual([[0, "prompt", "anchor-not-found"]]);
  });

  it("matches anchors literally, so regex metacharacters are plain text", () => {
    const input = "Q: does (a+b)* match an empty string? [y/n]\nA: Yes. The star allows zero repeats.";
    const literal = resolve(input, [
      {
        prompt: lines(1, 1, { startsWith: "does (a+b)*", endsWith: "string? [y/n]" }),
        response: lines(2, 2, { startsWith: "Yes.", endsWith: "repeats." }),
      },
    ]);
    const asRegex = resolve(input, [
      { prompt: lines(1, 1, { startsWith: "does (a.b)" }), response: lines(2, 2) },
    ]);

    expect(texts(literal.items)).toEqual([
      ["does (a+b)* match an empty string? [y/n]", "Yes. The star allows zero repeats."],
    ]);
    expect(why(asRegex.refusals)).toEqual([[0, "prompt", "anchor-not-found"]]);
  });

  it("ends the span where endsWith ends, dropping trailing chrome", () => {
    const input = [
      "You: Should I say done or finished?",
      "Bot: Either works. Use done in a checklist, finished in prose. Copy code Regenerate",
    ].join("\n");
    const { items } = resolve(input, [
      {
        prompt: lines(1, 1, { startsWith: "Should" }),
        response: lines(2, 2, { startsWith: "Either", endsWith: "prose." }),
      },
    ]);

    expect(items[0]?.response).toBe("Either works. Use done in a checklist, finished in prose.");

  });

  it("starts a chat at the next accepted item when the item that opened it was refused", () => {
    const input = "q1\na1\nq2 x x\na2\nq3\na3";
    const { items } = resolve(input, [
      { prompt: lines(1, 1), response: lines(2, 2), newChat: true },
      { prompt: lines(3, 3, { startsWith: "x" }), response: lines(4, 4), newChat: true },
      { prompt: lines(5, 5), response: lines(6, 6), newChat: false },
    ]);
    expect(items.map((i) => [i.prompt, i.newChat])).toEqual([
      ["q1", true],
      ["q3", true],
    ]);

    // A refused exchange that continued a chat does not split it.
    const continuing = resolve(input, [
      { prompt: lines(1, 1), response: lines(2, 2), newChat: true },
      { prompt: lines(3, 3, { startsWith: "x" }), response: lines(4, 4) },
      { prompt: lines(5, 5), response: lines(6, 6) },
    ]);
    expect(continuing.items.map((i) => i.newChat)).toEqual([true, false]);
  });

  it("refuses an anchor that occurs twice on its line instead of guessing which one is meant", () => {
    const twice = resolve("ask: a or b\nans: a then b, a or b. Like", [
      { prompt: lines(1, 1, { startsWith: "a or" }), response: lines(2, 2, { startsWith: "a then", endsWith: "b" }) },
    ]);
    expect(why(twice.refusals)).toEqual([[0, "response", "anchor-ambiguous"]]);

    // One line with both turns: "hi" would otherwise end the prompt at the assistant's "hi".
    const oneLine = resolve("User: hi Assistant: hi\nUser: next", [
      { prompt: lines(1, 1, { startsWith: "hi", endsWith: "hi" }), response: lines(1, 1, { startsWith: "Assistant" }) },
    ]);
    expect(why(oneLine.refusals)).toEqual([[0, "prompt", "anchor-ambiguous"]]);
  });

  it("refuses an opening anchor that occurs twice, overlapping matches included", () => {
    const { refusals } = resolve("me: well, well, well\nai: indeed", [
      { prompt: lines(1, 1, { startsWith: "well" }), response: lines(2, 2, { startsWith: "indeed" }) },
    ]);
    expect(why(refusals)).toEqual([[0, "prompt", "anchor-ambiguous"]]);

    const overlapping = resolve("me: hahaha\nai: ok", [
      { prompt: lines(1, 1, { startsWith: "haha" }), response: lines(2, 2) },
    ]);
    expect(why(overlapping.refusals)).toEqual([[0, "prompt", "anchor-ambiguous"]]);
  });

  it("reads CRLF input: no line ends in a carriage return, and inner ones are kept", () => {
    const input = "User: Hi there\r\nAssistant: Hello!\r\nHow can I help?\r\n";
    const { items, refusals } = resolve(input, [
      {
        prompt: lines(1, 1, { startsWith: "Hi", endsWith: "there" }),
        response: lines(2, 3, { startsWith: "Hello", endsWith: "help?" }),
      },
    ]);

    expect(refusals).toEqual([]);
    expect(texts(items)).toEqual([["Hi there", "Hello!\r\nHow can I help?"]]);
    expect(items[0]?.responseSpan).toEqual({ start: 27, end: 50 });
  });

  it("does not let an anchor match the carriage return at the end of a CRLF line", () => {
    const input = "User: Hi\r\nAssistant: Hello\r\n";
    const { refusals } = resolve(input, [
      { prompt: lines(1, 1, { endsWith: "Hi\r" }), response: lines(2, 2) },
    ]);

    expect(why(refusals)).toEqual([[0, "prompt", "anchor-not-found"]]);
  });

  it("counts offsets in UTF-16 code units, so emoji before a span do not shift it", () => {
    const input = "🎉🎉 User: say hi 👋\nBot: 😀 hi there\n";
    const { items } = resolve(input, [
      { prompt: lines(1, 1, { startsWith: "say hi" }), response: lines(2, 2, { startsWith: "😀" }) },
    ]);

    expect(texts(items)).toEqual([["say hi 👋", "😀 hi there"]]);
    expect(items[0]?.promptSpan).toEqual({ start: 11, end: 20 });
    expect(items[0]?.responseSpan).toEqual({ start: 26, end: 37 });
  });

  it("trims whitespace from both ends of a span and moves its offsets inward", () => {
    const input = "   \n  where is the config?  \n\n\tIn ~/.config/app.\t\n  \n";
    const { items } = resolve(input, [{ prompt: lines(1, 2), response: lines(3, 5) }]);

    expect(texts(items)).toEqual([["where is the config?", "In ~/.config/app."]]);
    expect(items[0]?.promptSpan).toEqual({ start: 6, end: 26 });
  });

  it("refuses a span that is only whitespace as empty", () => {
    const input = "a question\n   \t \n\nan answer";
    const { items, refusals } = resolve(input, [
      { prompt: lines(1, 1), response: lines(2, 3) },
      { prompt: lines(1, 1), response: lines(4, 4) },
    ]);

    expect(why(refusals)).toEqual([[0, "response", "empty"]]);
    expect(texts(items)).toEqual([["a question", "an answer"]]);
  });

  it.each([
    ["past the end of the text", 6, 9],
    ["ending past the end", 5, 6],
    ["below 1", 0, 1],
    ["not whole numbers", 1.5, 2],
    ["not numbers at all", Number.NaN, 2],
    ["an end before the start", 3, 2],
  ])("refuses line numbers %s as bad-lines", (_case, startLine, endLine) => {
    const { items, refusals } = resolve(LABELLED, [
      { prompt: lines(1, 1), response: lines(startLine, endLine) },
      SECOND,
    ]);

    expect(why(refusals)).toEqual([[0, "response", "bad-lines"]]);
    expect(items).toHaveLength(1);
  });

  it("refuses a start anchor that lands after the end anchor as bad-lines", () => {
    const input = "q: alpha beta gamma\na: delta";
    const { refusals } = resolve(input, [
      { prompt: lines(1, 1, { startsWith: "gamma", endsWith: "alpha" }), response: lines(2, 2) },
    ]);

    expect(why(refusals)).toEqual([[0, "prompt", "bad-lines"]]);
  });

  it("refuses a response marked before its prompt as out-of-order", () => {
    const { items, refusals } = resolve(LABELLED, [
      { prompt: lines(4, 4), response: lines(2, 3) },
      SECOND,
    ]);

    expect(why(refusals)).toEqual([[0, "response", "out-of-order"]]);
    expect(texts(items)).toEqual([["And for a transitive one?", "Add it under pnpm.overrides."]]);
  });

  it("refuses a response that starts inside its own prompt", () => {
    const { refusals } = resolve("one line holds both question and answer", [
      { prompt: lines(1, 1), response: lines(1, 1, { startsWith: "answer" }) },
    ]);

    expect(why(refusals)).toEqual([[0, "response", "out-of-order"]]);
  });

  it("refuses an item whose prompt starts before the previous accepted response ends", () => {
    const { items, refusals } = resolve(LABELLED, [
      { prompt: lines(1, 1), response: lines(2, 4) },
      { prompt: lines(4, 4), response: lines(5, 5) },
    ]);

    expect(why(refusals)).toEqual([[1, "prompt", "out-of-order"]]);
    expect(items).toHaveLength(1);
  });

  it("measures order against accepted items only, so a refused item does not block the next", () => {
    const { items, refusals } = resolve(LABELLED, [
      { prompt: lines(1, 1), response: lines(2, 5, { startsWith: "nope" }) },
      SECOND,
    ]);

    expect(why(refusals)).toEqual([[0, "response", "anchor-not-found"]]);
    expect(items).toHaveLength(1);
  });

  it("allows the next prompt to start on the line where the previous response ended", () => {
    const input = "A: what is 2+2? B: 4. A: and 3+3? B: 6.";
    const { items, refusals } = resolve(input, [
      { prompt: lines(1, 1, { startsWith: "what", endsWith: "2+2?" }), response: lines(1, 1, { startsWith: "4", endsWith: "4." }) },
      { prompt: lines(1, 1, { startsWith: "and", endsWith: "3+3?" }), response: lines(1, 1, { startsWith: "6." }) },
    ]);

    expect(refusals).toEqual([]);
    expect(texts(items)).toEqual([
      ["what is 2+2?", "4."],
      ["and 3+3?", "6."],
    ]);
  });

  it("explains a refusal in one sentence that names the item, the field and the line", () => {
    const input = Array.from({ length: 16 }, (_, i) => `line ${i + 1}`).join("\n");
    const marks: MarkedItem[] = [
      { prompt: lines(1, 2), response: lines(3, 4) },
      { prompt: lines(5, 6), response: lines(7, 12) },
      { prompt: lines(13, 13), response: lines(14, 15, { startsWith: "Line 14" }) },
    ];

    const { refusals } = resolve(input, marks);

    expect(refusals).toEqual([
      {
        index: 2,
        field: "response",
        reason: "anchor-not-found",
        message:
          "Item 3: the model's opening words for the response are not in line 14 of your text, so the item was left out.",
      },
    ]);
  });

  it("gives every kind of refusal a readable sentence that starts with the item number", () => {
    const input = "q1\na1\nq2\n  \nq3 x y\na3";
    const { refusals } = resolve(input, [
      { prompt: lines(1, 1), response: lines(2, 9) },
      { prompt: lines(3, 3), response: lines(4, 4) },
      { prompt: lines(5, 5, { endsWith: "z" }), response: lines(6, 6) },
      { prompt: lines(5, 5, { startsWith: "y", endsWith: "x" }), response: lines(6, 6) },
      { prompt: lines(6, 6), response: lines(5, 5) },
    ]);

    expect(refusals.map((r) => r.reason)).toEqual([
      "bad-lines",
      "empty",
      "anchor-not-found",
      "bad-lines",
      "out-of-order",
    ]);
    refusals.forEach((r, i) => {
      expect(r.message).toMatch(new RegExp(`^Item ${i + 1}: the model.*, so the item was left out\\.$`));
      expect(r.message.split(". ")).toHaveLength(1);
    });
  });

  describe("options for a reply about one part of the input", () => {
    const input = Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? `ask ${i / 2 + 1}` : `answer ${(i + 1) / 2}`)).join("\n");

    it("refuses lines outside the part the model was shown", () => {
      const { items, refusals } = resolve(
        input,
        [
          { prompt: lines(3, 3), response: lines(4, 4) },
          { prompt: lines(5, 5), response: lines(6, 7) },
        ],
        { lines: { first: 3, last: 6 } },
      );

      expect(why(refusals)).toEqual([[1, "response", "bad-lines"]]);
      expect(refusals[0]?.message).toContain("only lines 3 to 6");
      expect(texts(items)).toEqual([["ask 2", "answer 2"]]);
    });

    it("refuses an item that starts before the end of an item accepted earlier", () => {
      const after = input.indexOf("answer 2") + "answer 2".length;
      const { items, refusals } = resolve(
        input,
        [
          { prompt: lines(4, 4), response: lines(5, 5) },
          { prompt: lines(5, 5), response: lines(6, 6) },
        ],
        { after },
      );

      expect(why(refusals)).toEqual([[0, "prompt", "out-of-order"]]);
      expect(texts(items)).toEqual([["ask 3", "answer 3"]]);
    });

    it("numbers refusals from firstIndex, in the index and in the message", () => {
      const { refusals } = resolve(input, [{ prompt: lines(1, 1, { startsWith: "Ask" }), response: lines(2, 2) }], {
        firstIndex: 7,
      });

      expect(refusals[0]?.index).toBe(7);
      expect(refusals[0]?.message).toMatch(/^Item 8: /);
    });
  });
});
