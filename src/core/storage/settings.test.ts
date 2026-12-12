import { describe, expect, it } from "vitest";
import type { ProviderConfig } from "../../contracts/llm";
import { clearProvider, loadProvider, saveProvider } from "./settings";

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

const KEY = "evalpad:provider";

describe("provider settings", () => {
  it("round-trips an Anthropic config", () => {
    const storage = fakeStorage();
    const config: ProviderConfig = { kind: "anthropic", apiKey: "sk-test-123", model: "claude-sonnet-5-5" };
    saveProvider(storage, config);
    expect(loadProvider(storage)).toEqual(config);
  });

  it("round-trips an OpenAI-compatible config", () => {
    const storage = fakeStorage();
    const config: ProviderConfig = {
      kind: "openai-compatible",
      apiKey: "key",
      model: "local-model",
      baseUrl: "http://localhost:11434/v1",
    };
    saveProvider(storage, config);
    expect(loadProvider(storage)).toEqual(config);
  });

  it("trims values and strips trailing slashes from the base URL when saving", () => {
    const storage = fakeStorage();
    saveProvider(storage, {
      kind: "openai-compatible",
      apiKey: "  key \n",
      model: " gpt-x ",
      baseUrl: "  https://api.example.test/v1//  ",
    });
    expect(loadProvider(storage)).toEqual({
      kind: "openai-compatible",
      apiKey: "key",
      model: "gpt-x",
      baseUrl: "https://api.example.test/v1",
    });
  });

  it("returns null when nothing is stored", () => {
    expect(loadProvider(fakeStorage())).toBeNull();
  });

  it("returns null for invalid JSON", () => {
    const storage = fakeStorage();
    storage.setItem(KEY, "{not json");
    expect(loadProvider(storage)).toBeNull();
  });

  it.each([
    ["null", null],
    ["an array", []],
    ["a string", "anthropic"],
    ["an unknown kind", { kind: "gemini", apiKey: "k", model: "m" }],
    ["an empty key", { kind: "anthropic", apiKey: "", model: "m" }],
    ["a non-string key", { kind: "anthropic", apiKey: 5, model: "m" }],
    ["an empty model", { kind: "anthropic", apiKey: "k", model: "" }],
    ["a missing model", { kind: "anthropic", apiKey: "k" }],
    ["a non-string baseUrl", { kind: "anthropic", apiKey: "k", model: "m", baseUrl: 7 }],
    ["openai-compatible without a baseUrl", { kind: "openai-compatible", apiKey: "k", model: "m" }],
    ["openai-compatible with an empty baseUrl", { kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "" }],
  ])("returns null for %s", (_name, value) => {
    const storage = fakeStorage();
    storage.setItem(KEY, JSON.stringify(value));
    expect(loadProvider(storage)).toBeNull();
  });

  it("accepts an Anthropic config that carries a base URL", () => {
    const storage = fakeStorage();
    storage.setItem(KEY, JSON.stringify({ kind: "anthropic", apiKey: "k", model: "m", baseUrl: "https://proxy.test" }));
    expect(loadProvider(storage)?.baseUrl).toBe("https://proxy.test");
  });

  it("clearProvider removes the stored config", () => {
    const storage = fakeStorage();
    saveProvider(storage, { kind: "anthropic", apiKey: "k", model: "m" });
    clearProvider(storage);
    expect(loadProvider(storage)).toBeNull();
    expect(storage.getItem(KEY)).toBeNull();
  });
});
