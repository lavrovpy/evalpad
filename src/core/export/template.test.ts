import { describe, expect, it } from "vitest";

import type { Evidence, EvidenceItem, FailurePattern } from "../../contracts/export";
import {
  badItem,
  EBIKES,
  HOURS,
  onResponse,
  PUSHBACK,
  RETURNS,
  shopEvidence,
} from "../../../tests/fixtures/export/shop";
import { templateEvalCases, templateInstructions } from "./template";

/** Evidence with only the given bad items; patterns are listed by hand where a test needs them. */
function evidenceWith(bad: EvidenceItem[], patterns: FailurePattern[] = []): Evidence {
  return shopEvidence({
    bad,
    patterns,
    untagged: bad.filter((b) => b.tags.length === 0).map((b) => b.n),
    goodWithNotes: [],
  });
}

describe("templateInstructions", () => {
  it("writes one instruction per failure pattern in order, then one for untagged failures", () => {
    const instructions = templateInstructions(shopEvidence());

    expect(instructions.map((i) => [i.title, i.items, i.origin])).toEqual([
      ["Wrong policy", [2, 5], "reviewer"],
      ["Made-up hours", [5], "reviewer"],
      ["Untagged failures", [9], "reviewer"],
    ]);
  });

  it("uses the reviewer's fix for the tag as the change", () => {
    const [policy] = templateInstructions(shopEvidence());

    expect(policy?.change).toBe("State the 30-day return window from the policy page.");
  });

  it("without a fix, gives the reviewer's words for what they are: what is wrong, what a good answer does, example wording", () => {
    const items = [
      badItem(3, "q3", "r3", {
        tags: ["Too long"],
        note: "Answer in two sentences.",
        comments: [onResponse("r3", "Rambles.", { suggestion: "Keep it short." })],
      }),
      badItem(4, "q4", "r4", {
        tags: ["Too long"],
        note: "Answer in two sentences.",
        comments: [onResponse("r4", "Lists every model.", { suggestion: "Name one model." })],
      }),
      badItem(7, "q7", "r7", { tags: ["Too long"], note: "Skip the history of the brand." }),
    ];
    const evidence = evidenceWith(items, [{ tag: "Too long", count: 3, items: [3, 4, 7] }]);

    const [tooLong] = templateInstructions(evidence);

    expect(tooLong?.change).toBe(
      "What is wrong, in the reviewer's words: “Rambles.” and “Lists every model.” What a good answer would do: “Answer in two sentences.” and “Skip the history of the brand.” Wording the reviewer suggested for single answers, not text to add to the prompt: “Keep it short.” (an example of acceptable wording, not the only one) and “Name one model.” (an example of acceptable wording, not the only one)",
    );
  });

  it("quotes at most three of each kind and says how many more are in the evidence", () => {
    const items = [1, 2, 3, 4, 5].map((n) =>
      badItem(n, `q${n}`, `r${n}`, {
        tags: ["Too long"],
        comments: [onResponse(`r${n}`, `Wrong ${n}.`, { suggestion: `Right ${n}.` })],
      }),
    );
    const evidence = evidenceWith(items, [{ tag: "Too long", count: 5, items: [1, 2, 3, 4, 5] }]);

    expect(templateInstructions(evidence)[0]?.change).toBe(
      "What is wrong, in the reviewer's words: “Wrong 1.”, “Wrong 2.”, “Wrong 3.”, and 2 more in the evidence. Wording the reviewer suggested for single answers, not text to add to the prompt: “Right 1.” (an example of acceptable wording, not the only one), “Right 2.” (an example of acceptable wording, not the only one), “Right 3.” (an example of acceptable wording, not the only one), and 2 more in the evidence.",
    );
  });

  it("without a fix or any words on the items, says so and asks to read the evidence first", () => {
    const evidence = evidenceWith([badItem(3, "q", "r", { tags: ["Made-up hours"] })], [
      { tag: "Made-up hours", count: 1, items: [3] },
    ]);

    expect(templateInstructions(evidence)[0]?.change).toBe(
      "The reviewer tagged these items “Made-up hours” and wrote no fix. Read their evidence before changing anything.",
    );
  });

  it("asks for what the reviewer wrote on untagged items too", () => {
    const evidence = evidenceWith([
      badItem(9, "q", "r", { note: "Say the workshop does not touch motor firmware." }),
    ]);

    expect(templateInstructions(evidence)).toEqual([
      {
        title: "Untagged failures",
        change: "What a good answer would do: “Say the workshop does not touch motor firmware.”",
        where: expect.any(String),
        items: [9],
        origin: "reviewer",
      },
    ]);
  });

  it("says when untagged items carry no words at all", () => {
    expect(templateInstructions(evidenceWith([EBIKES]))[0]?.change).toBe(
      "The reviewer marked these items bad without a tag and wrote no fix. Read their evidence before changing anything.",
    );
  });

  it("points at the reviewer's target, or says that the location was not given", () => {
    const withTarget = templateInstructions(shopEvidence({ target: "prompts/support.md" }));
    const without = templateInstructions(shopEvidence());

    expect(withTarget.map((i) => i.where)).toEqual(Array(3).fill("prompts/support.md"));
    expect(without[0]?.where).toBe(
      "The reviewer did not say where this lives. Find the prompt or code that produced these answers.",
    );
  });

  it("writes nothing when no item is bad", () => {
    expect(templateInstructions(evidenceWith([]))).toEqual([]);
  });
});

describe("templateEvalCases", () => {
  it("proposes one case per bad item with the prompt verbatim as the input", () => {
    const cases = templateEvalCases(shopEvidence());

    expect(cases.map((c) => [c.id, c.fromItem, c.input, c.origin])).toEqual([
      ["case-002", 2, RETURNS.prompt, "reviewer"],
      ["case-005", 5, HOURS.prompt, "reviewer"],
    ]);
    expect(cases[0]).toMatchObject({
      tags: ["Wrong policy"],
      system: "You answer customer questions for Larkspur Cycles.",
    });
    expect(cases[1]).not.toHaveProperty("system");
  });

  it("carries the turns that come before the input, so a later turn of a chat can be replayed", () => {
    const cases = templateEvalCases(evidenceWith([RETURNS, PUSHBACK]));

    expect(cases.map((c) => [c.fromItem, c.input, c.earlier])).toEqual([
      [2, RETURNS.prompt, undefined],
      [3, PUSHBACK.prompt, [{ prompt: RETURNS.prompt, response: RETURNS.response }]],
    ]);
    expect(cases[0]).not.toHaveProperty("earlier");
  });

  it("states the reviewer's note as the intent", () => {
    expect(templateEvalCases(shopEvidence())[0]?.intent).toBe(
      "Say that returns are accepted for 30 days, and offer store credit after that.",
    );
  });

  it("without a note, states the fix of the item's first tag that has one, so the case tests the change the instruction asks for", () => {
    const hours = templateEvalCases(shopEvidence())[1];

    expect(hours?.intent).toBe("State the 30-day return window from the policy page.");
    // The suggested wording stays an example under "must"; it is not the intent as well.
    expect(hours?.must).toEqual([
      "Says something to the effect of “We are closed on Sundays; Saturday hours are 9 to 17.” (an example of acceptable wording, not the only one).",
    ]);
  });

  it("with a comment and no note, fix or tag, points the judge at what the reviewer said is wrong", () => {
    const item = badItem(3, "Do you sell tubeless tape?", "No, we only sell tubes.", {
      comments: [onResponse("we only sell tubes", "We do sell tape.", { suggestion: "Yes, in 21 and 25 mm." })],
    });

    expect(templateEvalCases(evidenceWith([item]))[0]?.intent).toBe(
      "A good answer avoids what the reviewer said is wrong in this response.",
    );
  });

  it("falls back to the fix of the item's first tag that has one, then to the tag names", () => {
    const patterns: FailurePattern[] = [
      { tag: "Made-up hours", count: 2, items: [3, 4] },
      { tag: "Wrong policy", fix: "Quote the policy page.", count: 1, items: [3] },
    ];
    const evidence = evidenceWith(
      [
        badItem(3, "q3", "r3", { tags: ["Made-up hours", "Wrong policy"] }),
        badItem(4, "q4", "r4", { tags: ["Made-up hours"] }),
      ],
      patterns,
    );

    expect(templateEvalCases(evidence).map((c) => c.intent)).toEqual([
      "Quote the policy page.",
      "A good answer avoids the failure the reviewer tagged here: “Made-up hours”.",
    ]);
  });

  it("proposes no case for a bad item the reviewer gave no reason for: a judge would have nothing to check", () => {
    expect(templateEvalCases(evidenceWith([EBIKES]))).toEqual([]);
  });

  it("lists suggestions as must lines worded as examples", () => {
    const item = badItem(3, "Do you sell tubeless tape?", "No, we only sell tubes.", {
      comments: [
        onResponse("No, we only sell tubes.", "We sell tape.", { suggestion: "Yes, in 21, 25 and 30 mm." }),
        onResponse("we only sell tubes", "We sell tape.", { suggestion: "Yes, in 21, 25 and 30 mm." }),
      ],
    });

    expect(templateEvalCases(evidenceWith([item]))[0]?.must).toEqual([
      "Says something to the effect of “Yes, in 21, 25 and 30 mm.” (an example of acceptable wording, not the only one).",
    ]);
  });

  it("turns what the reviewer said is wrong into must-not lines that name the flagged passage", () => {
    // A bare body ("We sell tape in three widths.") under "must not" would tell a judge to
    // fail the correct answer, so each line says what not to repeat.
    const item = badItem(3, "Do you sell tubeless tape?", "No, we only sell tubes. Try the Fernway site.", {
      comments: [
        { field: "prompt", quote: "tubeless", body: "The customer means tape for tubeless rims." },
        onResponse("No, we only sell tubes.", "We sell tape in three widths."),
        onResponse("Try the Fernway site.", "Never send customers to a competitor."),
        onResponse("No, we only sell tubes.", "We sell tape in three widths."),
        onResponse("Try", "   "),
      ],
    });

    expect(templateEvalCases(evidenceWith([item]))[0]?.mustNot).toEqual([
      "Miss what the reviewer pointed out about “tubeless” in the prompt: “The customer means tape for tubeless rims.”",
      "Repeat the problem the reviewer found in the passage “No, we only sell tubes.”: “We sell tape in three widths.”",
      "Repeat the problem the reviewer found in the passage “Try the Fernway site.”: “Never send customers to a competitor.”",
    ]);
  });

  it("forbids the exact passages the reviewer flagged in the response, skipping orphaned ones", () => {
    const item = badItem(3, "Is the shop open late?", "Sure, open till midnight. Open till midnight!", {
      comments: [
        onResponse("open till midnight", "Made up.", { forbid: true }),
        onResponse("open till midnight", "Made up, again.", { forbid: true }),
        onResponse("till 2 am", "Gone from the text.", { forbid: true, orphaned: true }),
        onResponse("Sure", "Too casual."),
        { field: "prompt", quote: "late", body: "Vague.", forbid: true },
      ],
    });

    expect(templateEvalCases(evidenceWith([item]))[0]?.forbiddenStrings).toEqual([
      "open till midnight",
    ]);
  });
});
