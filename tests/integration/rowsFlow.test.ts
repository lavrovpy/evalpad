// Rows that are not a dialogue, through the real parsers to the export. Two parsers keep such
// rows in one conversation to hold a system prompt they share, and the export must not read
// that as a chat.

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Session } from "../../src/contracts/session";
import { buildBundle } from "../../src/core/export/bundle";
import { buildEvidence } from "../../src/core/export/evidence";
import { buildMarkdown } from "../../src/core/export/markdown";
import { templateEvalCases, templateInstructions } from "../../src/core/export/template";
import { parseInput } from "../../src/core/parse/index";
import { reduce } from "../../src/core/review/reducer";
import { createSession } from "../../src/core/session/create";

const NOW = "2026-12-12T12:00:00.000Z";

/** The keyless export of `text` with item `n` marked bad and tagged. */
function exportWithBad(text: string, fileName: string, n: number) {
  const outcome = parseInput(text, fileName);
  if (!outcome.ok) throw new Error(outcome.hint);
  const parsed = createSession({ id: "rows", name: "Rows", now: NOW, result: outcome.result });
  const item = parsed.corpus.items[n - 1];
  if (!item) throw new Error(`no item ${n}`);
  const session: Session = {
    ...parsed,
    state: reduce(reduce(parsed.state, { type: "verdict", itemId: item.id, verdict: "bad", at: NOW }), {
      type: "createTag",
      tagId: "tag-wrong",
      name: "Wrong sum",
      itemId: item.id,
      at: NOW,
    }),
  };
  const evidence = buildEvidence(session);
  const instructions = templateInstructions(evidence);
  const evalCases = templateEvalCases(evidence);
  return {
    session,
    evalCases,
    markdown: buildMarkdown({
      evidence,
      instructions,
      evalCases,
      options: { includeEvalCases: true, clipAt: 700, exportedAt: NOW },
    }),
    json: JSON.stringify(buildBundle({ session, evidence, instructions, evalCases, exportedAt: NOW })),
  };
}

describe("rows that share only a system prompt", () => {
  it("are not exported as earlier turns of one chat: CSV rows with a system column", () => {
    const csv = readFileSync(new URL("../fixtures/parse/csv/semicolon.csv", import.meta.url), "utf8");

    const { session, evalCases, markdown, json } = exportWithBad(csv, "semicolon.csv", 2);

    // The first two rows share "You are a calculator." and so one conversation.
    expect(session.corpus.items.slice(0, 2).map((item) => item.conversationId)).toEqual(["system-1", "system-1"]);
    expect(markdown).toContain("**System prompt:**\n\n> You are a calculator.\n\n**Prompt:**\n\n> What is 3+3?\n");
    expect(markdown).not.toContain("Earlier in this conversation");
    expect(markdown).not.toContain("of its conversation");
    expect(markdown).not.toContain("What is 2+2?");
    expect(evalCases).toHaveLength(1);
    expect(evalCases[0]).not.toHaveProperty("earlier");
    expect(json).not.toContain('"earlier"');
  });

  it("are not exported as earlier turns of one chat: prompt and response records with a system field", () => {
    const lines = [1, 2, 3, 4, 5].map((n) =>
      JSON.stringify({ system: "You are a calculator.", prompt: `What is ${n}+${n}?`, response: String(n * 2 + 1) }),
    );

    const { session, evalCases, markdown, json } = exportWithBad(lines.join("\n"), "sums.jsonl", 3);

    expect(new Set(session.corpus.items.map((item) => item.conversationId)).size).toBe(1);
    expect(markdown).toContain("**Prompt:**\n\n> What is 3+3?\n");
    expect(markdown).not.toContain("Earlier in this conversation");
    expect(markdown).not.toContain("of its conversation");
    expect(markdown).not.toContain("What is 2+2?");
    expect(evalCases[0]).not.toHaveProperty("earlier");
    expect(json).not.toContain('"earlier"');
  });
});
