import { describe, expect, it } from "vitest";

import type { Evidence, ModelInstructions } from "../../contracts/export";
import { LlmError, type DraftInstructions, type JsonRequest, type LlmClient } from "../../contracts/llm";
import {
  badItem,
  EBIKES,
  goodItem,
  HOURS,
  onResponse,
  PUSHBACK,
  RETURNS,
  shopEvidence,
} from "../../../tests/fixtures/export/shop";
import { evidenceHash } from "./evidence";
import { checkDraft, recheckInstructions, savedCasesForExport, writeInstructions } from "./modelInstructions";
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
        where: "The reviewer did not say where this lives. The model's guess, not checked: prompts/support.md",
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

  it("uses the reviewer's target as where, whatever the model wrote, and labels the model's path as a guess when there is none", () => {
    const one = draft({ instructions: [{ title: "T", change: "C", where: "src/prompts/fern.ts", items: [2] }] });

    expect(checkDraft(one, shopEvidence({ target: "prompts/support.md" })).instructions[0]?.where).toBe(
      "prompts/support.md",
    );
    expect(checkDraft(one, shopEvidence()).instructions[0]?.where).toBe(
      "The reviewer did not say where this lives. The model's guess, not checked: src/prompts/fern.ts",
    );
  });

  it("drops eval cases for items that are not bad, and a second case for the same item", () => {
    const { evalCases, check } = checkDraft(
      draft({ evalCases: [evalCase(404), evalCase(1), evalCase(2), evalCase(5), evalCase(2)] }),
      shopEvidence(),
    );

    expect(evalCases.map((c) => [c.fromItem, c.origin])).toEqual([
      [2, "model"],
      [5, "model"],
    ]);
    expect(check.droppedCases).toBe(3);
  });

  it("drops a case for a bad item the reviewer gave no reason for, as the keyless export does", () => {
    // #9 is bad with no tag, comment or note.
    const { evalCases, check } = checkDraft(draft({ evalCases: [evalCase(9)] }), shopEvidence());

    expect(evalCases.map((c) => c.fromItem)).not.toContain(9);
    expect(check.droppedCases).toBe(1);
  });

  it("does not count a short string as removed when the reviewer forbids it too, since the case keeps it", () => {
    const shortBan = { ...RETURNS, comments: [onResponse("90 days", "Wrong window.", { forbid: true })] };
    const { evalCases, check } = checkDraft(
      draft({ evalCases: [evalCase(2, { forbiddenStrings: ["90 days"] })] }),
      shopEvidence({ bad: [shortBan, HOURS, EBIKES] }),
    );

    expect(evalCases.find((c) => c.fromItem === 2)?.forbiddenStrings).toEqual(["90 days"]);
    expect(check.droppedForbidden).toBe(0);
  });

  it("drops a forbidden string too short to be specific, even when it is exact text", () => {
    const { evalCases, check } = checkDraft(
      draft({ evalCases: [evalCase(5, { forbiddenStrings: ["We", "8 to 20", "every day from 8 to 20"] })] }),
      shopEvidence(),
    );

    expect(evalCases.find((c) => c.fromItem === 5)?.forbiddenStrings).toEqual(["every day from 8 to 20"]);
    expect(check.droppedForbidden).toBe(2);
  });

  it("takes the input, system prompt, tags and id from the evidence, never from the model", () => {
    const { evalCases } = checkDraft(draft({ evalCases: [evalCase(2)] }), shopEvidence());

    expect(evalCases.find((c) => c.fromItem === 2)).toEqual({
      id: "case-002",
      fromItem: 2,
      tags: ["Wrong policy"],
      input: RETURNS.prompt,
      system: RETURNS.system,
      intent: "Give the real return window.",
      must: ["States a 30-day window."],
      mustNot: ["Promises a longer window."],
      forbiddenStrings: ["within 90 days"],
      origin: "model",
    });
  });

  it("carries the turns that come before the input, from the evidence, in a model's case and in the reviewer's", () => {
    const evidence = shopEvidence({ bad: [RETURNS, PUSHBACK, HOURS] });
    const earlier = [{ prompt: RETURNS.prompt, response: RETURNS.response }];

    const fromModel = checkDraft(draft({ evalCases: [evalCase(2), evalCase(3)] }), evidence).evalCases;
    const fromReviewer = checkDraft(draft(), evidence).evalCases;

    expect(fromModel.map((c) => [c.fromItem, c.origin, c.earlier])).toEqual([
      [2, "model", undefined],
      [3, "model", earlier],
      [5, "reviewer", undefined],
    ]);
    expect(fromReviewer.find((c) => c.fromItem === 3)).toMatchObject({ origin: "reviewer", earlier });
    expect(fromModel[0]).not.toHaveProperty("earlier");
  });

  it("keeps the reviewer's own case for every bad item the model wrote no case for", () => {
    const { evalCases, check } = checkDraft(draft({ evalCases: [evalCase(5)] }), shopEvidence());
    const reviewer = templateEvalCases(shopEvidence());

    expect(evalCases).toEqual([
      reviewer.find((c) => c.fromItem === 2),
      expect.objectContaining({ fromItem: 5, origin: "model" }),
    ]);
    expect(evalCases[0]).toMatchObject({ origin: "reviewer", forbiddenStrings: ["within 90 days"] });
    expect(check.droppedCases).toBe(0);
  });

  it("keeps every passage the reviewer forbade in the model's case, whatever the model listed", () => {
    const evidence = shopEvidence({
      bad: [
        {
          ...RETURNS,
          comments: [
            ...RETURNS.comments,
            onResponse("Just bring the receipt", "Too casual.", { forbid: true }),
            onResponse("within 60 days", "Gone from the text.", { forbid: true, orphaned: true }),
          ],
        },
        HOURS,
        EBIKES,
      ],
    });

    const { evalCases } = checkDraft(
      draft({ evalCases: [evalCase(2, { forbiddenStrings: ["to the shop", "within 90 days"] })] }),
      evidence,
    );

    expect(evalCases[0]?.forbiddenStrings).toEqual(["within 90 days", "Just bring the receipt", "to the shop"]);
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

    expect(evalCases.filter((c) => c.origin === "model").map((c) => c.forbiddenStrings)).toEqual([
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

    expect(evalCases.find((c) => c.fromItem === 5)).toMatchObject({
      intent: templateEvalCases(shopEvidence())[1]?.intent,
      must: ["Says it is closed on Sundays."],
      mustNot: [],
    });
  });
});

describe("recheckInstructions", () => {
  it("drops a withdrawn passage from instructions saved before the model's strings were kept apart", () => {
    const legacy: ModelInstructions = {
      model: "claude-opus-5-5",
      writtenAt: NOW,
      instructions: [],
      evalCases: [
        {
          id: "case-002",
          fromItem: 2,
          tags: ["Wrong policy"],
          input: RETURNS.prompt,
          intent: "Says 30 days.",
          must: [],
          mustNot: [],
          // Saved merged: the reviewer's passage and a string of the model's own.
          forbiddenStrings: ["within 90 days", "Just bring the receipt"],
          origin: "model",
        },
      ],
      check: { droppedCitations: 0, droppedInstructions: 0, droppedForbidden: 0, droppedCases: 0 },
      evidenceHash: "old",
    };
    const unforbidden = { ...RETURNS, comments: RETURNS.comments.map(({ forbid: _forbid, ...c }) => c) };

    const again = recheckInstructions(legacy, shopEvidence({ bad: [unforbidden, HOURS, EBIKES] }));
    expect(again.evalCases.find((c) => c.fromItem === 2)?.forbiddenStrings).toEqual(["Just bring the receipt"]);
  });

  it("keeps a string the model proposed on its own after the reviewer withdraws the same one", async () => {
    const reply = {
      instructions: [],
      eval_cases: [
        { item: 2, intent: "Says 30 days.", must: [], must_not: [], forbidden_strings: ["within 90 days"] },
      ],
    };
    const written = await writeInstructions(shopEvidence(), scriptedClient(reply).client, { now: NOW });
    const unforbidden = { ...RETURNS, comments: RETURNS.comments.map(({ forbid: _forbid, ...c }) => c) };

    const again = recheckInstructions(written, shopEvidence({ bad: [unforbidden, HOURS, EBIKES] }));
    expect(again.evalCases.find((c) => c.fromItem === 2)?.forbiddenStrings).toEqual(["within 90 days"]);
  });

  it("replaces a cleared reviewer target with the no-target line, instead of keeping the old path", async () => {
    const reply = { instructions: [{ title: "T", change: "C", where: "x", items: [2] }], eval_cases: [] };
    const written = await writeInstructions(shopEvidence({ target: "prompts/support.md" }), scriptedClient(reply).client, {
      now: NOW,
    });
    expect(written.instructions[0]?.where).toBe("prompts/support.md");

    expect(recheckInstructions(written, shopEvidence()).instructions[0]?.where).toBe(
      "The reviewer did not say where this lives. Find the prompt or code that produced these answers.",
    );
  });

  it("keeps the worded where of a draft it checked before, instead of labelling it again", async () => {
    const reply = {
      instructions: [{ title: "T", change: "C", where: "prompts/support.md", items: [2] }],
      eval_cases: [],
    };
    const written = await writeInstructions(shopEvidence(), scriptedClient(reply).client, { now: NOW });
    const where = written.instructions[0]?.where;

    expect(where).toBe("The reviewer did not say where this lives. The model's guess, not checked: prompts/support.md");
    expect(recheckInstructions(written, shopEvidence()).instructions[0]?.where).toBe(where);
  });

  it("drops a passage the reviewer stopped forbidding after the model wrote, and keeps the model's own strings", async () => {
    const reply = {
      instructions: [],
      eval_cases: [
        {
          item: 2,
          intent: "The answer says returns are accepted for 30 days.",
          must: [],
          must_not: [],
          forbidden_strings: ["Just bring the receipt"],
        },
      ],
    };
    const written = await writeInstructions(shopEvidence(), scriptedClient(reply).client, { now: NOW });
    const forbiddenOf = (cases: { fromItem: number; forbiddenStrings: string[] }[]) =>
      cases.find((c) => c.fromItem === 2)?.forbiddenStrings;

    expect(forbiddenOf(savedCasesForExport(written.evalCases, shopEvidence()))).toEqual([
      "within 90 days",
      "Just bring the receipt",
    ]);

    const unforbidden = { ...RETURNS, comments: RETURNS.comments.map(({ forbid: _forbid, ...c }) => c) };
    const evidence = shopEvidence({ bad: [unforbidden, HOURS, EBIKES] });
    expect(forbiddenOf(recheckInstructions(written, evidence).evalCases)).toEqual(["Just bring the receipt"]);
  });

  /** What a model wrote against the shop evidence, as the review state keeps it. */
  function writtenFor(evidence: Evidence, value: DraftInstructions): ModelInstructions {
    const { instructions, evalCases, check } = checkDraft(value, evidence);
    return { model: "claude-opus-5-5", writtenAt: NOW, instructions, evalCases, check, evidenceHash: evidenceHash(evidence) };
  }

  const written = writtenFor(
    shopEvidence(),
    draft({
      instructions: [
        { title: "State the return window", change: "Add the 30-day window.", where: "x", items: [2, 5] },
        { title: "Sunday hours", change: "Say the shop is closed on Sundays.", where: "x", items: [5] },
      ],
      evalCases: [evalCase(2), evalCase(5, { forbiddenStrings: ["every day from 8 to 20"] })],
    }),
  );

  it("drops citations, instructions and cases of items that are no longer bad, and counts them", () => {
    // The reviewer then marked #5 good.
    const now = shopEvidence({
      patterns: [{ tag: "Wrong policy", fix: "State the 30-day return window.", count: 1, items: [2] }],
      bad: [RETURNS, EBIKES],
    });

    const { instructions, evalCases, check } = recheckInstructions(written, now);

    expect(instructions.map((i) => [i.title, i.items])).toEqual([["State the return window", [2]]]);
    expect(evalCases.map((c) => [c.fromItem, c.origin])).toEqual([[2, "model"]]);
    expect(evalCases.flatMap((c) => c.forbiddenStrings)).not.toContain("every day from 8 to 20");
    expect(check).toEqual({ droppedCitations: 2, droppedInstructions: 1, droppedForbidden: 0, droppedCases: 1 });
  });

  it("keeps nothing a model wrote once no item is bad", () => {
    const none = shopEvidence({ patterns: [], untagged: [], bad: [] });

    const { instructions, evalCases } = recheckInstructions(written, none);

    expect(instructions).toEqual([]);
    expect(evalCases).toEqual([]);
  });

  it("rebuilds the reviewer's own cases from the reviewer's current words", () => {
    const ebikes = { ...EBIKES, comments: [onResponse("motor firmware", "We do not touch firmware.", { forbid: true })] };
    const now = shopEvidence({ bad: [RETURNS, HOURS, ebikes] });

    const { evalCases } = recheckInstructions(written, now);

    expect(evalCases.find((c) => c.fromItem === 9)).toMatchObject({
      origin: "reviewer",
      forbiddenStrings: ["motor firmware"],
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
      evidenceHashVersion: 2,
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
        // The model proposed the reviewer's passage too, so it is saved as the model's own.
        expect.objectContaining({ id: "case-002", forbiddenStrings: ["within 90 days"], origin: "model" }),
        expect.objectContaining({ id: "case-005", origin: "reviewer" }),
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

  it("tells the model that a bad item can be a later turn of a chat whose earlier turns it is not sent", async () => {
    const { client, requests } = scriptedClient(goodReply);

    await writeInstructions(shopEvidence(), client, { now: NOW });

    const system = requests[0]?.system ?? "";
    expect(system).toContain("A bad item can be a later turn of a longer chat, and the turns before it are not sent.");
    expect(system).toContain("Do not guess what was said earlier");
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
    expect(payload.good_items).toEqual([{ n: 1, note: "Good: it names the valve type.", comments: [] }]);
  });

  it("sends only the reviewer's own words about good items, never their text", async () => {
    // The button says it sends the bad items with the reviewer's labels and comments.
    const good = goodItem(1, "My card is 4111 1111 1111 1111, can I pay by phone?", "Yes, call 0800 123 456.", {
      comments: [onResponse("call 0800 123 456", "Right number.", { suggestion: "Call us on 0800 123 456." })],
    });
    const { client, requests } = scriptedClient(goodReply);

    await writeInstructions(shopEvidence({ goodWithNotes: [good] }), client, { now: NOW });

    expect(payloadOf(requests[0]).good_items).toEqual([
      { n: 1, note: null, comments: [{ on: "response", body: "Right number.", suggestion: "Call us on 0800 123 456." }] },
    ]);
    expect(requests[0]?.user).not.toContain("4111");
    expect(requests[0]?.user).not.toContain("call 0800 123 456");
  });

  it("does not send the turns before a bad item: the button promises the bad items with the reviewer's labels and comments", async () => {
    // #3 is the second turn of a chat. The turn before it is not a bad item of this review.
    const evidence = shopEvidence({
      bad: [PUSHBACK],
      patterns: [{ tag: "Wrong policy", count: 1, items: [3] }],
      untagged: [],
      goodWithNotes: [],
    });
    const { client, requests } = scriptedClient({ instructions: [], eval_cases: [] });

    await writeInstructions(evidence, client, { now: NOW });

    const [sent] = payloadOf(requests[0]).bad_items as Record<string, unknown>[];
    expect(Object.keys(sent ?? {})).toEqual(["n", "tags", "prompt", "response", "note", "comments"]);
    expect(requests[0]?.user).toContain(PUSHBACK.prompt);
    expect(requests[0]?.user).not.toContain(RETURNS.prompt);
    expect(requests[0]?.user).not.toContain(RETURNS.response);
  });

  it("saves the cases without the earlier turns: chat text is not written again with every label", async () => {
    const evidence = shopEvidence({ bad: [RETURNS, PUSHBACK, HOURS] });
    const reply = {
      instructions: [],
      eval_cases: [{ item: 3, intent: "Give the real window.", must: [], must_not: [], forbidden_strings: [] }],
    };
    const { client } = scriptedClient(reply);

    const written = await writeInstructions(evidence, client, { now: NOW });

    expect(written.evalCases.map((c) => [c.fromItem, c.origin])).toEqual([
      [2, "reviewer"],
      [3, "model"],
      [5, "reviewer"],
    ]);
    for (const saved of written.evalCases) expect(saved).not.toHaveProperty("earlier");
    expect(JSON.stringify(written)).not.toContain(RETURNS.response);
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
