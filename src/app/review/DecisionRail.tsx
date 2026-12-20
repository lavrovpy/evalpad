// The decision rail: the verdict, failure tags, the note, why triage ranked the item (only
// after a verdict), the guide and the import notes.

import { Check, X } from "lucide-react";
import { useId, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";

import type { Item, ParseWarning } from "../../contracts/items";
import type { Review, ReviewState, TagDef } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";
import { rankInfo, tagCounts } from "../../core/review/selectors";
import { Disclosure } from "./Disclosure";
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
  onCreateTag(name: string, apply: boolean): void;
  onRenameTag(tag: TagDef, name: string): void;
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
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">verdict</h3>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={guideOpen}
            aria-controls={guideOpen ? guideId : undefined}
            aria-keyshortcuts="?"
            onClick={onToggleGuide}
          >
            Guide
            <KeyHint>?</KeyHint>
          </Button>
        </div>
        <div className="verdict-row" role="group" aria-label="Verdict">
          <Toggle
            variant="outline"
            className="verdict"
            data-kind="good"
            pressed={verdict === "good"}
            aria-keyshortcuts="g"
            onPressedChange={(pressed) => onVerdict(pressed ? "good" : null)}
          >
            {verdict === "good" ? <Check aria-hidden /> : null}
            Good
            <KeyHint>g</KeyHint>
          </Toggle>
          <Toggle
            variant="outline"
            className="verdict"
            data-kind="bad"
            pressed={verdict === "bad"}
            aria-keyshortcuts="b"
            onPressedChange={(pressed) => onVerdict(pressed ? "bad" : null)}
          >
            {verdict === "bad" ? <X aria-hidden /> : null}
            Bad
            <KeyHint>b</KeyHint>
          </Toggle>
          <Toggle
            variant="outline"
            className="verdict"
            data-kind="parked"
            pressed={parked}
            aria-keyshortcuts="s"
            onPressedChange={onPark}
          >
            Not sure
            <KeyHint>s</KeyHint>
          </Toggle>
        </div>
        <div className="mt-2.5 text-xs leading-normal text-muted-foreground">{guidance(review)}</div>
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

      <Field className="rail-section gap-1.5">
        <div className="flex items-center justify-between">
          <FieldLabel htmlFor={noteId}>What a good answer would do</FieldLabel>
          <KeyHint>n</KeyHint>
        </div>
        <Textarea
          ref={noteRef}
          id={noteId}
          rows={3}
          aria-keyshortcuts="n"
          placeholder="for the whole item, in a sentence or two"
          value={review.note ?? ""}
          onChange={(event) => onNote(event.target.value)}
        />
      </Field>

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
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">why it ranked</h3>
      <div className="mt-1 text-xs leading-normal text-muted-foreground">Shown only after your verdict, so it cannot steer it.</div>
      {info ? (
        <div data-testid="rank-reason" className="mt-2 text-sm text-muted-foreground">
          <div className="text-foreground tabular-nums">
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
            <div className="mt-1">No reason was given.</div>
          )}
        </div>
      ) : reviewed ? (
        <div className="mt-2 text-sm text-muted-foreground">
          {state.ranking?.source === "model" ? "The model did not rank this item." : "No signal flagged this item."}
        </div>
      ) : null}
    </section>
  );
}

export function ImportNotes({ warnings }: { warnings: ParseWarning[] }) {
  return (
    <section className="rail-section">
      <Disclosure label={`import notes (${warnings.length})`}>
        <ul className="grid gap-3 text-sm text-muted-foreground">
          {warnings.map((warning, index) => (
            <li key={index}>{warning.message}</li>
          ))}
        </ul>
      </Disclosure>
    </section>
  );
}
