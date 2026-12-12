import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { csvParser, parseCsvRows } from "./csv";

function fixture(name: string): string {
  return readFileSync(new URL(`../../../tests/fixtures/parse/csv/${name}`, import.meta.url), "utf8");
}

describe("parseCsvRows", () => {
  it("reads quoted fields, doubled quotes and line breaks inside quotes", () => {
    const rows = parseCsvRows('a,b\n"x, y","say ""hi"""\n"line1\nline2",z\n');
    expect(rows).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
      ["line1\nline2", "z"],
    ]);
  });

  it("accepts CRLF and LF, keeps CRLF inside quotes, and skips empty lines", () => {
    expect(parseCsvRows("a,b\r\n1,2\r\n\r\n3,4")).toEqual([
      ["a", "b"],
      ["1", "2"],
      ["3", "4"],
    ]);
    expect(parseCsvRows('a\n"x\r\ny"\n')).toEqual([["a"], ["x\r\ny"]]);
  });

  it("drops a leading byte-order mark", () => {
    expect(parseCsvRows("﻿prompt,response\nq,a")).toEqual([
      ["prompt", "response"],
      ["q", "a"],
    ]);
  });

  it("keeps empty cells and a quoted empty cell", () => {
    expect(parseCsvRows('a,b,c\n1,,""\n')).toEqual([
      ["a", "b", "c"],
      ["1", "", ""],
    ]);
  });

  it("takes the delimiter that splits the header into the most cells", () => {
    expect(parseCsvRows("a;b;c\n1;2;3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
    expect(parseCsvRows("a\tb\n1\t2")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
    // Commas inside a quoted header cell do not count as delimiters.
    expect(parseCsvRows('"a,b,c";d\n1;2')).toEqual([
      ["a,b,c", "d"],
      ["1", "2"],
    ]);
  });

  it("keeps an unterminated quote's text instead of throwing", () => {
    expect(parseCsvRows('a,b\n1,"never closed\nstill text')).toEqual([
      ["a", "b"],
      ["1", "never closed\nstill text"],
    ]);
  });

  it("returns no rows for empty input", () => {
    expect(parseCsvRows("")).toEqual([]);
    expect(parseCsvRows("\n\n")).toEqual([]);
  });
});

describe("csvParser.parse", () => {
  it("reads a comma file with quoted multi-line cells and doubled quotes", () => {
    const result = csvParser.parse(fixture("comma-quoted.csv"), "chats.csv");
    expect(result.format).toBe("csv");
    expect(result.items).toHaveLength(3);
    expect(result.items[0]).toEqual({
      prompt: "How do I list files in a folder, sorted by size?",
      response: "Use `ls -lS`.\nThe biggest file comes first.",
      model: "toy-model-1",
    });
    expect(result.items[1]?.prompt).toBe('What does "idempotent" mean?');
    expect(result.items[1]?.response).toBe(
      "An operation is idempotent when running it twice\nhas the same effect as running it once.",
    );
    expect(result.items[2]).toMatchObject({ prompt: "Name a color", response: "Teal", model: "toy-model-2" });
    expect(result.items.every((item) => item.conversationId === undefined)).toBe(true);
    expect(result.conversations).toEqual([]);
  });

  it("counts a row without a response and a row without a prompt in separate warnings", () => {
    const result = csvParser.parse(fixture("comma-quoted.csv"));
    expect(result.warnings.map((w) => [w.code, w.count])).toEqual([
      ["bad-record", 1],
      ["prompt-without-response", 1],
    ]);
    for (const warning of result.warnings) {
      expect(warning.message).toMatch(/^\S[^\n]*\.$/);
    }
  });

  it("reads a semicolon file and gives each distinct system text its own conversation", () => {
    const result = csvParser.parse(fixture("semicolon.csv"), "x.csv");
    expect(result.items.map((i) => [i.prompt, i.response, i.conversationId])).toEqual([
      ["What is 2+2?", "4", "system-1"],
      ["What is 3+3?", "6", "system-1"],
      ["Name a fruit", "Mango", "system-2"],
      ["Name a tool", "Hammer", undefined],
    ]);
    expect(result.conversations).toEqual([
      { id: "system-1", system: "You are a calculator." },
      { id: "system-2", system: "You are a greeter." },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("groups rows by the conversation column in row order and numbers turns from 0", () => {
    const result = csvParser.parse(fixture("tab-conversations.tsv"), "x.tsv");
    expect(result.items.map((i) => [i.conversationId, i.turn, i.prompt])).toEqual([
      ["sess-a", 0, "Hello there"],
      ["sess-a", 1, "What is a mutex?"],
      ["sess-b", 0, "Pick a number"],
      ["sess-a", 2, "Thanks"],
    ]);
    expect(result.conversations.map((c) => c.id)).toEqual(["sess-a", "sess-b"]);
    expect(result.warnings).toEqual([]);
  });

  it("stores a time cell as an ISO string only when it is a valid date", () => {
    const result = csvParser.parse(fixture("tab-conversations.tsv"));
    expect(result.items[0]?.timestamp).toBe("2026-03-01T10:00:00.000Z");
    expect(result.items[1]?.timestamp).toBeUndefined();
    expect(result.items[3]?.timestamp).toBeUndefined();
  });

  it("takes Conversation.system from the first row of the conversation that has one", () => {
    const text = "conversation_id,prompt,response,system\nc1,one,1,\nc1,two,2,Be brief.\nc1,three,3,Be long.\n";
    const result = csvParser.parse(text);
    expect(result.conversations).toEqual([{ id: "c1", system: "Be brief." }]);
  });

  it("matches header names ignoring case, spaces, hyphens and underscores, and prefers earlier names", () => {
    const text = "Message,USER-INPUT,Model Output,Prompt\nignored,use this,reply,real prompt\n";
    const result = csvParser.parse(text);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ prompt: "real prompt", response: "reply" });
  });

  it("takes the instruction as the prompt in an instruction/input/output file, followed by a non-empty input", () => {
    const text = [
      "instruction,input,output",
      'Summarize the text,"The cat sat on the mat. It was warm.",A cat rested on a warm mat.',
      'Name three colors,,"Red, green, blue."',
    ].join("\n");
    const result = csvParser.parse(text);
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
      ["Summarize the text\n\nThe cat sat on the mat. It was warm.", "A cat rested on a warm mat."],
      ["Name three colors", "Red, green, blue."],
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("reads a message column as the prompt when a user column names the speaker", () => {
    const text = "timestamp,user,message,response\n2026-11-02,alice,How do I reset my password?,Open Settings and choose Reset.\n";
    expect(csvParser.parse(text).items.map((i) => [i.prompt, i.response])).toEqual([
      ["How do I reset my password?", "Open Settings and choose Reset."],
    ]);
  });

  it("trims a whole prompt and response but nothing inside them", () => {
    const result = csvParser.parse('prompt,response\n"  a  b \n","\n c\n\n d  "\n');
    expect(result.items[0]).toMatchObject({ prompt: "a  b", response: "c\n\n d" });
  });

  it("explains which columns it found when no prompt and response columns match", () => {
    const result = csvParser.parse(fixture("no-matching-columns.csv"), "labels.csv");
    expect(result.items).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.code).toBe("bad-record");
    expect(result.warnings[0]?.message).toBe("No prompt and response columns found. This file has: id, text, label.");
  });

  it("names only the missing column when the other one exists", () => {
    const result = csvParser.parse("prompt,notes\nhello,x\n");
    expect(result.items).toEqual([]);
    expect(result.warnings[0]?.message).toBe("No response column found. This file has: prompt, notes.");
  });

  it("returns no items and a warning for empty input without throwing", () => {
    const result = csvParser.parse("");
    expect(result.items).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.code).toBe("bad-record");
  });
});

describe("csvParser.detect", () => {
  it("is sure about a header holding a prompt name and a response name", () => {
    expect(csvParser.detect(fixture("comma-quoted.csv"))).toBe(0.8);
    expect(csvParser.detect(fixture("semicolon.csv"))).toBe(0.8);
    expect(csvParser.detect(fixture("tab-conversations.tsv"))).toBe(0.8);
    expect(csvParser.detect("﻿prompt,response\n")).toBe(0.8);
  });

  it("gives a CSV file with unknown columns a low score so parse can explain", () => {
    expect(csvParser.detect(fixture("no-matching-columns.csv"), "data.csv")).toBe(0.3);
    expect(csvParser.detect(fixture("no-matching-columns.csv"), "DATA.TSV")).toBe(0.3);
    expect(csvParser.detect(fixture("no-matching-columns.csv"))).toBe(0);
    expect(csvParser.detect(fixture("no-matching-columns.csv"), "data.txt")).toBe(0);
  });

  it("scores 0 for foreign formats", () => {
    expect(csvParser.detect('{"messages":[{"role":"user","content":"hi"}]}')).toBe(0);
    expect(csvParser.detect('{"prompt":"a","response":"b"}\n{"prompt":"c","response":"d"}')).toBe(0);
    expect(csvParser.detect("User: hello\nAssistant: hi")).toBe(0);
    expect(csvParser.detect("prompt\nonly one column")).toBe(0);
  });

  it("looks only at the head of a large input", () => {
    const big = "prompt,response\n" + "a,b\n".repeat(2_000_000);
    const started = performance.now();
    expect(csvParser.detect(big)).toBe(0.8);
    expect(performance.now() - started).toBeLessThan(200);
  });
});
