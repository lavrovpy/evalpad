// The scores of a scoring round, in the file the round's author reads back (contracts/scoring).

import type { Comment, ReviewState } from "../../contracts/review";
import { SCORES_KIND, type ScoreEntry, type ScoresFile } from "../../contracts/scoring";
import type { Corpus } from "../../contracts/session";

/** Null for a session that is not a scoring round. */
export function buildScores(corpus: Corpus, state: ReviewState, scoredAt: string): ScoresFile | null {
  if (!corpus.scoring) return null;
  const scores: ScoreEntry[] = [];
  for (const item of [...corpus.items].sort((a, b) => a.n - b.n)) {
    const review = state.reviews[item.id];
    // An unscored item is left out, never written as null: the reader takes absence as "not scored".
    if (review?.score === undefined || item.sourceId === undefined) continue;
    const comment = commentText(review.comments, item.response);
    scores.push({ id: item.sourceId, score: review.score, ...(comment ? { comment } : {}) });
  }
  return { kind: SCORES_KIND, round: corpus.scoring.round, scoredAt, scores };
}

/**
 * An item's comments as one string, one comment per line. A comment on a passage names the
 * passage first; a comment on the whole sentence is its words alone.
 */
export function commentText(comments: Comment[], sentence: string): string | undefined {
  const lines = comments.map((comment) => {
    const whole = comment.field === "response" && comment.quote.trim() === sentence.trim();
    const where = whole ? "" : `${comment.field === "prompt" ? "context " : ""}“${comment.quote}”: `;
    const instead = comment.suggestion ? ` Instead: “${comment.suggestion}”` : "";
    return `${where}${comment.body.trim()}${instead}`;
  });
  return lines.length > 0 ? lines.join("\n") : undefined;
}

