import { describe, expect, it } from "vitest";

import { SCORING_KIND } from "../../contracts/scoring";
import { createSession, suggestName } from "../session/create";
import { parseInput } from "./index";
import { scoringRoundParser as parser } from "./scoringRound";

const ROUND = {
  kind: SCORING_KIND,
  round: "2026-12-20-r1",
  scale: { min: 1, max: 4, labels: { "1": "not me", "2": "off", "3": "close", "4": "me" } },
  instructions: "Would you write this sentence, in this context?",
  items: [
    { id: "s1", text: "Short answer: no.", context: "Replying to a teammate", hypothesis: "leads with the verdict" },
    { id: "s2", text: "I reckon it might perhaps work.", hypothesis: "hedges a lot", weight: 0.4 },
  ],
};

const text = (value: unknown) => JSON.stringify(value);

describe("scoringRoundParser.detect", () => {
  it("is certain of a round and of a scores file, wherever the kind sits", () => {
    expect(parser.detect(text(ROUND))).toBe(1);
    const kindLast = `{"round":"r","items":[],"kind":"${SCORING_KIND}"}`;
    expect(parser.detect(kindLast)).toBe(1);
    expect(parser.detect(`{"kind":"evalpad.scores/v1","scores":[]}`)).toBe(1);
  });

  it("leaves other JSON and text to the other parsers", () => {
    expect(parser.detect(`{"messages":[{"role":"user","content":"hi"}]}`)).toBe(0);
    expect(parser.detect(`User: ${SCORING_KIND}`)).toBe(0);
  });
});

describe("scoringRoundParser.parse", () => {
  it("reads the round, the scale and each item's id, sentence and context", () => {
    const result = parser.parse(text(ROUND));
    expect(result.format).toBe("scoring-round");
    expect(result.warnings).toEqual([]);
    expect(result.scoring).toEqual({
      round: "2026-12-20-r1",
      scale: { min: 1, max: 4, labels: { "1": "not me", "2": "off", "3": "close", "4": "me" } },
      instructions: "Would you write this sentence, in this context?",
    });
    expect(result.items).toEqual([
      { prompt: "Replying to a teammate", response: "Short answer: no.", sourceId: "s1" },
      { prompt: "", response: "I reckon it might perhaps work.", sourceId: "s2" },
    ]);
  });

  it("keeps none of an item's other fields, so the guess it tests cannot be shown", () => {
    const result = parser.parse(text(ROUND));
    const kept = text(result);
    expect(kept).not.toContain("hypothesis");
    expect(kept).not.toContain("leads with the verdict");
    expect(kept).not.toContain("hedges a lot");
    expect(kept).not.toContain("weight");

    const session = createSession({ id: "x", name: "n", now: "2026-12-20T00:00:00.000Z", result });
    expect(text(session)).not.toContain("hedges a lot");
  });

  it("takes 1 to 4 with no labels when the round names no scale", () => {
    const { scale: _scale, ...noScale } = ROUND;
    expect(parser.parse(text(noScale)).scoring?.scale).toEqual({ min: 1, max: 4, labels: {} });
  });

  it("drops labels outside the scale or that are not text", () => {
    const round = { ...ROUND, scale: { min: 1, max: 3, labels: { "1": "no", "3": 3, "4": "out", "2": " " } } };
    expect(parser.parse(text(round)).scoring?.scale).toEqual({ min: 1, max: 3, labels: { "1": "no" } });
  });

  it.each([
    [{ min: 0, max: 4 }],
    [{ min: 1, max: 10 }],
    [{ min: 3, max: 3 }],
    [{ min: 1.5, max: 4 }],
    ["1-4"],
  ])("refuses a scale that the digit keys cannot score: %j", (scale) => {
    const result = parser.parse(text({ ...ROUND, scale }));
    expect(result.items).toEqual([]);
    expect(result.warnings[0]?.message).toContain("scale");
  });

  it("skips items with no id or no text, and items that repeat an id, and says how many", () => {
    const round = {
      ...ROUND,
      items: [
        { id: "a", text: "One." },
        { id: "b", text: "  " },
        { text: "No id." },
        { id: 7, text: "A number id." },
        "just a string",
        { id: "a", text: "Same id again." },
      ],
    };
    const result = parser.parse(text(round));
    expect(result.items.map((i) => i.sourceId)).toEqual(["a"]);
    expect(result.warnings.map((w) => w.message)).toEqual([
      "4 items had no id or no text and were skipped.",
      "1 item repeated an earlier item's id and was skipped.",
    ]);
  });

  it.each([
    ["not JSON", "{ round", "not valid JSON"],
    ["another kind", text({ ...ROUND, kind: "evalpad.scoring/v2" }), `"kind": "${SCORING_KIND}"`],
    ["no round name", text({ ...ROUND, round: " " }), "no \"round\" name"],
    ["no items", text({ ...ROUND, items: undefined }), "no \"items\" list"],
    ["a scores file", text({ kind: "evalpad.scores/v1", round: "r", scores: [] }), "Import the round"],
  ])("refuses %s with a sentence that says why", (_name, input, why) => {
    const result = parser.parse(input);
    expect(result.items).toEqual([]);
    expect(result.warnings[0]?.message).toContain(why);
  });
});

describe("a round through parseInput", () => {
  it("is picked over the OpenAI-style parser and named after the round", () => {
    const outcome = parseInput(text(ROUND), "round.json");
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.parserLabel).toBe("evalpad scoring round (JSON)");
    expect(suggestName(outcome.result, "round.json")).toBe("Scoring round 2026-12-20-r1");
  });

  it("says why a broken round was refused", () => {
    const outcome = parseInput(text({ ...ROUND, scale: { min: 0, max: 4 } }));
    expect(outcome).toMatchObject({ ok: false, reason: "unrecognized" });
    if (outcome.ok) return;
    expect(outcome.hint).toContain("scale");
  });

  it("keeps the round on the session's corpus", () => {
    const outcome = parseInput(text(ROUND));
    if (!outcome.ok) throw new Error(outcome.hint);
    const session = createSession({ id: "x", name: "n", now: "2026-12-20T00:00:00.000Z", result: outcome.result });
    expect(session.corpus.scoring?.round).toBe("2026-12-20-r1");
    expect(session.meta.format).toBe("scoring-round");
    expect(session.corpus.items.map((i) => i.sourceId)).toEqual(["s1", "s2"]);
  });
});
