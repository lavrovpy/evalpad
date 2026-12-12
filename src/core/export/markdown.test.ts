import { describe, expect, it } from "vitest";

import type { EvalCase, Evidence, Instruction, MarkdownOptions } from "../../contracts/export";
import type { DraftCheck } from "../../contracts/llm";
import {
  badItem,
  goodItem,
  HOURS,
  onResponse,
  RETURNS,
  shopEvidence,
} from "../../../tests/fixtures/export/shop";
import { buildMarkdown } from "./markdown";
import { templateEvalCases, templateInstructions } from "./template";

const OPTIONS: MarkdownOptions = {
  includeEvalCases: true,
  clipAt: 700,
  exportedAt: "2026-11-03T10:00:00.000Z",
};

const NO_DROPS: DraftCheck = {
  droppedCitations: 0,
  droppedInstructions: 0,
  droppedForbidden: 0,
  droppedCases: 0,
};

/** The keyless export of the given evidence. */
function markdown(evidence: Evidence, options: Partial<MarkdownOptions> = {}): string {
  return buildMarkdown({
    evidence,
    instructions: templateInstructions(evidence),
    evalCases: templateEvalCases(evidence),
    options: { ...OPTIONS, ...options },
  });
}

/** The text of one `## ` section, without its heading. */
function section(md: string, heading: string): string {
  const start = md.indexOf(`\n## ${heading}\n`);
  if (start < 0) throw new Error(`no section ${heading}`);
  const rest = md.slice(start + heading.length + 5);
  const end = rest.indexOf("\n## ");
  return `${(end < 0 ? rest : rest.slice(0, end)).trimEnd()}\n`;
}

function headings(md: string): string[] {
  return md.split("\n").filter((line) => /^##? /.test(line));
}

describe("buildMarkdown", () => {
  it("writes the whole review for an agent: what was reviewed, patterns, instructions, evidence, cases", () => {
    const evidence: Evidence = {
      sessionName: "Larkspur support, week 44",
      format: "csv",
      counts: { total: 4, reviewed: 2, good: 1, bad: 1, parked: 0, commented: 2 },
      order: "imported",
      target: "prompts/support.md",
      patterns: [{ tag: "Made-up hours", count: 1, items: [3] }],
      untagged: [],
      bad: [
        badItem(3, "Are you open on Sunday?", "We are open every day from 8 to 20.", {
          tags: ["Made-up hours"],
          note: "Say the shop is closed on Sundays.",
          comments: [onResponse("every day", "Closed on Sundays.", { forbid: true })],
        }),
      ],
      goodWithNotes: [
        goodItem(1, "Do you sell bells?", "Yes, from 6 euros.", { note: "Short and right." }),
      ],
    };

    expect(markdown(evidence)).toBe(
      [
        "# Review of Larkspur support, week 44",
        "",
        "This is a human review of real chat history: a reviewer read the answers a model gave, marked them good or bad, tagged the failures and commented on passages. Change the prompt or code that produced these answers as the instructions below say.",
        "",
        "- Each instruction cites, by number, the items that justify it.",
        "- The evidence quotes prompts and responses exactly as they were, and cuts long ones where marked.",
        "- Do not change behaviour that no item supports.",
        "- A bad response is evidence of a failure, not an expected output. Never use one as the answer to match.",
        "",
        "## What was reviewed",
        "",
        "- Source: CSV with prompt and response columns",
        "- Items: 4",
        "- Reviewed: 2 (1 good, 1 bad)",
        "- Set aside as not sure: 0",
        "- Not reviewed: 2",
        "- Queue order: as imported",
        "- Where to change: prompts/support.md",
        "",
        "## Failure patterns",
        "",
        "| Pattern | Items | Share of bad items | Item numbers |",
        "| --- | ---: | ---: | --- |",
        "| Made-up hours | 1 | 100% | #3 |",
        "",
        "## Instructions",
        "",
        "These instructions were assembled from the reviewer's own words, with no model.",
        "",
        "### 1. Made-up hours",
        "",
        "- Change: Make the answers do what the reviewer asked for on these items: “Say the shop is closed on Sundays.”",
        "- Where: prompts/support.md",
        "- Justified by: #3",
        "",
        "## Evidence",
        "",
        "### #3: Made-up hours",
        "",
        "**Prompt:**",
        "",
        "> Are you open on Sunday?",
        "",
        "**Response:**",
        "",
        "> We are open every day from 8 to 20.",
        "",
        "**Comment on the response:**",
        "",
        "> every day",
        "",
        "- What is wrong: Closed on Sundays.",
        "- Forbidden: a good answer never contains this exact passage.",
        "",
        "**Reviewer's note:**",
        "",
        "> Say the shop is closed on Sundays.",
        "",
        "### Answers marked good, and what the reviewer noted about them",
        "",
        "#### #1",
        "",
        "**Prompt:**",
        "",
        "> Do you sell bells?",
        "",
        "**Response:**",
        "",
        "> Yes, from 6 euros.",
        "",
        "**Reviewer's note:**",
        "",
        "> Short and right.",
        "",
        "## Proposed eval cases",
        "",
        "Each case comes from one bad item and checks that the change fixed it.",
        "",
        "- The original response is evidence of the failure, not an expected output. Do not compare new answers to it.",
        "- A must line is a property of a good answer. Where it gives wording, that wording is one example of an acceptable answer, not the only one.",
        "- Must-not-contain strings are exact: a good answer contains none of them, character for character. They are written as JSON string literals.",
        "",
        "### case-003, from #3",
        "",
        "- Tags: Made-up hours",
        "- Intent: Say the shop is closed on Sundays.",
        "",
        "**Input:**",
        "",
        "> Are you open on Sunday?",
        "",
        "**Must not:**",
        "",
        "- Repeat the problem the reviewer found in the passage “every day”: “Closed on Sundays.”",
        "",
        "**Must not contain (exact strings):**",
        "",
        '- `"every day"`',
        "",
      ].join("\n"),
    );
  });

  it("orders the sections and leaves the eval cases out when asked", () => {
    expect(headings(markdown(shopEvidence(), { includeEvalCases: false }))).toEqual([
      "# Review of Larkspur support, October",
      "## What was reviewed",
      "## Failure patterns",
      "## Instructions",
      "## Evidence",
    ]);
  });

  it("clips a long prompt or response inside the quote and says how much is shown", () => {
    const response = "Our workshop is open Monday to Saturday. Sunday we rest.";
    const evidence = shopEvidence({
      bad: [badItem(4, "Opening hours?", response)],
      patterns: [],
      untagged: [4],
      goodWithNotes: [],
    });

    const evidenceText = section(markdown(evidence, { clipAt: 20 }), "Evidence");

    expect(evidenceText).toContain(
      "> Our workshop is open\n> *[Clipped: the first 20 of 56 characters are shown.]*\n",
    );
    expect(evidenceText).toContain("**Prompt:**\n\n> Opening hours?\n\n");
  });

  it("quotes a commented passage in full even when it lies in the clipped part", () => {
    const response = `${"Thanks for asking about our rental bikes. ".repeat(3)}Rentals cost 5 euros a day.`;
    const evidence = shopEvidence({
      bad: [
        badItem(6, "How much is a rental?", response, {
          comments: [onResponse("Rentals cost 5 euros a day.", "It is 25 euros a day.")],
        }),
      ],
      patterns: [],
      untagged: [6],
      goodWithNotes: [],
    });

    const md = markdown(evidence, { clipAt: 40 });

    expect(md).not.toContain("> Thanks for asking about our rental bikes. Thanks");
    expect(md).toContain("**Comment on the response:**\n\n> Rentals cost 5 euros a day.\n");
  });

  it("keeps a system prompt of a few thousand characters whole, though messages clip at 700", () => {
    const rules = Array.from({ length: 60 }, (_, i) => `Rule ${i + 1}: never invent opening hours.`).join("\n");
    const evidence = shopEvidence({
      bad: [{ ...HOURS, system: rules }],
      patterns: [],
      untagged: [5],
      goodWithNotes: [],
    });

    const evidenceText = section(markdown(evidence), "Evidence");

    expect(rules.length).toBeGreaterThan(700);
    expect(evidenceText).toContain("> Rule 60: never invent opening hours.\n");
    expect(evidenceText).not.toContain("Clipped");
  });

  it("clips a system prompt past 4000 characters and says how much is shown", () => {
    const system = "x".repeat(4500);
    const evidence = shopEvidence({
      bad: [{ ...HOURS, system }],
      patterns: [],
      untagged: [5],
      goodWithNotes: [],
    });

    expect(section(markdown(evidence), "Evidence")).toContain(
      "> *[Clipped: the first 4000 of 4500 characters are shown.]*",
    );
  });

  it("points an eval case back to the system prompt the evidence already quoted", () => {
    const md = markdown(shopEvidence({ bad: [RETURNS, { ...HOURS, system: RETURNS.system }] }));
    const cases = section(md, "Proposed eval cases");

    expect(cases).toContain("System prompt: as quoted under #2 in the evidence.\n");
    expect(cases).not.toContain("**System prompt:**");
    expect(cases).not.toContain("You answer customer questions");
  });

  it("quotes a case's system prompt when the evidence did not quote that text", () => {
    const evalCase: EvalCase = {
      id: "case-005",
      fromItem: 5,
      tags: [],
      input: "Are you open on Sunday?",
      system: "You answer for Larkspur Cycles. Never invent opening hours.",
      intent: "State the real hours.",
      must: [],
      mustNot: [],
      forbiddenStrings: [],
      origin: "reviewer",
    };
    const evidence = shopEvidence({ bad: [RETURNS, HOURS] });

    const md = buildMarkdown({
      evidence,
      instructions: templateInstructions(evidence),
      evalCases: [evalCase],
      options: OPTIONS,
    });

    expect(section(md, "Proposed eval cases")).toContain(
      "**System prompt:**\n\n> You answer for Larkspur Cycles. Never invent opening hours.\n",
    );
  });

  it("keeps a response with a code fence inside its quote, line by line", () => {
    const response = [
      "Use this to list the bikes:",
      "```sql",
      "select * from bikes;",
      "```",
      "",
      "Then filter by size.",
    ].join("\n");
    const evidence = shopEvidence({
      bad: [badItem(7, "How do I list bikes?", response, { note: "Filter in the query." })],
      patterns: [],
      untagged: [7],
      goodWithNotes: [],
    });

    const md = markdown(evidence);

    expect(md).toContain(
      [
        "**Response:**",
        "",
        "> Use this to list the bikes:",
        "> ```sql",
        "> select * from bikes;",
        "> ```",
        ">",
        "> Then filter by size.",
        "",
        "**Reviewer's note:**",
        "",
        "> Filter in the query.",
      ].join("\n"),
    );
  });

  it("keeps a fence that the clip leaves open inside the quote, with the marker after it", () => {
    const response = "Run this:\n```bash\nbrew install bikectl\nbikectl list\n```\nDone.";
    const evidence = shopEvidence({
      bad: [badItem(8, "How do I install the tool?", response)],
      patterns: [],
      untagged: [8],
      goodWithNotes: [],
    });

    const quote = section(markdown(evidence, { clipAt: 30 }), "Evidence")
      .split("**Response:**\n\n")[1]
      ?.trimEnd()
      .split("\n\n")[0];

    expect(quote?.split("\n")).toEqual([
      "> Run this:",
      "> ```bash",
      "> brew install",
      `> *[Clipped: the first 30 of ${response.length} characters are shown.]*`,
    ]);
  });

  it("warns that the bad share is not a failure rate when the reviewer saw likely problems first", () => {
    const ranked = section(
      markdown(shopEvidence({ order: "likely-problems", rankedBy: "model" })),
      "What was reviewed",
    );
    const imported = section(markdown(shopEvidence()), "What was reviewed");

    expect(ranked).toContain("- Queue order: likely problems first, as ranked by a model\n");
    expect(ranked).toContain(
      "The reviewer saw likely problems first, so the share of bad items among those reviewed is not the failure rate of the whole history.",
    );
    expect(imported).toContain("- Queue order: as imported\n");
    expect(imported).not.toContain("failure rate");
  });

  it("makes no failure-rate warning for a likely-problems order that has no ranking", () => {
    const text = section(markdown(shopEvidence({ order: "likely-problems" })), "What was reviewed");

    expect(text).toContain("- Queue order: likely problems first\n");
    expect(text).not.toContain("failure rate");
  });

  it("names signals as the ranking computed in the browser", () => {
    expect(markdown(shopEvidence({ order: "likely-problems", rankedBy: "signals" }))).toContain(
      "- Queue order: likely problems first, as ranked by signals computed in the browser, with no model\n",
    );
  });

  it("rounds each pattern's share of bad items to a whole percent and adds an untagged row", () => {
    const bad = Array.from({ length: 8 }, (_, i) =>
      badItem(i + 1, `q${i + 1}`, `r${i + 1}`, { tags: i < 2 ? ["Too long"] : i < 3 ? ["Rude"] : [] }),
    );
    const evidence = shopEvidence({
      bad,
      patterns: [
        { tag: "Too long", count: 2, items: [1, 2] },
        { tag: "Rude", count: 1, items: [3] },
      ],
      untagged: [4, 5, 6, 7, 8],
      goodWithNotes: [],
    });

    expect(section(markdown(evidence), "Failure patterns")).toContain(
      [
        "| Too long | 2 | 25% | #1, #2 |",
        "| Rude | 1 | 13% | #3 |",
        "| Untagged | 5 | 63% | #4, #5, #6, #7, #8 |",
      ].join("\n"),
    );
  });

  it("says that shares can add up to more than 100% when an item carries two tags", () => {
    expect(section(markdown(shopEvidence()), "Failure patterns")).toContain(
      "| Wrong policy | 2 | 67% | #2, #5 |\n| Made-up hours | 1 | 33% | #5 |\n| Untagged | 1 | 33% | #9 |\n\nAn item can carry more than one tag, so the shares can add up to more than 100%.",
    );
  });

  it("keeps a tag name with a pipe inside its table cell", () => {
    const evidence = shopEvidence({
      bad: [badItem(2, "q", "r", { tags: ["Prices | stock"] })],
      patterns: [{ tag: "Prices | stock", count: 1, items: [2] }],
      untagged: [],
      goodWithNotes: [],
    });

    expect(markdown(evidence)).toContain("| Prices \\| stock | 1 | 100% | #2 |");
  });

  it("says which model wrote the instructions and how many of what the check removed", () => {
    const evidence = shopEvidence();
    const instructions: Instruction[] = [
      {
        title: "Quote the return policy",
        change: "Add the 30-day window to the policy section of the system prompt.",
        where: "prompts/support.md",
        items: [2, 5],
        origin: "model",
      },
    ];

    const md = buildMarkdown({
      evidence,
      instructions,
      evalCases: [],
      options: OPTIONS,
      written: {
        model: "claude-opus-5-5",
        check: { droppedCitations: 2, droppedInstructions: 1, droppedForbidden: 1, droppedCases: 0 },
      },
    });
    const text = section(md, "Instructions");

    expect(text).toContain(
      "These instructions were written by claude-opus-5-5 from the labeled evidence, and the app checked every citation. It removed what did not check out: 2 citations of items that are not bad items in this review, 1 instruction left with no valid citation and 1 forbidden string that is not exact text of its item's response.",
    );
    expect(text).toContain("### 1. Quote the return policy\n\n- Change: Add the 30-day window");
    expect(md).not.toContain("## Proposed eval cases");
  });

  it("says nothing about removals when the check removed nothing", () => {
    const md = buildMarkdown({
      evidence: shopEvidence(),
      instructions: templateInstructions(shopEvidence()).map((i) => ({ ...i, origin: "model" as const })),
      evalCases: [],
      options: OPTIONS,
      written: { model: "claude-sonnet-5-5", check: NO_DROPS },
    });

    expect(section(md, "Instructions")).toContain(
      "These instructions were written by claude-sonnet-5-5 from the labeled evidence, and the app checked every citation.\n",
    );
    expect(md).not.toContain("removed");
  });

  it("says there is nothing to change yet when no item is bad, and leaves the evidence out", () => {
    const evidence = shopEvidence({
      counts: { total: 3, reviewed: 3, good: 3, bad: 0, parked: 0, commented: 1 },
      patterns: [],
      untagged: [],
      bad: [],
    });

    const md = markdown(evidence);

    expect(headings(md)).toEqual([
      "# Review of Larkspur support, October",
      "## What was reviewed",
      "## Instructions",
    ]);
    expect(section(md, "Instructions").trim()).toBe(
      "No item is marked bad, so there is nothing to change yet.",
    );
  });

  it("marks a comment whose passage is no longer in the text", () => {
    const evidence = shopEvidence({
      bad: [
        badItem(2, "q", "We open at 8.", {
          comments: [onResponse("We open at 9.", "Wrong hour.", { orphaned: true, forbid: true })],
        }),
      ],
      patterns: [],
      untagged: [2],
      goodWithNotes: [],
    });

    expect(markdown(evidence)).toContain(
      "**Comment on the response (this passage no longer matches the text):**\n\n> We open at 9.\n",
    );
  });

  it("quotes a system prompt in the evidence once and points back to it for the next item", () => {
    const md = markdown(shopEvidence({ bad: [RETURNS, { ...HOURS, system: RETURNS.system }] }));
    const evidenceText = section(md, "Evidence");

    expect(evidenceText).toContain(
      "Conversation: Returns and parts\n\n**System prompt:**\n\n> You answer customer questions for Larkspur Cycles.\n",
    );
    expect(evidenceText).toContain("System prompt: the same as #2.\n");
  });

  it("writes forbidden strings as exact JSON string literals, even with backticks or line breaks", () => {
    const cases: EvalCase[] = [
      {
        id: "case-002",
        fromItem: 2,
        tags: [],
        input: "q",
        intent: "Do not run shell commands for the customer.",
        must: [],
        mustNot: [],
        forbiddenStrings: ["run `rm -rf`", "line one\nline two"],
        origin: "reviewer",
      },
    ];

    const md = buildMarkdown({
      evidence: shopEvidence(),
      instructions: templateInstructions(shopEvidence()),
      evalCases: cases,
      options: OPTIONS,
    });

    expect(md).toContain('- ``"run `rm -rf`"``\n- `"line one\\nline two"`');
  });

  it("ends with one newline and leaves no trailing spaces, even when the user's text has them", () => {
    const evidence = shopEvidence({
      bad: [badItem(2, "Hi there   \n\n\nanything?\t", "Hello!  \n  \nHow can I help?  ", { note: "Answer the question." })],
      patterns: [],
      untagged: [2],
      goodWithNotes: [],
    });

    const md = markdown(evidence);

    expect(md.endsWith("\n")).toBe(true);
    expect(md.endsWith("\n\n")).toBe(false);
    expect(md.split("\n").filter((line) => /[ \t]$/.test(line))).toEqual([]);
    expect(md).toContain("> Hello!\n>\n> How can I help?\n");
  });
});
