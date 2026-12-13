import { describe, expect, it } from "vitest";

import { headOf, tailOf } from "./text";

describe("headOf and tailOf", () => {
  it("cut where asked when no emoji is split", () => {
    expect(headOf("abcdef", 3)).toBe("abc");
    expect(tailOf("abcdef", 3)).toBe("def");
    expect(headOf("ab", 3)).toBe("ab");
  });

  it("leave out an emoji the cut would split instead of sending half of it", () => {
    // "😀" is two UTF-16 code units.
    expect(headOf("ab😀", 3)).toBe("ab");
    expect(tailOf("😀cd", 3)).toBe("cd");
  });
});
