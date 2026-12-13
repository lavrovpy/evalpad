// How much of a model ranking actually came back. A model pass skips a batch that fails and
// any item the model leaves out of its reply, and those items rank after every scored one,
// so the queue has to say how many are missing and offer to rank just them.

import type { Item } from "../../contracts/items";
import type { Ranking } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";

export interface Coverage {
  /** Items of the ranked range that have an entry. */
  ranked: number;
  /** Items in the ranked range: the first `limit` by number. */
  of: number;
  missing: Item[];
}

export function modelCoverage(corpus: Corpus, ranking: Ranking, limit: number): Coverage {
  const range = [...corpus.items].sort((a, b) => a.n - b.n).slice(0, limit);
  const missing = range.filter((item) => ranking.entries[item.id] === undefined);
  return { ranked: range.length - missing.length, of: range.length, missing };
}

/**
 * The corpus and limit that make rankWithModel rank only `missing`. It ranks the first `limit`
 * items by number and reads each one's next message from the corpus, so the item after each
 * missing one rides along, numbered after all of them, where the limit leaves it unranked.
 * Only an item of the first `rangeLimit` rides along: a first pass sends no other.
 */
export function retryCorpus(
  corpus: Corpus,
  missing: Item[],
  rangeLimit: number,
): { corpus: Corpus; limit: number; nextAllowed: ReadonlySet<string> } {
  const nextAllowed = new Set(
    [...corpus.items]
      .sort((a, b) => a.n - b.n)
      .slice(0, rangeLimit)
      .map((item) => item.id),
  );
  const chosen = new Set(missing.map((item) => item.id));
  const byPosition = new Map<string, Item>();
  for (const item of corpus.items) {
    if (item.conversationId !== undefined && item.turn !== undefined) {
      byPosition.set(`${item.conversationId}\u0000${item.turn}`, item);
    }
  }
  // A loop, not Math.max(...items): spreading a very large history overflows the call stack.
  let after = corpus.items.reduce((max, item) => Math.max(max, item.n), 0);
  const followers: Item[] = [];
  for (const item of missing) {
    if (item.conversationId === undefined || item.turn === undefined) continue;
    const next = byPosition.get(`${item.conversationId}\u0000${item.turn + 1}`);
    if (next && !chosen.has(next.id) && nextAllowed.has(next.id)) {
      chosen.add(next.id);
      followers.push({ ...next, n: ++after });
    }
  }
  return { corpus: { ...corpus, items: [...missing, ...followers] }, limit: missing.length, nextAllowed };
}

export function mergeRanking(first: Ranking, retry: Ranking): Ranking {
  return { ...first, entries: { ...first.entries, ...retry.entries } };
}
