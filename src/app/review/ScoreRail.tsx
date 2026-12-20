// The decision rail of a scoring round: the round's question and one button per score. It
// shows nothing of an item but its score: the round's other fields never reach the session.

import type { CSSProperties } from "react";

import { Toggle } from "@/components/ui/toggle";

import type { ParseWarning } from "../../contracts/items";
import type { Review } from "../../contracts/review";
import type { ScoringRound } from "../../contracts/scoring";
import { ImportNotes } from "./DecisionRail";

/** More buttons than this wrap to a second row: the rail is 340px wide. */
const PER_ROW = 5;

interface ScoreRailProps {
  scoring: ScoringRound;
  review: Review;
  warnings: ParseWarning[];
  onScore(score: number | null): void;
}

export function ScoreRail({ scoring, review, warnings, onScore }: ScoreRailProps) {
  const { min, max, labels } = scoring.scale;
  const values = Array.from({ length: max - min + 1 }, (_, index) => min + index);
  const columns = { gridTemplateColumns: `repeat(${Math.min(values.length, PER_ROW)}, minmax(0, 1fr))` } as CSSProperties;

  return (
    <>
      <section className="rail-section">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">score</h3>
        {scoring.instructions ? (
          <p data-testid="score-instructions" className="mt-1.5 text-sm leading-normal text-foreground">
            {scoring.instructions}
          </p>
        ) : null}
        <div className="verdict-row score-row mt-3" role="group" aria-label="Score" style={columns}>
          {values.map((value) => {
            const label = labels[String(value)];
            return (
              <Toggle
                key={value}
                variant="outline"
                className="verdict"
                data-kind="score"
                pressed={review.score === value}
                aria-keyshortcuts={String(value)}
                aria-label={label ? `${String(value)} ${label}` : String(value)}
                onPressedChange={(pressed) => onScore(pressed ? value : null)}
              >
                <span className="text-base font-semibold tabular-nums">{value}</span>
                {label ? <span className="score-label">{label}</span> : null}
              </Toggle>
            );
          })}
        </div>
        <div className="mt-2.5 text-xs leading-normal text-muted-foreground">{guidance(review, scoring)}</div>
      </section>

      {warnings.length > 0 ? <ImportNotes warnings={warnings} /> : null}
    </>
  );
}

function guidance(review: Review, { scale }: ScoringRound): string {
  const keys = `${String(scale.min)} to ${String(scale.max)}`;
  if (review.score !== undefined) {
    const label = scale.labels[String(review.score)];
    return `Scored ${String(review.score)}${label ? ` (${label})` : ""}. Press ${keys} to change it, or c to say why.`;
  }
  return `Press ${keys} to score and move on. Press c to comment on the sentence, or select a passage first.`;
}
