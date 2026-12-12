// What the toast says after a review step, read from the undo history the reducer kept.

import type { ReviewAction, ReviewState, UndoEntry } from "../../contracts/review";

/** Typing sends one action per keystroke; a toast for each would bury the screen. */
const SILENT: ReadonlySet<ReviewAction["type"]> = new Set([
  "setNote",
  "setTagFix",
  "setCursor",
  "setView",
  "setRanking",
  "setTarget",
  "setModelInstructions",
]);

export function toastFor(
  before: ReviewState,
  after: ReviewState,
  action: ReviewAction,
  numberOf: (itemId: string) => number | undefined,
): string | null {
  if (after === before || SILENT.has(action.type)) return null;
  const describe = (entry: UndoEntry): string => {
    const n = entry.itemId === undefined ? undefined : numberOf(entry.itemId);
    return n === undefined ? entry.label : `#${n}: ${entry.label}`;
  };

  if (action.type === "undo") {
    const entry = before.undo[before.undo.length - 1];
    return entry ? `Undone · ${describe(entry)}` : null;
  }
  if (action.type === "redo") {
    const entry = before.redo[before.redo.length - 1];
    return entry ? `Redone · ${describe(entry)}` : null;
  }
  const newest = after.undo[after.undo.length - 1];
  if (!newest || newest === before.undo[before.undo.length - 1]) return null;
  return describe(newest);
}
