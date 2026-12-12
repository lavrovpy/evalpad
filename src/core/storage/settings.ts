// The visitor's model provider, kept in localStorage on this device only.

import { APP_NAME } from "../../brand";
import type { ProviderConfig } from "../../contracts/llm";

const KEY = `${APP_NAME}:provider`;

function nonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

export function loadProvider(storage: Storage): ProviderConfig | null {
  const raw = storage.getItem(KEY);
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { kind, apiKey, model, baseUrl } = value as Record<string, unknown>;
  if (kind !== "anthropic" && kind !== "openai-compatible") return null;
  if (!nonEmptyString(apiKey) || !nonEmptyString(model)) return null;
  if (baseUrl !== undefined && typeof baseUrl !== "string") return null;
  if (kind === "openai-compatible" && !nonEmptyString(baseUrl)) return null;
  return baseUrl === undefined ? { kind, apiKey, model } : { kind, apiKey, model, baseUrl };
}

export function saveProvider(storage: Storage, config: ProviderConfig): void {
  const baseUrl = config.baseUrl?.trim().replace(/\/+$/, "");
  const clean: ProviderConfig = {
    kind: config.kind,
    apiKey: config.apiKey.trim(),
    model: config.model.trim(),
    ...(baseUrl && { baseUrl }),
  };
  storage.setItem(KEY, JSON.stringify(clean));
}

export function clearProvider(storage: Storage): void {
  storage.removeItem(KEY);
}
