// Item ids derive from the exchange itself, so importing the same history twice gives the
// same ids and a review can be matched back to its items.

import type { Item, ItemDraft } from "../../contracts/items";
import { hashText } from "../hash";

export function assignIds(drafts: ItemDraft[]): Item[] {
  const seen = new Map<string, number>();
  return drafts.map((draft, index) => {
    // The NUL separator keeps ("ab", "c") and ("a", "bc") apart.
    const base = hashText(`${draft.prompt}\u0000${draft.response}`);
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return { ...draft, id: occurrence === 1 ? base : `${base}-${occurrence}`, n: index + 1 };
  });
}
