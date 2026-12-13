import { useId, useState } from "react";

import { Textarea } from "@/components/ui/textarea";

import type { FailureRow } from "./derive";
import { itemRefs } from "./wording";

interface FailurePatternsProps {
  rows: FailureRow[];
  /** Numbers of bad items with no tag. */
  untagged: number[];
  reviewHref: string;
  onOpenUntagged(): void;
  onFixChange(tagId: string, fix: string): void;
}

export function FailurePatterns({ rows, untagged, reviewHref, onOpenUntagged, onFixChange }: FailurePatternsProps) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Failure patterns
      </h2>
      {rows.length > 0 ? (
        <div className="mt-2 text-sm text-foreground">With no model, what you write here becomes the instructions.</div>
      ) : (
        <div className="mt-2 text-sm text-muted-foreground">
          No bad item has a tag yet. The tags you give bad items in the review group them here.
        </div>
      )}
      {rows.length > 0 || untagged.length > 0 ? (
        <ul className="mt-4 flex flex-col gap-5">
          {rows.map((row) => (
            <li key={row.tagId}>
              <PatternHeading name={row.name} items={row.items} />
              <FixField row={row} onFixChange={onFixChange} />
            </li>
          ))}
          {untagged.length > 0 ? (
            <li>
              <PatternHeading name="untagged" items={untagged} quiet />
              <div className="mt-1.5 text-xs text-muted-foreground">
                <a className="font-medium text-primary underline underline-offset-4" href={reviewHref} onClick={onOpenUntagged}>
                  Open them in the review
                </a>{" "}
                and tag them to write a fix for them.
              </div>
            </li>
          ) : null}
        </ul>
      ) : null}
    </section>
  );
}

function PatternHeading({ name, items, quiet }: { name: string; items: number[]; quiet?: boolean }) {
  return (
    <div className="mb-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className={"min-w-0 text-sm font-medium wrap-anywhere " + (quiet ? "text-muted-foreground" : "text-foreground")}>{name}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {items.length} {items.length === 1 ? "item" : "items"}
        </span>
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground tabular-nums wrap-anywhere">{itemRefs(items)}</div>
    </div>
  );
}

function FixField({ row, onFixChange }: { row: FailureRow; onFixChange(tagId: string, fix: string): void }) {
  // The reducer trims a fix, so a field bound to the stored value would swallow a space typed
  // at the end. The draft keeps what was typed for as long as it trims to the stored fix; an
  // outside change (an undo) shows the stored value instead.
  const [draft, setDraft] = useState(row.fix);
  const value = draft.trim() === row.fix ? draft : row.fix;
  return (
    <Textarea
      rows={2}
      aria-label={`What should change for ${row.name}`}
      placeholder="The change, in one or two sentences: what the answers should do instead."
      value={value}
      onChange={(event) => {
        setDraft(event.target.value);
        onFixChange(row.tagId, event.target.value);
      }}
    />
  );
}
