import { describe, expect, it } from "vitest";

import { hashText } from "./hash";

describe("hashText", () => {
  it("gives the same id for the same text and a different one for different text", () => {
    expect(hashText("how do I reverse a list?")).toBe(hashText("how do I reverse a list?"));
    expect(hashText("how do I reverse a list?")).not.toBe(hashText("how do I reverse a list!"));
  });

  it("is 11 characters of base 36, so ids line up in a list", () => {
    for (const text of ["", "a", "ü".repeat(5000), "日本語のテキスト"]) {
      expect(hashText(text)).toMatch(/^[0-9a-z]{11}$/);
    }
  });
});
