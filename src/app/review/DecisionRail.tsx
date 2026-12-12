// The decision rail: the verdict, failure tags, the note, why triage ranked the item (only
// after a verdict), the guide and the import notes.

import { Check, X } from "lucide-react";
import { useId, type Ref } from "react";

import type { Item, ParseWarning } from "../../contracts/items";
import type { Review, ReviewState, TagDef } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";
import { rankInfo, tagCounts } from "../../core/review/selectors";
import { Guide } from "./Guide";
import { KeyHint } from "./KeyHint";
import { TagPanel } from "./TagPanel";

interface DecisionRailProps {
  item: Item;
  review: Review;
  corpus: Corpus;
  state: ReviewState;
  newTagRef: Ref<HTMLInputElement>;
  noteRef: Ref<HTMLTextAreaElement>;
  guideId: string;
  guideOpen: boolean;
  onToggleGuide(): void;
  onVerdict(verdict: "good" | "bad" | null): void;
  onPark(parked: boolean): void;
  onToggleTag(tag: TagDef): void;
  onCreateTag(name: string): void;
  onRenameTag(tag: TagDef, name: string): boolean;
  onDeleteTag(tag: TagDef): void;
  onNote(note: string): void;
}

export function DecisionRail({
  item,
  review,
  corpus,
  state,
  newTagRef,
  noteRef,
  guideId,
  guideOpen,
  onToggleGuide,
  onVerdict,
  onPark,
  onToggleTag,
  onCreateTag,
  onRenameTag,
  onDeleteTag,
  onNote,
}: DecisionRailProps) {
  const noteId = useId();
  const verdict = review.verdict;
  const parked = review.parked === true;

  return (
    <>
      <section className="rail-section">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="eyebrow">verdict</h3>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-expanded={guideOpen}
            aria-controls={guideOpen ? guideId : undefined}
            aria-keyshortcuts="?"
            onClick={onToggleGuide}
          >
            Guide
            <KeyHint>?</KeyHint>
          </button>
        </div>
        <div className="verdict-row" role="group" aria-label="Verdict">
          <button
            type="button"
            className="btn btn-secondary verdict"
            data-kind="good"
            aria-pressed={verdict === "good"}
            aria-keyshortcuts="g"
            onClick={() => onVerdict(verdict === "good" ? null : "good")}
          >
            {verdict === "good" ? <Check aria-hidden /> : null}
            Good
            <KeyHint>g</KeyHint>
          </button>
          <button
            type="button"
            className="btn btn-secondary verdict"
            data-kind="bad"
            aria-pressed={verdict === "bad"}
            aria-keyshortcuts="b"
            onClick={() => onVerdict(verdict === "bad" ? null : "bad")}
          >
            {verdict === "bad" ? <X aria-hidden /> : null}
            Bad
            <KeyHint>b</KeyHint>
          </button>
          <button
            type="button"
            className="btn btn-secondary verdict"
            data-kind="parked"
            aria-pressed={parked}
            aria-keyshortcuts="s"
            onClick={() => onPark(!parked)}
          >
            Not sure
            <KeyHint>s</KeyHint>
          </button>
        </div>
        <div className="mt-2.5 text-xs leading-normal text-fg-3">{guidance(review)}</div>
      </section>

      <TagPanel
        tags={state.tags}
        applied={review.tags}
        counts={tagCounts(state)}
        newTagRef={newTagRef}
        onToggle={onToggleTag}
        onCreate={onCreateTag}
        onRename={onRenameTag}
        onDelete={onDeleteTag}
      />

      <section className="rail-section">
        <div className="mb-1.5 flex items-center justify-between">
          <label className="field-label mb-0" htmlFor={noteId}>
            What a good answer would do
          </label>
          <KeyHint>n</KeyHint>
        </div>
        <textarea
          ref={noteRef}
          id={noteId}
          className="field"
          rows={3}
          aria-keyshortcuts="n"
          placeholder="for the whole item, in a sentence or two"
          value={review.note ?? ""}
          onChange={(event) => onNote(event.target.value)}
        />
      </section>

      {state.ranking ? <RankReason corpus={corpus} state={state} itemId={item.id} reviewed={verdict !== undefined} /> : null}

      {guideOpen ? <Guide id={guideId} /> : null}

      {corpus.warnings.length > 0 ? <ImportNotes warnings={corpus.warnings} /> : null}
    </>
  );
}

function guidance(review: Review): string {
  if (review.parked) return "Set aside. It does not count until you give it a verdict.";
  if (review.verdict === "good") return "Good. A comment on a passage that could be better is still welcome.";
  if (review.verdict === "bad") {
    return review.tags.length > 0 || review.comments.length > 0
      ? "Bad, with a reason. Add a tag or a comment for each separate problem."
      : "Say why: pick or name a tag, or select the wrong passage and press c.";
  }
  return "Good: you would be content with this answer. Bad: a user could fairly complain. Not sure: set it aside.";
}

function RankReason({ corpus, state, itemId, reviewed }: { corpus: Corpus; state: ReviewState; itemId: string; reviewed: boolean }) {
  const info = rankInfo(corpus, state, itemId);
  const source = state.ranking?.source === "model" ? (state.ranking.model ?? "the model") : "signals";
  return (
    <section className="rail-section">
      <h3 className="eyebrow">why it ranked</h3>
      <div className="mt-1 text-xs leading-normal text-fg-3">Shown only after your verdict, so it cannot steer it.</div>
      {info ? (
        <div data-testid="rank-reason" className="mt-2 text-sm text-fg-2">
          <div className="tnum text-fg">
            ranked {info.position} of {info.of} by {source}
          </div>
          {info.reasons.length > 0 ? (
            <ul className="mt-1 list-disc pl-4">
              {info.reasons.map((reason) => (
                <li key={reason} className="[overflow-wrap:anywhere]">
                  {reason}
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-1 text-fg-3">No reason was given.</div>
          )}
        </div>
      ) : reviewed ? (
        <div className="mt-2 text-sm text-fg-2">
          {state.ranking?.source === "model" ? "The model did not rank this item." : "No signal flagged this item."}
        </div>
      ) : null}
    </section>
  );
}

function ImportNotes({ warnings }: { warnings: ParseWarning[] }) {
  return (
    <section className="rail-section">
      <details className="disclosure">
        <summary>import notes ({warnings.length})</summary>
        <ul className="disclosure-body text-sm text-fg-2">
          {warnings.map((warning, index) => (
            <li key={index}>{warning.message}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
