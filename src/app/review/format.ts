import type { ProviderConfig } from "../../contracts/llm";

/** A text as one line of at most `max` characters, for a label or a list row. */
export function oneLine(text: string, max: number): string {
  // A prompt can be megabytes; only the head can ever show.
  const folded = text.slice(0, max * 4).replace(/\s+/g, " ").trim();
  return folded.length > max ? `${folded.slice(0, max - 1).trimEnd()}…` : folded;
}

export function clipText(text: string, max: number): { text: string; clipped: boolean } {
  return text.length > max ? { text: text.slice(0, max), clipped: true } : { text, clipped: false };
}

/** The calendar date of an ISO 8601 time, as written in it: no time zone conversion. */
export function formatDate(iso: string | undefined): string | null {
  const match = iso === undefined ? null : /^\d{4}-\d{2}-\d{2}/.exec(iso);
  return match ? match[0] : null;
}

/** Who receives a request, in words a visitor recognises. */
export function providerName(config: ProviderConfig): string {
  if (config.kind === "anthropic") return "Anthropic";
  try {
    return new URL(config.baseUrl ?? "").host || "your OpenAI-compatible endpoint";
  } catch {
    return "your OpenAI-compatible endpoint";
  }
}
