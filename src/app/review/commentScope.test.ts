import { describe, expect, it } from "vitest";

import { canForbid } from "./commentScope";

const response = "Our return window is 14 days from delivery.";

describe("canForbid", () => {
  it("allows a passage of the response to be a string a good answer must never contain", () => {
    expect(canForbid("response", 21, 28, response)).toBe(true);
  });

  it("never allows it for the prompt", () => {
    expect(canForbid("prompt", 0, 5, response)).toBe(false);
  });

  it("never allows it for the whole response, which no other answer would repeat exactly", () => {
    expect(canForbid("response", 0, response.length, response)).toBe(false);
  });
});
