import { describe, expect, it } from "vitest";

import type { Comment } from "../../contracts/review";
import { anchorComment, anchorComments, makeComment, segmentText } from "./anchor";

const NOW = "2026-11-02T09:30:00.000Z";

const RESPONSE =
  "Sure. Run `pnpm add zod`, then restart the dev server.\nThe schema lives in src/forms/signup.ts.";

/** A comment that is live in `text`: its quote is the text at its offsets. */
function liveComment(id: string, text: string, start: number, end: number): Comment {
  return {
    id,
    field: "response",
    start,
    end,
    quote: text.slice(start, end),
    body: "Check this",
    createdAt: NOW,
  };
}

describe("makeComment", () => {
  it("stores the selected passage as the quote, with its offsets", () => {
    const start = RESPONSE.indexOf("restart");
    const end = start + "restart the dev server".length;
    const comment = makeComment({
      id: "c1",
      field: "response",
      text: RESPONSE,
      start,
      end,
      body: "Restarting is not needed with HMR.",
      now: NOW,
    });

    expect(comment).toEqual({
      id: "c1",
      field: "response",
      start,
      end,
      quote: "restart the dev server",
      body: "Restarting is not needed with HMR.",
      createdAt: NOW,
    });
  });

  it("orders a backwards selection and moves both ends inward past whitespace", () => {
    const text = "Refunds take  five business days \n to arrive.";
    const from = text.indexOf("  five");
    const to = text.indexOf("\n") + 2;
    const comment = makeComment({
      id: "c1",
      field: "response",
      text,
      start: to,
      end: from,
      body: "It is three days.",
      now: NOW,
    });

    expect(comment?.quote).toBe("five business days");
    expect(comment?.start).toBe(text.indexOf("five"));
    expect(comment?.end).toBe(text.indexOf("five") + "five business days".length);
  });

  it("clamps offsets that fall outside the text", () => {
    const text = "  Use the v2 endpoint.  ";
    const comment = makeComment({
      id: "c1",
      field: "prompt",
      text,
      start: -10,
      end: 500,
      body: "Ambiguous prompt",
      now: NOW,
    });

    expect(comment?.quote).toBe("Use the v2 endpoint.");
    expect(comment?.start).toBe(2);
    expect(comment?.end).toBe(text.length - 2);
  });

  it("refuses an empty or whitespace-only range and an empty body", () => {
    const base = { id: "c1", field: "response" as const, text: RESPONSE, now: NOW };
    expect(makeComment({ ...base, start: 4, end: 4, body: "Wrong" })).toBeNull();
    const gap = RESPONSE.indexOf(" Run");
    expect(makeComment({ ...base, start: gap, end: gap + 1, body: "Wrong" })).toBeNull();
    expect(makeComment({ ...base, start: 0, end: 5, body: "   \n " })).toBeNull();
  });

  it("trims the body and suggestion, drops an empty suggestion, and keeps forbid only when true", () => {
    const base = { id: "c1", field: "response" as const, text: RESPONSE, start: 0, end: 5, now: NOW };

    const full = makeComment({
      ...base,
      body: "  Too chatty. ",
      suggestion: "  Start with the command. ",
      forbid: true,
    });
    expect(full).toMatchObject({ body: "Too chatty.", suggestion: "Start with the command.", forbid: true });

    const bare = makeComment({ ...base, body: "Too chatty.", suggestion: "   ", forbid: false });
    expect(bare).not.toBeNull();
    expect(bare && "suggestion" in bare).toBe(false);
    expect(bare && "forbid" in bare).toBe(false);
  });
});

describe("anchorComment", () => {
  const start = RESPONSE.indexOf("pnpm add zod");
  const comment = liveComment("c1", RESPONSE, start, start + "pnpm add zod".length);

  it("is live when the quote is still at its offsets", () => {
    const result = anchorComment(comment, RESPONSE);
    expect(result.status).toBe("live");
    expect(result.comment).toEqual(comment);
  });

  it("moves to the new offsets when the text shifted and the quote occurs once", () => {
    const edited = `Short answer: ${RESPONSE}`;
    const result = anchorComment(comment, edited);

    expect(result.status).toBe("moved");
    expect(result.comment.start).toBe(edited.indexOf("pnpm add zod"));
    expect(edited.slice(result.comment.start, result.comment.end)).toBe("pnpm add zod");
    expect(comment.start).toBe(start);
  });

  it("is orphaned, unchanged, when the quote is gone or occurs more than once", () => {
    const gone = anchorComment(comment, "Run `npm i zod` instead.");
    expect(gone).toEqual({ comment, status: "orphaned" });

    const twice = anchorComment(comment, "pnpm add zod, or pnpm add zod@next.");
    expect(twice).toEqual({ comment, status: "orphaned" });
  });

  it("counts overlapping occurrences as more than one", () => {
    const echo: Comment = { ...comment, start: 0, end: 4, quote: "haha" };
    expect(anchorComment(echo, "Well, hahaha.").status).toBe("orphaned");
  });

  it("does not read negative offsets as live", () => {
    const tail: Comment = { ...comment, start: -4, end: RESPONSE.length, quote: RESPONSE.slice(-4) };
    const result = anchorComment(tail, RESPONSE);
    expect(result.status).toBe("moved");
    expect(result.comment.start).toBe(RESPONSE.length - 4);
  });

  it("orphans a comment with an empty quote", () => {
    const empty: Comment = { ...comment, start: 0, end: 0, quote: "" };
    expect(anchorComment(empty, RESPONSE).status).toBe("orphaned");
  });
});

describe("anchorComments", () => {
  it("keeps every comment, sorts the anchored ones by position, and gives moved ones their new offsets", () => {
    const original = "Alpha beta gamma delta. Alpha again.";
    const gamma = liveComment("gamma", original, 11, 16);
    const beta = liveComment("beta", original, 6, 10);
    const alpha = liveComment("alpha", original, 0, 5);
    const lost: Comment = { ...liveComment("lost", original, 17, 22), quote: "epsilon" };

    const edited = `Note: ${original}`;
    const { live, orphaned } = anchorComments([gamma, lost, alpha, beta], edited);

    expect(live.map((c) => c.id)).toEqual(["beta", "gamma"]);
    expect(live[0]?.start).toBe(edited.indexOf("beta"));
    expect(orphaned.map((c) => c.id)).toEqual(["lost", "alpha"]);
  });

  it("orders comments that start together by their end", () => {
    const text = "Use a queue here.";
    const long = liveComment("long", text, 0, 11);
    const short = liveComment("short", text, 0, 5);
    expect(anchorComments([long, short], text).live.map((c) => c.id)).toEqual(["short", "long"]);
  });
});

describe("segmentText", () => {
  const TEXT = "The retry loop never backs off, so the API rate-limits us.";

  function cover(text: string, comments: Comment[]) {
    const segments = segmentText(text, comments);
    expect(segments.map((s) => s.text).join("")).toBe(text);
    segments.forEach((s, i) => {
      expect(s.text).toBe(text.slice(s.start, s.end));
      expect(s.end).toBeGreaterThan(s.start);
      if (i > 0) expect(s.start).toBe(segments[i - 1]?.end);
    });
    return segments.map((s) => [s.text, s.commentIds]);
  }

  it("gives no segments for an empty text and one segment for a text with no comments", () => {
    expect(segmentText("", [])).toEqual([]);
    expect(segmentText(TEXT, [])).toEqual([{ start: 0, end: TEXT.length, text: TEXT, commentIds: [] }]);
  });

  it("splits a nested comment out of the one around it", () => {
    const outer = liveComment("outer", TEXT, 4, 30);
    const inner = liveComment("inner", TEXT, 15, 20);
    expect(cover(TEXT, [outer, inner])).toEqual([
      ["The ", []],
      ["retry loop ", ["outer"]],
      ["never", ["outer", "inner"]],
      [" backs off", ["outer"]],
      [", so the API rate-limits us.", []],
    ]);
  });

  it("gives the shared part of two overlapping comments both ids, in comment order", () => {
    const first = liveComment("first", TEXT, 4, 20);
    const second = liveComment("second", TEXT, 10, 30);
    expect(cover(TEXT, [second, first])).toEqual([
      ["The ", []],
      ["retry ", ["first"]],
      ["loop never", ["second", "first"]],
      [" backs off", ["second"]],
      [", so the API rate-limits us.", []],
    ]);
  });

  it("keeps adjacent comments in separate segments", () => {
    const a = liveComment("a", TEXT, 4, 14);
    const b = liveComment("b", TEXT, 14, 20);
    expect(cover(TEXT, [a, b])).toEqual([
      ["The ", []],
      ["retry loop", ["a"]],
      [" never", ["b"]],
      [" backs off, so the API rate-limits us.", []],
    ]);
  });

  it("ignores a comment whose quote is not at its offsets in this text", () => {
    const stale: Comment = { ...liveComment("stale", TEXT, 4, 14), quote: "retry lööp" };
    // slice(-3) would read "us.", but -3 is not an offset into the text.
    const outside: Comment = { ...liveComment("outside", TEXT, 4, 14), start: -3, end: TEXT.length, quote: "us." };
    expect(cover(TEXT, [stale, outside])).toEqual([[TEXT, []]]);
  });

  it("keeps a surrogate pair inside a quote whole, with UTF-16 offsets", () => {
    const text = "Ship it 🚀 on Friday, not 🎉 Monday.";
    const start = text.indexOf("🚀");
    const rocket = liveComment("rocket", text, start, start + "🚀 on Friday".length);

    const segments = segmentText(text, [rocket]);
    expect(segments.map((s) => s.text)).toEqual(["Ship it ", "🚀 on Friday", ", not 🎉 Monday."]);
    expect(segments[1]).toMatchObject({ start: 8, end: 20, commentIds: ["rocket"] });
  });
});
