import { describe, expect, it } from "vitest";

import type { Evidence } from "../../contracts/export";
import { LlmError, type DraftInstructions, type JsonRequest, type LlmClient } from "../../contracts/llm";
import {
  badItem,
  EBIKES,
  goodItem,
  HOURS,
  onResponse,
  RETURNS,
  shopEvidence,
} from "../../../tests/fixtures/export/shop";
import { evidenceHash } from "./evidence";
import { checkDraft, writeInstructions } from "./modelInstructions";
import { templateEvalCases } from "./template";

// The shop evidence has bad items #2, #5 and #9, and one good item, #1.

const NOW = "2026-11-05T16:00:00.000Z";

/** A client that records each request and answers every call with the same reply. */
function scriptedClient(reply: unknown, model = "claude-opus-5-5") {
  const requests: JsonRequest[] = [];
  const client: LlmClient = {
    config: { kind: "anthropic", apiKey: "sk-test", model },
    json: (request) => {
      requests.push(request);
      return Promise.resolve({ value: reply, model });
    },
  };
  return { client, requests };
}

function draft(extra: Partial<DraftInstructions> = {}): DraftInstructions {
  return { instructions: [], evalCases: [], ...extra };
}

function evalCase(item: number, extra: Partial<DraftInstructions["evalCases"][number]> = {}) {
  return {
    item,
    intent: "Give the real return window.",
    must: ["States a 30-day window."],
    mustNot: ["Promises a longer window."],
    forbiddenStrings: [],
    ...extra,
  };
}

/** The evidence the model reads, as the request carries it. */
function payloadOf(request: JsonRequest | undefined): Record<string, unknown> {
  if (!request) throw new Error("no request");
  return JSON.parse(request.user.slice(request.user.indexOf("{"))) as Record<string, unknown>;
}

describe("checkDraft", () => {
  it("keeps only citations of bad items, sorted and once each, and counts the rest", () => {
    const { instructions, check } = checkDraft(
      draft({
        instructions: [
          {
            title: "State the return window",
            change: "Add the 30-day window to the returns section.",
            where: "prompts/support.md",
            items: [5, 404, 2, 1, 5],
          },
        ],
      }),
      shopEvidence(),
    );

    expect(instructions).toEqual([
      {
        title: "State the return window",
        change: "Add the 30-day window to the returns section.",
        where: "prompts/support.md",
        items: [2, 5],
        origin: "model",
      },
    ]);
    expect(check).toEqual({
      droppedCitations: 2,
      droppedInstructions: 0,
      droppedForbidden: 0,
      droppedCases: 0,
    });
  });

  it("drops an instruction left with no valid citation, or with no title or change", () => {
    const { instructions, check } = checkDraft(
      draft({
        instructions: [
          { title: "Praise the tube answer", change: "Keep it.", where: "x", items: [1] },
          { title: "  ", change: "Shorten replies.", where: "x", items: [2] },
          { title: "Hours", change: "", where: "x", items: [5] },
          { title: "Workshop scope", change: "List what the workshop services.", where: "x", items: [9] },
        ],
      }),
      shopEvidence(),
    );

    expect(instructions.map((i) => i.title)).toEqual(["Workshop scope"]);
    expect(check).toMatchObject({ droppedCitations: 1, droppedInstructions: 3 });
  });

  it("fills an empty where with the reviewer's target, or says that the location was not given", () => {
    const one = draft({ instructions: [{ title: "T", change: "C", where: " ", items: [2] }] });

    expect(checkDraft(one, shopEvidence({ target: "prompts/support.md" })).instructions[0]?.where).toBe(
      "prompts/support.md",
    );
    expect(checkDraft(one, shopEvidence()).instructions[0]?.where).toBe(
      "The reviewer did not say where this lives. Find the prompt or code that produced these answers.",
    );
  });

  it("drops eval cases for items that are not bad, and a second case for the same item", () => {
    const { evalCases, check } = checkDraft(
      draft({ evalCases: [evalCase(9), evalCase(404), evalCase(1), evalCase(2), evalCase(9)] }),
      shopEvidence(),
    );

    expect(evalCases.map((c) => c.fromItem)).toEqual([2, 9]);
    expect(check.droppedCases).toBe(3);
  });

  it("takes the input, system prompt, tags and id from the evidence, never from the model", () => {
    const { evalCases } = checkDraft(draft({ evalCases: [evalCase(2)] }), shopEvidence());

    expect(evalCases).toEqual([
      {
        id: "case-002",
        fromItem: 2,
        tags: ["Wrong policy"],
        input: RETURNS.prompt,
        system: RETURNS.system,
        intent: "Give the real return window.",
        must: ["States a 30-day window."],
        mustNot: ["Promises a longer window."],
        forbiddenStrings: [],
        origin: "model",
      },
    ]);
  });

  it("keeps a forbidden string only when it is exact text of the item's response", () => {
    const { evalCases, check } = checkDraft(
      draft({
        evalCases: [
          evalCase(2, {
            forbiddenStrings: ["within 90 days", "within ninety days", "Within 90 days", "", "  "],
          }),
          evalCase(5, { forbiddenStrings: ["within 90 days", "every day from 8 to 20"] }),
        ],
      }),
      shopEvidence(),
    );

    expect(evalCases.map((c) => c.forbiddenStrings)).toEqual([
      ["within 90 days"],
      ["every day from 8 to 20"],
    ]);
    expect(check.droppedForbidden).toBe(3);
  });

  it("removes empty lines and fills an empty intent with the template's intent for the item", () => {
    const { evalCases } = checkDraft(
      draft({ evalCases: [evalCase(5, { intent: " ", must: ["", "Says it is closed on Sundays."], mustNot: ["  "] })] }),
      shopEvidence(),
    );

    expect(evalCases[0]).toMatchObject({
      intent: templateEvalCases(shopEvidence())[1]?.intent,
      must: ["Says it is closed on Sundays."],
      mustNot: [],
    });
  });
});

describe("writeInstructions", () => {
  const goodReply = {
    instructions: [
      {
        title: "State the 30-day return window",
        change: "Add the 30-day return window and the store-credit rule to the returns section.",
        where: "",
        items: [2, 404, 1],
      },
    ],
    eval_cases: [
      {
        item: 2,
        intent: "The answer says returns are accepted for 30 days.",
        must: ["States the 30-day window."],
        must_not: ["Promises a window longer than 30 days."],
        forbidden_strings: ["within 90 days", "within ninety days"],
      },
    ],
  };

  it("drops what the model cited or quoted that the evidence does not hold, and counts it", async () => {
    const { client } = scriptedClient(goodReply);
    const evidence = shopEvidence();

    const written = await writeInstructions(evidence, client, { now: NOW });

    expect(written).toEqual({
      model: "claude-opus-5-5",
      writtenAt: NOW,
      evidenceHash: evidenceHash(evidence),
      instructions: [
        {
          title: "State the 30-day return window",
          change: "Add the 30-day return window and the store-credit rule to the returns section.",
          where:
            "The reviewer did not say where this lives. Find the prompt or code that produced these answers.",
          items: [2],
          origin: "model",
        },
      ],
      evalCases: [
        expect.objectContaining({ id: "case-002", forbiddenStrings: ["within 90 days"], origin: "model" }),
      ],
      check: { droppedCitations: 2, droppedInstructions: 0, droppedForbidden: 1, droppedCases: 0 },
    });
  });

  it("makes one call with the closed schema, medium effort and room for a long reply", async () => {
    const { client, requests } = scriptedClient(goodReply);
    const signal = new AbortController().signal;

    await writeInstructions(shopEvidence(), client, { now: NOW, signal });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      schemaName: "review_instructions",
      effort: "medium",
      maxTokens: 16000,
      signal,
    });
    const closedObjects: unknown[] = [];
    const walk = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      const schema = node as Record<string, unknown>;
      if (schema.type === "object") {
        closedObjects.push(schema);
        expect(schema.additionalProperties).toBe(false);
        expect([...(schema.required as string[])].sort()).toEqual(
          Object.keys(schema.properties as object).sort(),
        );
      }
      Object.values(schema).forEach(walk);
    };
    walk(requests[0]?.schema);
    expect(closedObjects).toHaveLength(3);
    expect(Object.keys((requests[0]?.schema.properties ?? {}) as object)).toEqual([
      "instructions",
      "eval_cases",
    ]);
  });

  it("tells the model the reviewer's words are the ground truth and that the app checks its claims", async () => {
    const { client, requests } = scriptedClient(goodReply);

    await writeInstructions(shopEvidence(), client, { now: NOW });

    const system = requests[0]?.system ?? "";
    expect(system).toContain("ground truth");
    expect(system).toContain("character for character");
    expect(system).toContain("example");
    expect(system).toContain("Never present the bad response as the expected output");
    expect(system).toContain("verifies every citation and every forbidden string");
  });

  it("sends the target, the patterns, every bad item and the good items the reviewer commented on", async () => {
    const { client, requests } = scriptedClient(goodReply);

    await writeInstructions(shopEvidence({ target: "prompts/support.md" }), client, { now: NOW });

    const payload = payloadOf(requests[0]);
    expect(payload.target).toBe("prompts/support.md");
    expect(payload.patterns).toEqual([
      { tag: "Wrong policy", fix: "State the 30-day return window from the policy page.", items: [2, 5] },
      { tag: "Made-up hours", fix: null, items: [5] },
    ]);
    expect(payload.bad_items).toEqual([
      {
        n: 2,
        tags: ["Wrong policy"],
        prompt: RETURNS.prompt,
        response: RETURNS.response,
        note: RETURNS.note,
        comments: [
          {
            on: "response",
            quote: "within 90 days",
            body: "The return window is 30 days.",
            suggestion: "within 30 days",
            forbid: true,
          },
        ],
      },
      expect.objectContaining({ n: 5, prompt: HOURS.prompt, note: null }),
      expect.objectContaining({ n: 9, prompt: EBIKES.prompt, tags: [], comments: [] }),
    ]);
    expect(payload.good_items).toEqual([
      expect.objectContaining({ n: 1, note: "Good: it names the valve type." }),
    ]);
  });

  it("sends at most five good items, for contrast", async () => {
    const good = Array.from({ length: 7 }, (_, i) =>
      goodItem(20 + i, `q${i}`, `r${i}`, { note: `Fine ${i}.` }),
    );
    const { client, requests } = scriptedClient(goodReply);

    await writeInstructions(shopEvidence({ goodWithNotes: good }), client, { now: NOW });

    expect((payloadOf(requests[0]).good_items as unknown[]).length).toBe(5);
  });

  it("cuts a prompt or response over 6000 characters with a visible marker", async () => {
    const long = `${"The Fernway saddle fits most frames. ".repeat(200)}End.`;
    const evidence: Evidence = shopEvidence({
      bad: [badItem(2, long, "short answer", { comments: [onResponse("short", "Too short.")] })],
      patterns: [],
      untagged: [2],
      goodWithNotes: [],
    });
    const { client, requests } = scriptedClient({ instructions: [], eval_cases: [] });

    await writeInstructions(evidence, client, { now: NOW });

    const [sent] = payloadOf(requests[0]).bad_items as { prompt: string; response: string }[];
    expect(sent?.prompt.startsWith(long.slice(0, 6000))).toBe(true);
    expect(sent?.prompt).toContain(`[clipped: ${long.length - 6000} more characters are not shown]`);
    expect(sent?.prompt).not.toContain("End.");
    expect(sent?.response).toBe("short answer");
  });

  it("rejects a reply of the wrong shape as bad output", async () => {
    const wrong = [
      { instructions: "none", eval_cases: [] },
      { instructions: [{ title: "T", change: "C", where: "W", items: ["2"] }], eval_cases: [] },
      { instructions: [], eval_cases: [{ item: 2, intent: "I", must: [], must_not: [] }] },
      null,
    ];

    for (const reply of wrong) {
      const { client } = scriptedClient(reply);
      const failure = await writeInstructions(shopEvidence(), client, { now: NOW }).catch((e: unknown) => e);
      expect(failure).toBeInstanceOf(LlmError);
      expect((failure as LlmError).kind).toBe("bad-output");
    }
  });

  it("refuses to call the model when no item is bad", async () => {
    const { client, requests } = scriptedClient(goodReply);
    const evidence = shopEvidence({ bad: [], patterns: [], untagged: [] });

    await expect(writeInstructions(evidence, client, { now: NOW })).rejects.toThrow(/no item is marked bad/i);
    expect(requests).toHaveLength(0);
  });
});
