import type { ReviewCounts } from "../../contracts/review";

export type RowMark = "good" | "bad" | "parked" | undefined;

const MARK_WORD: Record<NonNullable<RowMark>, string> = { good: "good", bad: "bad", parked: "not sure" };

/**
 * A queue row's accessible name. It starts with `#<n> ` (the end-to-end tests match on that)
 * and says in words what the row's mark shows in colour and shape.
 */
export function queueRowName(row: {
  n: number;
  snippet: string;
  mark: RowMark;
  comments: number;
  score?: number;
}): string {
  const status = [
    row.mark ? MARK_WORD[row.mark] : null,
    row.score === undefined ? null : `scored ${String(row.score)}`,
    row.comments > 0 ? `${row.comments} ${row.comments === 1 ? "comment" : "comments"}` : null,
  ].filter(Boolean);
  return status.length === 0 ? `#${row.n} ${row.snippet}` : `#${row.n} ${status.join(", ")}: ${row.snippet}`;
}

/** Every item has a verdict or is set aside. */
export function everyItemDecided(counts: ReviewCounts): boolean {
  return counts.total > 0 && counts.reviewed + counts.parked >= counts.total;
}
