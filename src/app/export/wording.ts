// Short sentences the export screen shows, kept out of the markup so they can be tested.

import type { DraftCheck, ProviderConfig } from "../../contracts/llm";

const numbers = new Intl.NumberFormat("en-US");

export function itemRefs(itemNumbers: number[]): string {
  return itemNumbers.map((n) => `#${n}`).join(", ");
}

export function sizeLine(characters: number): string {
  const tokens = Math.round(characters / 4);
  return `${counted(characters, "character")} · about ${counted(tokens, "token")} (estimate)`;
}

export function checkLines(check: DraftCheck): string[] {
  const checked =
    "The app checked every citation against your review, and every forbidden string against its item's response.";
  const parts = removedParts(check);
  if (parts.length === 0) return [checked, "All of them matched."];
  const total = totalRemoved(check);
  return [
    checked,
    `Removed because ${total === 1 ? "it" : "they"} did not pass the check: ${listOf(parts)}.`,
  ];
}

/** What a second check, against labels changed since the model wrote, removed. */
export function recheckLine(check: DraftCheck): string {
  const parts = removedParts(check);
  return parts.length === 0 ? "nothing more was removed." : `it removed ${listOf(parts)}.`;
}

function removedParts(check: DraftCheck): string[] {
  const removed = [
    [check.droppedCitations, "citation"],
    [check.droppedInstructions, "instruction"],
    [check.droppedForbidden, "forbidden string"],
    [check.droppedCases, "eval case"],
  ] as const;
  return removed.filter(([count]) => count > 0).map(([count, noun]) => counted(count, noun));
}

function totalRemoved(check: DraftCheck): number {
  return check.droppedCitations + check.droppedInstructions + check.droppedForbidden + check.droppedCases;
}

/** Who receives the text a model call sends, in words for the sentence next to the button. */
export function recipientOf(provider: ProviderConfig): string {
  if (provider.kind === "anthropic") return "Anthropic";
  try {
    return new URL(provider.baseUrl ?? "").host || "the endpoint in your settings";
  } catch {
    return "the endpoint in your settings";
  }
}

function counted(count: number, noun: string): string {
  return `${numbers.format(count)} ${noun}${count === 1 ? "" : "s"}`;
}

function listOf(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;
}
