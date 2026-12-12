// Small wording and formatting helpers for the home screen.

import type { SourceFormat } from "../../contracts/items";
import type { ProviderConfig } from "../../contracts/llm";
import { PARSERS } from "../../core/parse/index";

const BYTE_UNITS = ["KB", "MB", "GB"];

/** Decimal units, as file managers show them: 4.2 KB, 245 KB, 1.4 MB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  let value = bytes / 1000;
  let unit = 0;
  for (;;) {
    const shown = value < 10 ? Math.round(value * 10) / 10 : Math.round(value);
    if (shown >= 1000 && unit < BYTE_UNITS.length - 1) {
      value /= 1000;
      unit += 1;
      continue;
    }
    return `${shown} ${BYTE_UNITS[unit]}`;
  }
}

/** Who receives the text: "Anthropic", or the host of an OpenAI-compatible endpoint. */
export function providerName(config: ProviderConfig): string {
  if (config.kind === "anthropic") return "Anthropic";
  try {
    const host = new URL(config.baseUrl ?? "").host;
    if (host) return host;
  } catch {
    /* not a URL: fall through to the plain phrase */
  }
  return "your endpoint";
}

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

/**
 * The first lines of a prompt or a response for a preview, marked with " …" when cut.
 * Blank lines are skipped so that a greeting followed by an empty line still shows the
 * sentence after it. The full text is what the review screen shows; this is only a glimpse.
 */
export function clipPreview(text: string, lines = 2, maxChars = 240): string {
  const filled = text
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "");
  let clip = filled.slice(0, lines).join("\n");
  let cut = filled.length > lines;
  if (clip.length > maxChars) {
    clip = clip.slice(0, maxChars);
    if (isHighSurrogate(clip.charCodeAt(clip.length - 1))) clip = clip.slice(0, -1);
    cut = true;
  }
  return cut ? `${clip.trimEnd()} …` : clip;
}

/** The format of a saved session, in words. */
export function formatWords(format: SourceFormat, markedBy?: string): string {
  if (format === "model-marked") return `free text, marked by ${markedBy ?? "a model"}`;
  return PARSERS.find((parser) => parser.format === format)?.label ?? format;
}

/** "12 Dec 2026" in the visitor's locale and time zone; tests pass a locale. */
export function formatDay(iso: string, locale?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric" });
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}
