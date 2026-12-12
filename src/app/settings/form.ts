// The model-key form's values and the rules that turn them into a ProviderConfig.

import { DEFAULT_ANTHROPIC_MODEL, type ProviderConfig, type ProviderKind } from "../../contracts/llm";

export interface ProviderForm {
  kind: ProviderKind;
  apiKey: string;
  model: string;
  /** Kept while Anthropic is picked, so switching back does not lose it. */
  baseUrl: string;
}

const defaultModel = (kind: ProviderKind) => (kind === "anthropic" ? DEFAULT_ANTHROPIC_MODEL : "");

export function formFor(saved: ProviderConfig | null): ProviderForm {
  if (!saved) return { kind: "anthropic", apiKey: "", model: DEFAULT_ANTHROPIC_MODEL, baseUrl: "" };
  return { kind: saved.kind, apiKey: saved.apiKey, model: saved.model, baseUrl: saved.baseUrl ?? "" };
}

/** The typed key stays: a visitor who picked the wrong provider first should not retype it. */
export function switchKind(form: ProviderForm, kind: ProviderKind, saved: ProviderConfig | null): ProviderForm {
  if (form.kind === kind) return form;
  if (saved?.kind === kind) {
    return { kind, apiKey: form.apiKey, model: saved.model, baseUrl: saved.baseUrl ?? form.baseUrl };
  }
  return { ...form, kind, model: defaultModel(kind) };
}

function isWebAddress(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

export function baseUrlProblem(baseUrl: string): string | null {
  const value = baseUrl.trim();
  if (value === "" || isWebAddress(value)) return null;
  return "Write the whole address, starting with https://";
}

/** The config to test or save, or null while a required field is empty or invalid. */
export function configFrom(form: ProviderForm): ProviderConfig | null {
  const apiKey = form.apiKey.trim();
  const model = form.model.trim();
  if (apiKey === "" || model === "") return null;
  if (form.kind === "anthropic") return { kind: "anthropic", apiKey, model };
  const baseUrl = form.baseUrl.trim();
  if (!isWebAddress(baseUrl)) return null;
  return { kind: "openai-compatible", apiKey, model, baseUrl };
}
