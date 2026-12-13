import { describe, expect, it } from "vitest";

import { hrefFor, parseRoute } from "./route";

describe("routes", () => {
  it("reads the three screens from the hash", () => {
    expect(parseRoute("")).toEqual({ screen: "home" });
    expect(parseRoute("#/")).toEqual({ screen: "home" });
    expect(parseRoute("#/s/abc")).toEqual({ screen: "review", sessionId: "abc" });
    expect(parseRoute("#/s/abc/export")).toEqual({ screen: "export", sessionId: "abc" });
  });

  it("sends anything it does not know to the home screen", () => {
    expect(parseRoute("#/settings")).toEqual({ screen: "home" });
    expect(parseRoute("#/s")).toEqual({ screen: "home" });
  });

  it("sends a link with a broken escape to the home screen instead of throwing", () => {
    expect(parseRoute("#/s/%E0%A4%A")).toEqual({ screen: "home" });
  });

  it("writes a hash that reads back to the same route", () => {
    for (const route of [
      { screen: "home" } as const,
      { screen: "review", sessionId: "a b/c" } as const,
      { screen: "export", sessionId: "x1" } as const,
    ]) {
      expect(parseRoute(hrefFor(route))).toEqual(route);
    }
  });
});
