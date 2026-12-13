import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { TOOL_TEXT_MAX } from "../../contracts/items";
import { claudeCodeParser } from "./claudeCode";

const fixture = (path: string) =>
  readFileSync(new URL(`../../../tests/fixtures/parse/${path}`, import.meta.url), "utf8");

const session = fixture("claude-code/session.jsonl");
const SESSION_ID = "5d2c8e1a-7b3f-4c6d-9a0e-1f2b3c4d5e6f";

let seq = 0;
const userLine = (content: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "user",
    sessionId: "s-1",
    uuid: `u-${String(++seq)}`,
    timestamp: "2026-11-05T10:00:00.000Z",
    message: { role: "user", content },
    ...extra,
  });
const assistantLine = (content: unknown, extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    type: "assistant",
    sessionId: "s-1",
    uuid: `a-${String(++seq)}`,
    message: { role: "assistant", model: "claude-haiku-5-5", content },
    ...extra,
  });
const jsonl = (...lines: string[]) => lines.join("\n") + "\n";

describe("claudeCodeParser.parse on a full session", () => {
  const result = claudeCodeParser.parse(session, "session.jsonl");

  it("keeps the user's own prompts, joining one that got no answer to the next", () => {
    expect(result.format).toBe("claude-code-jsonl");
    expect(result.items.map((i) => i.prompt)).toEqual([
      "I keep everything in ~/Downloads and it is a mess. Can you write a small Python script that moves each file into a subfolder named after its extension?",
      'I saved it as tidy.py. It crashes on a file called README that has no extension.\n\nTraceback (most recent call last):\n  File "/home/dev/tidy/tidy.py", line 7, in <module>\n    ext = f.name.split(".")[1]\nIndexError: list index out of range',
      // The --dry-run request was interrupted before any answer; "Skip that" refers to it.
      "Nice. Can you also add a --dry-run flag that only prints what it would move?\n\nSkip that for now. How do I run it on a folder whose name has spaces in it?",
      "Last thing: add a one-line docstring at the top of tidy.py that says what it does.",
    ]);
  });

  it("joins the text of every assistant line up to the next prompt, without thinking or subagent text", () => {
    expect(result.items[1]?.response).toBe(
      "Let me look at the file first.\n\nLine 7 takes the part after the first dot, and `README` has no dot, so the list has one element. I will use `Path.suffix`, which is empty for such files, and put them in a `no-extension` folder.\n\nFixed. Files without an extension now go to `no-extension/`.",
    );
    expect(result.items[2]?.response).toBe(
      'Put the path in quotes so the shell passes it as one argument:\n\n```\npython tidy.py "/home/dev/My Downloads"\n```\n\nA backslash before each space works too: `python tidy.py /home/dev/My\\ Downloads`.',
    );
    for (const item of result.items) {
      expect(item.response).not.toContain("argparse");
      expect(item.response).not.toContain("/home/dev/photos/sort.sh");
    }
  });

  it("leaves out the lines Claude Code wrote itself, marked <synthetic>, such as API errors", () => {
    expect(session).toContain("API Error: 529");
    expect(result.items[3]?.response).toBe(
      "Done. The first line of tidy.py is now a docstring that says it moves each file into a subfolder named after its extension.",
    );
    for (const item of result.items) {
      expect(item.response).not.toContain("API Error");
      expect(item.response).not.toContain("No response requested.");
    }
  });

  it("does not take a synthetic line for the model that answered", () => {
    const only = claudeCodeParser.parse(
      jsonl(
        userLine("Hello?"),
        assistantLine([{ type: "text", text: "Overloaded." }], {
          message: { role: "assistant", model: "<synthetic>", content: [{ type: "text", text: "Overloaded." }] },
        }),
        assistantLine([{ type: "text", text: "Hi." }]),
      ),
    );

    expect(only.items.map((i) => [i.response, i.model])).toEqual([["Hi.", "claude-haiku-5-5"]]);
    expect(only.conversations).toEqual([{ id: "s-1", model: "claude-haiku-5-5" }]);
  });

  it("records tool calls and their results in order, naming each result after its call", () => {
    expect(result.items[0]?.tools ?? []).toEqual([]);
    expect(result.items[1]?.tools).toEqual([
      { kind: "call", name: "Read", text: '{"file_path":"/home/dev/tidy/tidy.py"}' },
      {
        kind: "result",
        name: "Read",
        text: '     1\timport sys\n     2\tfrom pathlib import Path\n     3\t\n     4\troot = Path(sys.argv[1])\n     5\tfor f in root.iterdir():\n     6\t    if f.is_file():\n     7\t        ext = f.name.split(".")[1]\n     8\t        (root / ext).mkdir(exist_ok=True)\n     9\t        f.rename(root / ext / f.name)\n',
      },
      {
        kind: "call",
        name: "Edit",
        text: JSON.stringify({
          file_path: "/home/dev/tidy/tidy.py",
          old_string: '        ext = f.name.split(".")[1]',
          new_string: '        ext = f.suffix.lstrip(".") or "no-extension"',
        }),
      },
      { kind: "result", name: "Edit", text: "The file /home/dev/tidy/tidy.py has been updated." },
    ]);
    // The call for this result sat on the malformed line, so its name is unknown.
    expect(result.items[2]?.tools).toEqual([
      {
        kind: "result",
        name: "",
        text: "ls: cannot access '/home/dev/My Downloads': No such file or directory",
      },
    ]);
    expect(result.items[3]?.tools?.map((t) => [t.kind, t.name])).toEqual([
      ["call", "Edit"],
      ["result", "Edit"],
      ["call", "Edit"],
      ["result", "Edit"],
    ]);
  });

  it("numbers turns within the session and takes time and model from the right lines", () => {
    expect(
      result.items.map(({ conversationId, turn, timestamp, model }) => ({
        conversationId,
        turn,
        timestamp,
        model,
      })),
    ).toEqual([
      {
        conversationId: SESSION_ID,
        turn: 0,
        timestamp: "2026-11-02T09:15:10.000Z",
        model: "claude-sonnet-5-5",
      },
      {
        conversationId: SESSION_ID,
        turn: 1,
        timestamp: "2026-11-02T09:21:30.000Z",
        model: "claude-opus-5-5",
      },
      {
        conversationId: SESSION_ID,
        turn: 2,
        timestamp: "2026-11-02T09:24:40.000Z",
        model: "claude-opus-5-5",
      },
      {
        conversationId: SESSION_ID,
        turn: 3,
        timestamp: "2026-11-02T09:32:05.000Z",
        model: "claude-opus-5-5",
      },
    ]);
    expect(result.conversations).toEqual([{ id: SESSION_ID, model: "claude-sonnet-5-5" }]);
  });

  it("reports the malformed line and the images, each once with a count", () => {
    const byCode = Object.fromEntries(result.warnings.map((w) => [w.code, w.count]));
    expect(byCode).toEqual({
      "bad-record": 1,
      "unsupported-content": 2,
    });
    for (const w of result.warnings) expect(w.message).toMatch(/^[A-Z0-9][^\n]*\.$/);
  });
});

describe("claudeCodeParser.parse on edge cases", () => {
  it("does not treat an interruption marker as a prompt, so later text still answers the prompt before it", () => {
    const result = claudeCodeParser.parse(
      jsonl(
        userLine("Rename the variable x to total."),
        assistantLine([{ type: "text", text: "Renaming it now." }]),
        userLine("[Request interrupted by user for tool use]"),
        assistantLine([{ type: "text", text: "Stopped. Nothing was changed." }]),
      ),
    );
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.response).toBe("Renaming it now.\n\nStopped. Nothing was changed.");
  });

  it("makes a custom slash command its own item, answered by the text after its expansion", () => {
    const result = claudeCodeParser.parse(
      jsonl(
        userLine("Rename the helper to parseRows."),
        assistantLine([{ type: "text", text: "Renamed parseRows in csv.ts." }]),
        userLine(
          "<command-message>review is running…</command-message>\n<command-name>/review</command-name>\n<command-args>src/csv.ts</command-args>",
        ),
        userLine([{ type: "text", text: "Review the changes in src/csv.ts and list the problems." }], {
          isMeta: true,
        }),
        assistantLine([{ type: "text", text: "Review: 1. The delimiter guess ignores quotes." }]),
      ),
    );
    expect(result.items.map((i) => [i.prompt, i.response, i.turn])).toEqual([
      ["Rename the helper to parseRows.", "Renamed parseRows in csv.ts.", 0],
      ["/review src/csv.ts", "Review: 1. The delimiter guess ignores quotes.", 1],
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("keeps the answer when the session opens with a slash command", () => {
    const result = claudeCodeParser.parse(
      jsonl(
        userLine("<command-name>/init</command-name>\n<command-message>init</command-message>\n<command-args></command-args>"),
        userLine("Please analyze this codebase and create a CLAUDE.md file.", { isMeta: true }),
        assistantLine([{ type: "text", text: "I created CLAUDE.md with the build and test commands." }]),
      ),
    );
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
      ["/init", "I created CLAUDE.md with the build and test commands."],
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("counts assistant text that has no prompt before it, once per answer", () => {
    const result = claudeCodeParser.parse(
      jsonl(
        assistantLine([{ type: "text", text: "Picking up where the last session stopped." }]),
        assistantLine([{ type: "text", text: "The tests pass now." }]),
        userLine("Thanks. What is left?"),
        assistantLine([{ type: "text", text: "Only the README." }]),
      ),
    );
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([["Thanks. What is left?", "Only the README."]]);
    expect(result.warnings).toEqual([
      { code: "response-without-prompt", count: 1, message: "1 response had no prompt before it and was skipped." },
    ]);
  });

  it("does not attach the answer to an image sent alone to the prompt before it", () => {
    const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } };
    const result = claudeCodeParser.parse(
      jsonl(
        userLine("What is 2+2?"),
        assistantLine([{ type: "text", text: "4" }]),
        userLine([image]),
        assistantLine([{ type: "text", text: "The screenshot shows a stack trace." }]),
        userLine("And now?"),
        assistantLine([{ type: "text", text: "Now it passes." }]),
      ),
    );
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
      ["What is 2+2?", "4"],
      ["And now?", "Now it passes."],
    ]);
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: "unsupported-content", count: 1 }),
      {
        code: "response-without-prompt",
        count: 1,
        message: "1 answer to a message that held only an image or a file was skipped.",
      },
    ]);
  });

  it("keeps an image sent right after a prompt in the same turn, before any answer", () => {
    const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBORw0KGgo=" } };
    const result = claudeCodeParser.parse(
      jsonl(
        userLine("Why does this fail?"),
        userLine([image]),
        assistantLine([{ type: "text", text: "The import path is wrong." }]),
      ),
    );
    expect(result.items.map((i) => [i.prompt, i.response])).toEqual([
      ["Why does this fail?", "The import path is wrong."],
    ]);
  });

  it("splits a file with two sessions into two conversations, each numbering its own turns", () => {
    const result = claudeCodeParser.parse(
      jsonl(
        userLine("First question?", { sessionId: "s-a" }),
        assistantLine([{ type: "text", text: "First answer." }], { sessionId: "s-a" }),
        userLine("Second question?", { sessionId: "s-b" }),
        assistantLine([{ type: "text", text: "Second answer." }], {
          sessionId: "s-b",
          message: { role: "assistant", model: "claude-opus-5-5", content: "Second answer." },
        }),
        userLine("No session id here?", { sessionId: undefined }),
        assistantLine([{ type: "text", text: "Then it is the default session." }], {
          sessionId: undefined,
        }),
      ),
    );
    expect(result.items.map((i) => [i.conversationId, i.turn, i.response])).toEqual([
      ["s-a", 0, "First answer."],
      ["s-b", 0, "Second answer."],
      ["session", 0, "Then it is the default session."],
    ]);
    expect(result.conversations).toEqual([
      { id: "s-a", model: "claude-haiku-5-5" },
      { id: "s-b", model: "claude-opus-5-5" },
      { id: "session", model: "claude-haiku-5-5" },
    ]);
  });

  it("cuts long tool text to the limit and marks it as cut", () => {
    const longOutput = "x".repeat(TOOL_TEXT_MAX + 500);
    const result = claudeCodeParser.parse(
      jsonl(
        userLine("Print the log."),
        assistantLine([{ type: "tool_use", id: "t1", name: "Bash", input: { command: "cat log" } }]),
        userLine([{ type: "tool_result", tool_use_id: "t1", content: longOutput }]),
        assistantLine([{ type: "text", text: "The log is long." }]),
      ),
    );
    expect(result.items[0]?.tools).toEqual([
      { kind: "call", name: "Bash", text: '{"command":"cat log"}' },
      { kind: "result", name: "Bash", text: "x".repeat(TOOL_TEXT_MAX), truncated: true },
    ]);
  });

  it("returns no items and one bad-record warning for text that is not JSONL, without throwing", () => {
    const result = claudeCodeParser.parse("hello there\n{not json\n\n[1, 2]\n");
    expect(result.items).toEqual([]);
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: "bad-record", count: 3 }),
    ]);
  });
});

describe("claudeCodeParser.detect", () => {
  it("is sure about a real session, above the 0.8 an OpenAI-messages parser may claim", () => {
    expect(claudeCodeParser.detect(session, "session.jsonl")).toBeGreaterThanOrEqual(0.9);
  });

  it("decides from the head of the text, whatever follows", () => {
    const tail = "\nnot json".repeat(10_000);
    expect(claudeCodeParser.detect(session + tail)).toBeGreaterThanOrEqual(0.9);
  });

  it("scores other formats 0", () => {
    const openAiJsonl = jsonl(
      JSON.stringify({
        messages: [
          { role: "user", content: "Hi" },
          { role: "assistant", content: "Hello" },
        ],
      }),
      JSON.stringify({ messages: [{ role: "user", content: "Bye" }] }),
    );
    expect(claudeCodeParser.detect(openAiJsonl)).toBe(0);
    expect(claudeCodeParser.detect(fixture("chatgpt-export/conversations.json"))).toBe(0);
    expect(claudeCodeParser.detect("User: hi\nAssistant: hello")).toBe(0);
    expect(claudeCodeParser.detect("prompt,response\nhi,hello")).toBe(0);
  });
});
