import { describe, expect, it } from "vitest";

import { clipPreview, formatBytes, formatDay, formatWords, plural, providerName } from "./format";

describe("formatBytes", () => {
  it("counts small sizes in bytes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(812)).toBe("812 B");
  });

  it("keeps one decimal below ten units and drops it above", () => {
    expect(formatBytes(4_230)).toBe("4.2 KB");
    expect(formatBytes(245_100)).toBe("245 KB");
    expect(formatBytes(1_350_000)).toBe("1.4 MB");
    expect(formatBytes(48_900_000)).toBe("49 MB");
  });

  it("never shows a trailing .0", () => {
    expect(formatBytes(2_000)).toBe("2 KB");
  });

  it("moves to the next unit instead of showing 1000 of the smaller one", () => {
    expect(formatBytes(999_800)).toBe("1 MB");
  });
});

describe("providerName", () => {
  it("names Anthropic", () => {
    expect(providerName({ kind: "anthropic", apiKey: "k", model: "claude-opus-5-5" })).toBe("Anthropic");
  });

  it("names an OpenAI-compatible endpoint by the host of its base URL", () => {
    expect(
      providerName({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "https://api.openai.com/v1" }),
    ).toBe("api.openai.com");
    expect(
      providerName({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "http://localhost:11434/v1/" }),
    ).toBe("localhost:11434");
  });

  it("falls back to a plain phrase when the base URL is missing or not a URL", () => {
    expect(providerName({ kind: "openai-compatible", apiKey: "k", model: "m" })).toBe("your endpoint");
    expect(providerName({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "not a url" })).toBe(
      "your endpoint",
    );
  });
});

describe("clipPreview", () => {
  it("returns a short text as it is, without its outer whitespace", () => {
    expect(clipPreview("  How do I true a wheel?\n")).toBe("How do I true a wheel?");
  });

  it("keeps the first two lines and marks the cut", () => {
    expect(clipPreview("Line one\nLine two\nLine three")).toBe("Line one\nLine two …");
  });

  it("counts only lines with text, so a blank line does not use up the preview", () => {
    expect(clipPreview("Hi,\n\nmy order has not arrived.\nIt was due Monday.")).toBe(
      "Hi,\nmy order has not arrived. …",
    );
  });

  it("cuts a long line at the character limit", () => {
    const long = "a".repeat(500);
    const clipped = clipPreview(long, 2, 240);
    expect(clipped).toBe(`${"a".repeat(240)} …`);
  });

  it("does not split a surrogate pair at the cut", () => {
    const text = `${"a".repeat(9)}😀bbb`;
    expect(clipPreview(text, 2, 10)).toBe(`${"a".repeat(9)} …`);
  });
});

describe("formatWords", () => {
  it("names a parsed format by its parser's label", () => {
    expect(formatWords("claude-code-jsonl")).toBe("Claude Code session (JSONL)");
    expect(formatWords("csv")).toBe("CSV with prompt and response columns");
  });

  it("names a model-marked session after the model that marked it", () => {
    expect(formatWords("model-marked", "claude-opus-5-5")).toBe("free text, marked by claude-opus-5-5");
    expect(formatWords("model-marked")).toBe("free text, marked by a model");
  });
});

describe("formatDay", () => {
  it("writes the day of a timestamp with a short month", () => {
    expect(formatDay("2026-12-12T12:00:00.000Z", "en-GB")).toBe("12 Dec 2026");
  });

  it("writes nothing for a value that is not a date", () => {
    expect(formatDay("yesterday", "en-GB")).toBe("");
  });
});

describe("plural", () => {
  it("picks the word for the count", () => {
    expect(plural(1, "item", "items")).toBe("1 item");
    expect(plural(0, "item", "items")).toBe("0 items");
    expect(plural(24, "item", "items")).toBe("24 items");
  });
});
