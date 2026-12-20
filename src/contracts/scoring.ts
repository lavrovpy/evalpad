// Score mode: another tool writes a round of sentences, the reviewer scores each one on a
// small scale, and the tool reads the scores back. The two file kinds below are the whole
// interface between them; their shapes are shared with that tool and must not change.

/** The kind of a round to import. */
export const SCORING_KIND = "evalpad.scoring/v1";
/** The kind of the scores evalpad exports for a round. */
export const SCORES_KIND = "evalpad.scores/v1";

export interface ScoreScale {
  /** Whole numbers from 1 to 9, so that each score is one digit key. */
  min: number;
  max: number;
  /** Words for some or all scores, by the score as a string: { "1": "not me" }. */
  labels: Record<string, string>;
}

/**
 * What a session keeps of an imported round. Only the fields named here are kept: an item's
 * other fields (such as the guess it tests) are dropped at import, because a reviewer who
 * sees the guess scores toward it.
 */
export interface ScoringRound {
  round: string;
  scale: ScoreScale;
  /** The question the reviewer answers for every item. */
  instructions?: string;
}

export interface ScoreEntry {
  /** The item's id in the round, as the round gave it. */
  id: string;
  score: number;
  comment?: string;
}

export interface ScoresFile {
  kind: typeof SCORES_KIND;
  round: string;
  /** ISO 8601. */
  scoredAt: string;
  /** Scored items only, in the round's order. */
  scores: ScoreEntry[];
}

export const DEFAULT_SCALE: ScoreScale = { min: 1, max: 4, labels: {} };
