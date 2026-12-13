import { describe, expect, it } from "vitest";

import type { DraftCheck } from "../../contracts/llm";
import { checkLines, itemRefs, recheckLine, recipientOf, sizeLine } from "./wording";

const CHECKED =
  "The app checked every citation against your review, and every forbidden string against its item's response.";

const check = (c: Partial<DraftCheck>): DraftCheck => ({
  droppedCitations: 0,
  droppedInstructions: 0,
  droppedForbidden: 0,
  droppedCases: 0,
  ...c,
});

describe("item references", () => {
  it("cites items the way the export does", () => {
    expect(itemRefs([3, 12])).toBe("#3, #12");
    expect(itemRefs([7])).toBe("#7");
  });
});

describe("size line", () => {
  it("gives characters and a token estimate of a quarter of them, rounded", () => {
    expect(sizeLine(12480)).toBe("12,480 characters · about 3,120 tokens (estimate)");
    expect(sizeLine(10)).toBe("10 characters · about 3 tokens (estimate)");
  });

  it("uses the singular for one token", () => {
    expect(sizeLine(4)).toBe("4 characters · about 1 token (estimate)");
  });
});

describe("what the app checked in a model's draft", () => {
  it("says everything matched when nothing was removed", () => {
    expect(checkLines(check({}))).toEqual([CHECKED, "All of them matched."]);
  });

  it("counts each kind of removal, leaving out the kinds with none", () => {
    expect(
      checkLines(check({ droppedCitations: 2, droppedInstructions: 1, droppedForbidden: 3, droppedCases: 1 })),
    ).toEqual([
      CHECKED,
      "Removed because they did not pass the check: 2 citations, 1 instruction, 3 forbidden strings and 1 eval case.",
    ]);
    expect(checkLines(check({ droppedForbidden: 2 }))).toEqual([
      CHECKED,
      "Removed because they did not pass the check: 2 forbidden strings.",
    ]);
  });

  it("speaks of one removal in the singular", () => {
    expect(checkLines(check({ droppedCitations: 1 }))).toEqual([
      CHECKED,
      "Removed because it did not pass the check: 1 citation.",
    ]);
  });
});

describe("who a model call goes to", () => {
  it("names Anthropic for an Anthropic key", () => {
    expect(recipientOf({ kind: "anthropic", apiKey: "k", model: "claude-opus-5-5" })).toBe("Anthropic");
  });

  it("names the host of an OpenAI-compatible endpoint", () => {
    expect(
      recipientOf({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "https://api.example.com/v1" }),
    ).toBe("api.example.com");
    expect(
      recipientOf({ kind: "openai-compatible", apiKey: "", model: "m", baseUrl: "http://localhost:11434/v1" }),
    ).toBe("localhost:11434");
  });

  it("falls back to the settings when the endpoint is not a URL", () => {
    expect(recipientOf({ kind: "openai-compatible", apiKey: "k", model: "m" })).toBe(
      "the endpoint in your settings",
    );
    expect(recipientOf({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "not a url" })).toBe(
      "the endpoint in your settings",
    );
  });
});

describe("recheckLine", () => {
  it("says what the check against changed labels removed, or that it removed nothing", () => {
    const none = { droppedCitations: 0, droppedInstructions: 0, droppedForbidden: 0, droppedCases: 0 };
    expect(recheckLine(none)).toBe("nothing more was removed.");
    expect(recheckLine({ ...none, droppedCitations: 1, droppedCases: 2 })).toBe(
      "it removed 1 citation and 2 eval cases.",
    );
  });
});
