import { describe, expect, it } from "vitest";
import { LlmError } from "../../contracts/llm";
import { extractJson } from "./extractJson";

describe("extractJson", () => {
  it("parses a reply that is plain JSON", () => {
    expect(extractJson('{"items": [1, 2]}')).toEqual({ items: [1, 2] });
  });

  it("parses JSON surrounded by whitespace", () => {
    expect(extractJson('\n  {"ok": true}\n')).toEqual({ ok: true });
  });

  it("reads the first Markdown code fence, with or without a language tag", () => {
    expect(extractJson('Here you go:\n```json\n{"a": 1}\n```\nDone.')).toEqual({ a: 1 });
    expect(extractJson('```\n[1, 2, 3]\n```')).toEqual([1, 2, 3]);
  });

  it("falls through a fence that holds no JSON to the balanced scan", () => {
    const text = 'Run ```npm test``` first. The answer is {"a": 2}.';
    expect(extractJson(text)).toEqual({ a: 2 });
  });

  it("takes an object over a bracketed list that comes before it in the prose", () => {
    expect(extractJson('Items [1, 2]: {"items": [{"n": 1}]}')).toEqual({ items: [{ n: 1 }] });
  });

  it("takes an object in the prose over a list in a code fence before it", () => {
    expect(extractJson('```json\n[1, 2]\n```\nThe reply: {"items": []}')).toEqual({ items: [] });
  });

  it("does not take braces inside a list's string, or an object inside a list, as the reply", () => {
    expect(extractJson('["literal {}"] The reply: {"items": []}')).toEqual({ items: [] });
    expect(extractJson('[{"a": 1}]')).toEqual([{ a: 1 }]);
  });

  it("finds the first balanced object in prose", () => {
    expect(extractJson('Sure! {"verdict": "bad", "n": 3} Hope that helps.')).toEqual({
      verdict: "bad",
      n: 3,
    });
  });

  it("finds a balanced array in prose", () => {
    expect(extractJson("The ids are [4, 5, 6], as asked.")).toEqual([4, 5, 6]);
  });

  it("does not count braces inside strings or escaped quotes", () => {
    const text = 'Result: {"quote": "she said \\"}\\" and left", "open": "{"} trailing';
    expect(extractJson(text)).toEqual({ quote: 'she said "}" and left', open: "{" });
  });

  it("skips a balanced span that is not JSON and takes the next one", () => {
    expect(extractJson('Use {curly} braces, then {"a": 1}.')).toEqual({ a: 1 });
  });

  it("throws bad-output when nothing parses", () => {
    expect(() => extractJson("I cannot do that.")).toThrow(LlmError);
    try {
      extractJson('{"a": 1');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(LlmError);
      expect((error as LlmError).kind).toBe("bad-output");
    }
  });
});
