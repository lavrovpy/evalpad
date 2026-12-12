import { describe, expect, it } from "vitest";

import { exportFileNames, fileSlug } from "./files";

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
