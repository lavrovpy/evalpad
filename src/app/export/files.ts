// File names for the two downloads, the JSON as text, and the download itself.

import type { ExportBundle } from "../../contracts/export";

const SLUG_MAX = 80;

export function fileSlug(name: string): string {
  const slug = name
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-/, "")
    .slice(0, SLUG_MAX)
    .replace(/-$/, "");
  return slug === "" ? "session" : slug;
}

export function exportFileNames(sessionName: string): { markdown: string; json: string } {
  const slug = fileSlug(sessionName);
  return { markdown: `${slug}-review.md`, json: `${slug}-labels.json` };
}

/** A scoring round's scores are named after the round, which the reader matches them to. */
export function scoresFileName(round: string): string {
  return `${fileSlug(round)}-scores.json`;
}

/**
 * The JSON export as text, or undefined when it does not fit in one string. Every eval case
 * repeats the turns before its input, so many bad items in one long chat can pass the
 * engine's limit, where JSON.stringify throws.
 */
export function bundleText(bundle: ExportBundle): string | undefined {
  try {
    return JSON.stringify(bundle, null, 2);
  } catch {
    return undefined;
  }
}

export function downloadText(text: string, fileName: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoking at once can cancel the download in some browsers before it has read the blob.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
