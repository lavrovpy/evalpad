import { describe, expect, it } from "vitest";

import type { ParseResult } from "../../contracts/items";
import { chatgptExportParser } from "./chatgptExport";
import { claudeCodeParser } from "./claudeCode";
import { csvParser } from "./csv";
import { openaiMessagesParser } from "./openaiMessages";
import { plainTextParser } from "./plainText";

const claudeLine = (type: "user" | "assistant", text: string, n: number, sessionId = "s") =>
  JSON.stringify({
    type,
    sessionId,
    uuid: `u${String(n)}`,
    message: { role: type, model: "m", content: text },
  });

function chatgptConversation(texts: string[]): string {
  const mapping: Record<string, unknown> = {
    root: { id: "root", message: null, parent: null, children: ["n0"] },
  };
  texts.forEach((text, i) => {
    mapping[`n${String(i)}`] = {
      id: `n${String(i)}`,
      message: {
        author: { role: i % 2 === 0 ? "user" : "assistant" },
        content: { content_type: "text", parts: [text] },
        metadata: {},
      },
      parent: i === 0 ? "root" : `n${String(i - 1)}`,
      children: i === texts.length - 1 ? [] : [`n${String(i + 1)}`],
    };
  });
  return JSON.stringify([{ mapping, current_node: `n${String(texts.length - 1)}` }]);
}

/**
 * One answered prompt followed by `unanswered` prompts that got no response, in each format.
 * Unanswered prompts in a row join the next prompt, so several are spread over conversations.
 */
const FORMATS: { name: string; parse: (unanswered: number) => ParseResult }[] = [
  {
    name: "Claude Code",
    parse: (n) =>
      claudeCodeParser.parse(
        [
          claudeLine("user", "q0", 0),
          claudeLine("assistant", "a0", 1),
          ...Array.from({ length: n }, (_, i) => claudeLine("user", `q${String(i + 1)}`, i + 2, `s${String(i + 1)}`)),
        ].join("\n"),
      ),
  },
  {
    name: "ChatGPT export",
    parse: (n) =>
      chatgptExportParser.parse(
        JSON.stringify(
          Array.from({ length: n }, (_, i) => ({
            ...(JSON.parse(chatgptConversation(["q0", "a0", `q${String(i + 1)}`])) as unknown[])[0] as object,
            conversation_id: `c${String(i)}`,
          })),
        ),
        "conversations.json",
      ),
  },
  {
    name: "OpenAI messages",
    parse: (n) =>
      openaiMessagesParser.parse(
        JSON.stringify({
          messages: [
            { role: "user", content: "q0" },
            { role: "assistant", content: "a0" },
            ...Array.from({ length: n }, (_, i) => [
              { role: "user", content: `q${String(i + 1)}` },
              ...(i < n - 1 ? [{ role: "user", content: "again" }] : []),
            ]).flat(),
          ],
        }),
      ),
  },
  {
    name: "CSV",
    parse: (n) =>
      csvParser.parse(
        ["prompt,response", "q0,a0", ...Array.from({ length: n }, (_, i) => `q${String(i + 1)},`)].join("\n"),
      ),
  },
  {
    name: "plain text",
    parse: (n) =>
      plainTextParser.parse(
        ["User: q0", "Assistant: a0", ...Array.from({ length: n }, (_, i) => `User: q${String(i + 1)}`)].join("\n"),
      ),
  },
];

describe("the warning for a prompt with no response", () => {
  it.each(FORMATS)("$name says it in the same words for one prompt", ({ parse }) => {
    const warning = parse(1).warnings.find((w) => w.code === "prompt-without-response");
    expect(warning).toMatchObject({
      count: 1,
      message: "1 prompt had no response and was skipped.",
    });
  });

  // Plain text is one conversation, so it holds at most one prompt left without an answer.
  it.each(FORMATS.filter((f) => f.name !== "OpenAI messages" && f.name !== "plain text"))(
    "$name says it in the same words for several prompts",
    ({ parse }) => {
      const warning = parse(2).warnings.find((w) => w.code === "prompt-without-response");
      expect(warning).toMatchObject({
        count: 2,
        message: "2 prompts had no response and were skipped.",
      });
    },
  );
});

describe("the warning for an unreadable record", () => {
  it("is worded the same in the JSON formats", () => {
    const messages = [
      claudeCodeParser.parse(`${claudeLine("user", "q", 0)}\n{broken\n${claudeLine("assistant", "a", 1)}`),
      chatgptExportParser.parse("[1]", "conversations.json"),
      openaiMessagesParser.parse('[{"role":"user","content":"q"},{"role":"assistant","content":"a"},3]'),
    ].map((r) => r.warnings.find((w) => w.code === "bad-record")?.message);

    expect(messages).toEqual(Array<string>(3).fill("1 record could not be read and was skipped."));
  });
});
