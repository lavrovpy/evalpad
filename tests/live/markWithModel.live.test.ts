// Spends one real model call: reads a free-form paste and checks that every item the app
// accepts is verbatim text of the paste. Runs only through `pnpm test:live`.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { markWithModel } from "../../src/core/assist/markWithModel";
import { createClient } from "../../src/core/llm/client";

const baseUrl = process.env.LIVE_BASE_URL;
const apiKey = process.env.LIVE_API_KEY;
const model = process.env.LIVE_MODEL;

const fixture = readFileSync(new URL("../fixtures/assist/freeform.txt", import.meta.url), "utf8");

// Chat-app buttons the fixture puts between turns. Neither is part of any prompt or response.
const INTERFACE_WORDS = ["Copy    Share", "Regenerate"];

describe.skipIf(!baseUrl || !apiKey || !model)("markWithModel against a real model", () => {
  it("finds the exchanges in a free-form paste and keeps only verbatim text", async () => {
    if (!baseUrl || !apiKey || !model) throw new Error("LIVE_BASE_URL, LIVE_API_KEY and LIVE_MODEL are required");
    const client = createClient({ kind: "openai-compatible", apiKey, model, baseUrl });

    const { result, refusals, calls } = await markWithModel(fixture, client);

    console.info(`items: ${String(result.items.length)}, refusals: ${String(refusals.length)}, calls: ${String(calls)}`);
    expect(result.items.length).toBeGreaterThanOrEqual(3);
    for (const item of result.items) {
      expect(fixture).toContain(item.prompt);
      expect(fixture).toContain(item.response);
      for (const word of INTERFACE_WORDS) {
        expect(item.prompt).not.toContain(word);
        expect(item.response).not.toContain(word);
      }
    }
  });
});
