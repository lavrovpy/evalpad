// The built-in scoring round goes through the app's own parser, like an imported one.

import { describe, expect, it } from "vitest";

import { parseInput } from "../core/parse/index";
import { SCORING_SAMPLE_FILE_NAME, scoringSampleText } from "./index";

describe("the scoring sample", () => {
  it("parses as a 1 to 4 round with labels, instructions and every item", () => {
    const outcome = parseInput(scoringSampleText, SCORING_SAMPLE_FILE_NAME);
    if (!outcome.ok) throw new Error(outcome.hint);
    expect(outcome.result.warnings).toEqual([]);
    expect(outcome.result.scoring).toMatchObject({ round: "sample-r1", scale: { min: 1, max: 4 } });
    expect(Object.keys(outcome.result.scoring?.scale.labels ?? {})).toEqual(["1", "2", "3", "4"]);
    expect(outcome.result.scoring?.instructions).toBeTruthy();
    expect(outcome.result.items).toHaveLength(8);
  });

  it("carries a hypothesis on every item, as a real round does, and none survives the parse", () => {
    const raw = JSON.parse(scoringSampleText) as { items: { hypothesis?: string }[] };
    expect(raw.items.every((item) => typeof item.hypothesis === "string")).toBe(true);

    const outcome = parseInput(scoringSampleText, SCORING_SAMPLE_FILE_NAME);
    if (!outcome.ok) throw new Error(outcome.hint);
    const kept = JSON.stringify(outcome.result);
    for (const item of raw.items) expect(kept).not.toContain(item.hypothesis);
  });
});
