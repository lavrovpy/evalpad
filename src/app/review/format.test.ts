import { describe, expect, it } from "vitest";

import { clipText, formatDate, oneLine, providerName } from "./format";

describe("oneLine", () => {
  it("folds line breaks and runs of spaces into one space", () => {
    expect(oneLine("  how do I\n\n reverse\ta list  ", 80)).toBe("how do I reverse a list");
  });

  it("cuts at the limit and marks the cut", () => {
    expect(oneLine("abcdefghij", 6)).toBe("abcde…");
    expect(oneLine("abcdef", 6)).toBe("abcdef");
  });

  it("reads only the head of a very long text", () => {
    const long = "word ".repeat(100_000);
    expect(oneLine(long, 20)).toBe("word word word word…");
  });
});

describe("clipText", () => {
  it("leaves a short text whole", () => {
    expect(clipText("short", 600)).toEqual({ text: "short", clipped: false });
  });

  it("cuts a long text at the limit and says so", () => {
    expect(clipText("x".repeat(601), 600)).toEqual({ text: "x".repeat(600), clipped: true });
  });
});

describe("formatDate", () => {
  it("shows the calendar date of an ISO 8601 time", () => {
    expect(formatDate("2026-03-14T09:30:00Z")).toBe("2026-03-14");
  });

  it("shows nothing for a value that is not an ISO 8601 date", () => {
    expect(formatDate("yesterday")).toBeNull();
    expect(formatDate(undefined)).toBeNull();
  });
});

describe("providerName", () => {
  it("names Anthropic for an Anthropic key", () => {
    expect(providerName({ kind: "anthropic", apiKey: "k", model: "claude-opus-5-5" })).toBe("Anthropic");
  });

  it("names the host of an OpenAI-compatible endpoint", () => {
    expect(
      providerName({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "https://api.example.com/v1" }),
    ).toBe("api.example.com");
  });

  it("falls back to a plain description when the endpoint is not a URL", () => {
    expect(providerName({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "not a url" })).toBe(
      "your OpenAI-compatible endpoint",
    );
  });
});
