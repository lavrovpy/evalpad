import { describe, expect, it } from "vitest";

import type { ExportBundle } from "../../contracts/export";
import { bundleText, exportFileNames, fileSlug } from "./files";

const BUNDLE: ExportBundle = {
  app: "evalpad",
  version: 1,
  exportedAt: "2026-11-03T10:00:00.000Z",
  session: {
    name: "Larkspur support, October",
    format: "openai-messages",
    counts: { total: 1, reviewed: 0, good: 0, bad: 0, parked: 0, commented: 0 },
    order: "imported",
  },
  tags: [],
  items: [],
  instructions: [],
  evalCases: [],
};

describe("export file names", () => {
  it("lower-cases the session name and turns each run of other characters into one hyphen", () => {
    expect(fileSlug("Larkspur support, October")).toBe("larkspur-support-october");
    expect(fileSlug("Q3 / bot — replies!!")).toBe("q3-bot-replies");
  });

  it("leaves no hyphen at either end", () => {
    expect(fileSlug("  (draft) Support bot  ")).toBe("draft-support-bot");
  });

  it("keeps letters outside ASCII, so a name in another script still names the file", () => {
    expect(fileSlug("Відгуки бота")).toBe("відгуки-бота");
    expect(fileSlug("Café notes")).toBe("café-notes");
  });

  it("falls back to a fixed name when no letter or digit is left", () => {
    expect(fileSlug("!!! ???")).toBe("session");
    expect(fileSlug("")).toBe("session");
  });

  it("cuts a very long name without leaving a hyphen at the cut", () => {
    const slug = fileSlug("larkspur support replies ".repeat(10));
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.startsWith("larkspur-support-replies-larkspur")).toBe(true);
    expect(slug.endsWith("-")).toBe(false);
  });

  it("names the Markdown after the review and the JSON after the labels", () => {
    expect(exportFileNames("Larkspur support, October")).toEqual({
      markdown: "larkspur-support-october-review.md",
      json: "larkspur-support-october-labels.json",
    });
  });
});

describe("the JSON export as text", () => {
  it("is the bundle, indented by two spaces", () => {
    const text = bundleText(BUNDLE) ?? "";

    expect(JSON.parse(text)).toEqual(BUNDLE);
    expect(text.startsWith('{\n  "app": "evalpad",\n  "version": 1,\n')).toBe(true);
  });

  it("is no text, and no throw, when the bundle does not fit in one string", () => {
    // The engine throws this past about half a gigabyte of JSON. A field that throws the same
    // error stands in for a bundle that large.
    const tooLong = {
      toJSON: () => {
        throw new RangeError("Invalid string length");
      },
    };

    expect(bundleText({ ...BUNDLE, exportedAt: tooLong as unknown as string })).toBeUndefined();
  });
});
