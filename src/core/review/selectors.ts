// What the review screen reads from a session: counts, the queue in order and filtered,
// stepping through it, and triage reasons once the reviewer has answered.

import type { Item } from "../../contracts/items";
import { EMPTY_REVIEW, type Review, type ReviewCounts, type ReviewState } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";

export function reviewOf(state: ReviewState, itemId: string): Review {
  return state.reviews[itemId] ?? EMPTY_REVIEW;
}

export function countReviews(corpus: Corpus, state: ReviewState): ReviewCounts {
  const counts: ReviewCounts = { total: corpus.items.length, reviewed: 0, good: 0, bad: 0, parked: 0, commented: 0 };
  for (const item of corpus.items) {
    const review = reviewOf(state, item.id);
    if (review.verdict || review.score !== undefined) counts.reviewed++;
    if (review.verdict === "good") counts.good++;
    if (review.verdict === "bad") counts.bad++;
    if (review.parked) counts.parked++;
    if (isCommented(review)) counts.commented++;
  }
  return counts;
}

export function orderedIds(corpus: Corpus, state: ReviewState): string[] {
  return orderedItems(corpus, state).map((item) => item.id);
}

export function visibleIds(corpus: Corpus, state: ReviewState): string[] {
  const { status, tag, search } = state.view;
  const needle = search.trim() === "" ? null : search.toLowerCase();

  return orderedItems(corpus, state)
    .filter((item) => {
      const review = reviewOf(state, item.id);
      switch (status) {
        case "all":
          break;
        case "unreviewed":
          if (review.verdict || review.parked || review.score !== undefined) return false;
          break;
        case "good":
        case "bad":
          if (review.verdict !== status) return false;
          break;
        case "parked":
          if (!review.parked) return false;
          break;
        case "commented":
          if (!isCommented(review)) return false;
          break;
      }
      if (tag !== null && !review.tags.includes(tag)) return false;
      if (
        needle !== null &&
        !item.prompt.toLowerCase().includes(needle) &&
        !item.response.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    })
    .map((item) => item.id);
}

/**
 * Steps from the item's place in the full queue, not in the visible one: the item on screen
 * leaves the "unreviewed" view the moment it is labelled, and the reviewer still expects the
 * one after it.
 */
export function nextId(corpus: Corpus, state: ReviewState, fromId: string | undefined): string | null {
  return step(corpus, state, fromId, 1);
}

export function prevId(corpus: Corpus, state: ReviewState, fromId: string | undefined): string | null {
  return step(corpus, state, fromId, -1);
}

/**
 * Null until the item has a verdict: triage reasons shown before the reviewer answers would
 * anchor the answer.
 */
export function rankInfo(
  corpus: Corpus,
  state: ReviewState,
  itemId: string,
): { position: number; of: number; reasons: string[]; source: "signals" | "model" } | null {
  const { ranking } = state;
  const entry = ranking?.entries[itemId];
  if (!ranking || !entry || !reviewOf(state, itemId).verdict) return null;

  const ranked = rankedItems(corpus, state);
  const index = ranked.findIndex((item) => item.id === itemId);
  if (index === -1) return null;
  return { position: index + 1, of: ranked.length, reasons: entry.reasons, source: ranking.source };
}

export function tagCounts(state: ReviewState): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const tag of state.tags) counts[tag.id] = 0;
  for (const review of Object.values(state.reviews)) {
    if (review.verdict !== "bad") continue;
    for (const id of review.tags) {
      if (id in counts) counts[id] = (counts[id] ?? 0) + 1;
    }
  }
  return counts;
}

function isCommented(review: Review): boolean {
  return review.comments.length > 0 || review.note !== undefined;
}

function byNumber(corpus: Corpus): Item[] {
  return [...corpus.items].sort((a, b) => a.n - b.n);
}

/** Items with a ranking entry, by score descending, ties by number. Entries for items not in the corpus are ignored. */
function rankedItems(corpus: Corpus, state: ReviewState): Item[] {
  const entries = state.ranking?.entries ?? {};
  return byNumber(corpus)
    .filter((item) => entries[item.id] !== undefined)
    .sort((a, b) => (entries[b.id]?.score ?? 0) - (entries[a.id]?.score ?? 0));
}

function orderedItems(corpus: Corpus, state: ReviewState): Item[] {
  const sorted = byNumber(corpus);
  const { ranking } = state;
  if (state.view.order !== "likely-problems" || !ranking) return sorted;
  return [...rankedItems(corpus, state), ...sorted.filter((item) => ranking.entries[item.id] === undefined)];
}

function step(corpus: Corpus, state: ReviewState, fromId: string | undefined, direction: 1 | -1): string | null {
  const ordered = orderedIds(corpus, state);
  const visible = new Set(visibleIds(corpus, state));
  const from = fromId === undefined ? -1 : ordered.indexOf(fromId);
  if (from === -1) {
    return direction === 1 ? (ordered.find((id) => visible.has(id)) ?? null) : null;
  }
  for (let i = from + direction; i >= 0 && i < ordered.length; i += direction) {
    const id = ordered[i];
    if (id !== undefined && visible.has(id)) return id;
  }
  return null;
}
