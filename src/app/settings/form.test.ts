import { describe, expect, it } from "vitest";

import { DEFAULT_ANTHROPIC_MODEL, type ProviderConfig } from "../../contracts/llm";
import { baseUrlProblem, configFrom, formFor, switchKind, type ProviderForm } from "./form";

const savedOpenAi: ProviderConfig = {
  kind: "openai-compatible",
  apiKey: "sk-saved",
  model: "llama-4-scout",
  baseUrl: "http://localhost:11434/v1",
};

const anthropicForm: ProviderForm = {
  kind: "anthropic",
  apiKey: "sk-ant-typed",
  model: DEFAULT_ANTHROPIC_MODEL,
  baseUrl: "",
};

describe("formFor", () => {
  it("starts an empty form on Anthropic with the default model", () => {
    expect(formFor(null)).toEqual({ kind: "anthropic", apiKey: "", model: DEFAULT_ANTHROPIC_MODEL, baseUrl: "" });
  });

  it("starts from the saved provider", () => {
    expect(formFor(savedOpenAi)).toEqual({
      kind: "openai-compatible",
      apiKey: "sk-saved",
      model: "llama-4-scout",
      baseUrl: "http://localhost:11434/v1",
    });
  });
});

describe("switchKind", () => {
  it("empties the model for an OpenAI-compatible endpoint and keeps the typed key", () => {
    expect(switchKind(anthropicForm, "openai-compatible", null)).toEqual({
      kind: "openai-compatible",
      apiKey: "sk-ant-typed",
      model: "",
      baseUrl: "",
    });
  });

  it("puts the default model back when switching to Anthropic", () => {
    const form: ProviderForm = { kind: "openai-compatible", apiKey: "k", model: "gpt-x", baseUrl: "https://e.test/v1" };
    expect(switchKind(form, "anthropic", null)).toMatchObject({ kind: "anthropic", model: DEFAULT_ANTHROPIC_MODEL });
  });

  it("brings back the saved model and base URL when switching to the saved provider's kind", () => {
    expect(switchKind(anthropicForm, "openai-compatible", savedOpenAi)).toEqual({
      kind: "openai-compatible",
      apiKey: "sk-ant-typed",
      model: "llama-4-scout",
      baseUrl: "http://localhost:11434/v1",
    });
  });

  it("leaves the form alone when the kind does not change", () => {
    expect(switchKind(anthropicForm, "anthropic", null)).toBe(anthropicForm);
  });
});

describe("configFrom", () => {
  it("builds an Anthropic config without a base URL, trimmed", () => {
    expect(configFrom({ ...anthropicForm, apiKey: "  sk-ant-typed \n", baseUrl: "https://ignored.test/v1" })).toEqual({
      kind: "anthropic",
      apiKey: "sk-ant-typed",
      model: DEFAULT_ANTHROPIC_MODEL,
    });
  });

  it("returns null while a required field is empty", () => {
    expect(configFrom({ ...anthropicForm, apiKey: "  " })).toBeNull();
    expect(configFrom({ ...anthropicForm, model: "" })).toBeNull();
    expect(configFrom({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "" })).toBeNull();
  });

  it("returns null while the base URL is not a web address", () => {
    expect(configFrom({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "api.openai.com/v1" })).toBeNull();
  });

  it("builds an OpenAI-compatible config with its base URL", () => {
    expect(
      configFrom({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: " https://api.openai.com/v1 " }),
    ).toEqual({ kind: "openai-compatible", apiKey: "k", model: "m", baseUrl: "https://api.openai.com/v1" });
  });
});

describe("baseUrlProblem", () => {
  it("says nothing about an empty field or a web address", () => {
    expect(baseUrlProblem("")).toBeNull();
    expect(baseUrlProblem("https://api.openai.com/v1")).toBeNull();
    expect(baseUrlProblem("http://localhost:1234/v1")).toBeNull();
  });

  it("explains an address without its scheme or with another scheme", () => {
    expect(baseUrlProblem("api.openai.com/v1")).toBe("Write the whole address, starting with https://");
    expect(baseUrlProblem("ftp://files.test/v1")).toBe("Write the whole address, starting with https://");
  });
});
