import { describe, expect, it } from "vitest";

import { copyText, type CopyEnv } from "./clipboard";

function recorder(options: { api?: "works" | "rejects" | "missing"; fallback?: "works" | "fails" | "throws" }) {
  const calls = { api: [] as string[], fallback: [] as string[] };
  const env: CopyEnv = {
    ...(options.api === "missing"
      ? {}
      : {
          writeText: (text: string) => {
            calls.api.push(text);
            return options.api === "rejects"
              ? Promise.reject(new DOMException("Document is not focused.", "NotAllowedError"))
              : Promise.resolve();
          },
        }),
    execCopy: (text: string) => {
      calls.fallback.push(text);
      if (options.fallback === "throws") throw new Error("execCommand is not supported");
      return options.fallback !== "fails";
    },
  };
  return { env, calls };
}

describe("copyText", () => {
  it("copies through the clipboard API and touches nothing else when that works", async () => {
    const { env, calls } = recorder({ api: "works" });
    expect(await copyText("# Review of Larkspur", env)).toBe(true);
    expect(calls.api).toEqual(["# Review of Larkspur"]);
    expect(calls.fallback).toEqual([]);
  });

  it("falls back to a selection copy when the page has no clipboard API", async () => {
    const { env, calls } = recorder({ api: "missing", fallback: "works" });
    expect(await copyText("# Review of Larkspur", env)).toBe(true);
    expect(calls.fallback).toEqual(["# Review of Larkspur"]);
  });

  it("falls back to a selection copy when the clipboard API refuses", async () => {
    const { env, calls } = recorder({ api: "rejects", fallback: "works" });
    expect(await copyText("# Review of Larkspur", env)).toBe(true);
    expect(calls.api).toEqual(["# Review of Larkspur"]);
    expect(calls.fallback).toEqual(["# Review of Larkspur"]);
  });

  it("reports a failure when the fallback copies nothing", async () => {
    const { env } = recorder({ api: "rejects", fallback: "fails" });
    expect(await copyText("# Review of Larkspur", env)).toBe(false);
  });

  it("reports a failure when the fallback throws", async () => {
    const { env } = recorder({ api: "missing", fallback: "throws" });
    expect(await copyText("# Review of Larkspur", env)).toBe(false);
  });
});
