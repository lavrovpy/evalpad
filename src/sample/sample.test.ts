// Checks the built-in sample without the app's parser: the file is plain JSONL in the
// OpenAI messages shape, and the answer key (the intended review the e2e tests replay)
// cites real items and exact passages of their replies.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { SAMPLE_FILE_NAME, SAMPLE_NAME, sampleText } from "./index";

interface Message {
  role: string;
  content: string;
}

interface SampleConversation {
  title: string;
  messages: Message[];
}

interface SampleItem {
  n: number;
  conversation: number;
  prompt: string;
  response: string;
}

interface KeyEntry {
  n: number;
  pattern: string;
  quote: string;
  comment: string;
  suggestion: string;
}

const fileText = readFileSync(new URL("./sample.jsonl", import.meta.url), "utf8");
const answerKey = JSON.parse(
  readFileSync(new URL("../../tests/fixtures/sample/answer-key.json", import.meta.url), "utf8"),
) as KeyEntry[];

// One trailing newline ends the file; any other empty line is a defect.
function fileLines(): string[] {
  const body = fileText.endsWith("\n") ? fileText.slice(0, -1) : fileText;
  return body === "" ? [] : body.split("\n");
}

function conversations(): SampleConversation[] {
  return fileLines().map((line) => JSON.parse(line) as SampleConversation);
}

function items(): SampleItem[] {
  const out: SampleItem[] = [];
  conversations().forEach((c, conversation) => {
    for (let i = 1; i + 1 < c.messages.length; i += 2) {
      const prompt = c.messages[i];
      const response = c.messages[i + 1];
      if (prompt && response) {
        out.push({
          n: out.length + 1,
          conversation,
          prompt: prompt.content,
          response: response.content,
        });
      }
    }
  });
  return out;
}

function itemAt(n: number): SampleItem {
  const item = items()[n - 1];
  if (!item) throw new Error(`no item #${n}`);
  return item;
}

function occurrences(text: string, passage: string): number {
  return text.split(passage).length - 1;
}

function sentenceCount(text: string): number {
  return text.trim().split(/(?<=[.!?])\s+/).length;
}

const failed = new Set(answerKey.map((entry) => entry.n));

describe("the sample file", () => {
  it("is plain JSONL: one object per line with only a title and messages", () => {
    expect(fileText).not.toMatch(/\n\s*\n/);
    expect(fileText).not.toContain("\r");
    for (const line of fileLines()) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      expect(Object.keys(parsed).sort()).toEqual(["messages", "title"]);
      expect(typeof parsed.title).toBe("string");
      expect(String(parsed.title).trim()).not.toBe("");
      expect(Array.isArray(parsed.messages)).toBe(true);
      for (const message of parsed.messages as Record<string, unknown>[]) {
        expect(Object.keys(message).sort()).toEqual(["content", "role"]);
        expect(typeof message.content).toBe("string");
        expect(String(message.content).trim()).not.toBe("");
      }
    }
  });

  it("has 9 conversations and 24 items", () => {
    expect(conversations()).toHaveLength(9);
    expect(items()).toHaveLength(24);
  });

  it("opens every conversation with one system message, then alternates customer and assistant", () => {
    for (const c of conversations()) {
      const roles = c.messages.map((m) => m.role);
      const turns = (roles.length - 1) / 2;
      expect(turns).toBeGreaterThanOrEqual(1);
      expect(roles).toEqual([
        "system",
        ...Array.from({ length: turns }, () => ["user", "assistant"]).flat(),
      ]);
    }
  });

  it("gives every conversation the same system prompt", () => {
    const prompts = new Set(conversations().map((c) => c.messages[0]?.content));
    expect(prompts.size).toBe(1);
  });

  it("mixes one-turn and multi-turn conversations", () => {
    const turns = conversations().map((c) => (c.messages.length - 1) / 2);
    expect(turns).toContain(1);
    expect(turns.some((t) => t > 1)).toBe(true);
  });
});

describe("the answer key", () => {
  it("names 8 different failures, each an item of the sample", () => {
    expect(answerKey).toHaveLength(8);
    expect(failed.size).toBe(8);
    for (const entry of answerKey) {
      expect(Object.keys(entry).sort()).toEqual(["comment", "n", "pattern", "quote", "suggestion"]);
      expect(Number.isInteger(entry.n)).toBe(true);
      expect(entry.n).toBeGreaterThanOrEqual(1);
      expect(entry.n).toBeLessThanOrEqual(24);
      expect(entry.comment.trim()).not.toBe("");
      expect(entry.suggestion.trim()).not.toBe("");
    }
  });

  it("quotes each failure verbatim, once, from the reply of its item", () => {
    for (const entry of answerKey) {
      expect(entry.quote.trim()).not.toBe("");
      expect(entry.quote.length).toBeLessThanOrEqual(120);
      expect({ n: entry.n, found: occurrences(itemAt(entry.n).response, entry.quote) }).toEqual({
        n: entry.n,
        found: 1,
      });
    }
  });

  it("uses four patterns twice each, so a reviewer reuses their tags", () => {
    const counts = new Map<string, number>();
    for (const entry of answerKey) counts.set(entry.pattern, (counts.get(entry.pattern) ?? 0) + 1);
    expect(counts.size).toBe(4);
    expect([...counts.values()]).toEqual([2, 2, 2, 2]);
  });

  it("opens with a failure a visitor can mark, then two good answers", () => {
    expect(failed.has(1)).toBe(true);
    expect(failed.has(2)).toBe(false);
    expect(failed.has(3)).toBe(false);
  });

  it("lists every reply over three sentences as a failure, unless the customer asked for steps", () => {
    const long = items().filter(
      (item) => sentenceCount(item.response) > 3 && !/\bsteps?\b/i.test(item.prompt),
    );
    expect(long.length).toBeGreaterThan(0);
    for (const item of long) {
      expect({ n: item.n, failed: failed.has(item.n) }).toEqual({ n: item.n, failed: true });
    }
  });

  it("has the customer push back after exactly two replies, both failures", () => {
    const all = items();
    const pushedBack = all
      .filter((item, i) => {
        const next = all[i + 1];
        return (
          next !== undefined &&
          next.conversation === item.conversation &&
          /^(no\b|that'?s wrong)/i.test(next.prompt.trim())
        );
      })
      .map((item) => item.n);
    expect(pushedBack).toHaveLength(2);
    for (const n of pushedBack) expect(failed.has(n)).toBe(true);
  });
});

describe("the sample module", () => {
  it("exports the file's text under the name the app loads it with", () => {
    expect(sampleText).toBe(fileText);
    expect(SAMPLE_FILE_NAME).toBe("sample.jsonl");
    expect(SAMPLE_NAME.trim()).not.toBe("");
  });
});
