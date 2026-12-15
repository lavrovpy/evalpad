// Failure tags in the reviewer's own words: apply with a click or keys 1-9, create by
// typing, and rename, delete or add without applying in a light edit mode. The edit controls stay out of the
// normal view so each chip is the only button that carries its tag's name.

import { Trash2 } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldDescription } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Toggle } from "@/components/ui/toggle";

import type { TagDef } from "../../contracts/review";
import { KeyHint } from "./KeyHint";

interface TagPanelProps {
  tags: TagDef[];
  /** Tag ids the open item carries. */
  applied: string[];
  counts: Record<string, number>;
  newTagRef: Ref<HTMLInputElement>;
  onToggle(tag: TagDef): void;
  /** `apply`: also tag the open item, which marks it bad. */
  onCreate(name: string, apply: boolean): void;
  /** Renaming to another tag's name merges the two. */
  onRename(tag: TagDef, name: string): void;
  onDelete(tag: TagDef): void;
}

export function TagPanel({ tags, applied, counts, newTagRef, onToggle, onCreate, onRename, onDelete }: TagPanelProps) {
  const headingId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const toggleRef = useRef<HTMLButtonElement>(null);

  const onNewTagKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const name = draft.trim();
    if (name === "") return;
    onCreate(name, !editing);
    setDraft("");
    // Back to the keyboard flow: the next key is a decision, not a letter of a tag. While
    // editing, the next key is more likely the next tag's name.
    if (!editing) event.currentTarget.blur();
  };

  return (
    <section className="rail-section" aria-labelledby={headingId}>
      <div className="mb-2 flex min-h-7 items-center justify-between">
        <h3 id={headingId} className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          failure tags
        </h3>
        {/* Stays while editing, even with no tag left: it is where focus goes after a delete. */}
        {tags.length > 0 || editing ? (
          <Button ref={toggleRef} variant="ghost" size="sm" onClick={() => setEditing((value) => !value)}>
            {editing ? "Done" : "edit tags"}
          </Button>
        ) : null}
      </div>

      {editing ? (
        <>
          <ul className="grid gap-2">
            {tags.map((tag) => (
              <TagEditRow
                key={tag.id}
                tag={tag}
                count={counts[tag.id] ?? 0}
                onRename={(name) => onRename(tag, name)}
                onDelete={() => {
                  toggleRef.current?.focus();
                  onDelete(tag);
                }}
              />
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">Give a tag the name of another to merge them.</p>
        </>
      ) : tags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {tags.map((tag, index) => (
            <Toggle
              key={tag.id}
              variant="outline"
              size="sm"
              className="max-w-full"
              pressed={applied.includes(tag.id)}
              aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
              onPressedChange={() => onToggle(tag)}
            >
              {index < 9 ? <KeyHint>{String(index + 1)}</KeyHint> : null}
              <span className="min-w-0 truncate">{tag.name}</span>
              <span aria-hidden="true" className="tabular-nums opacity-70">
                {counts[tag.id] ?? 0}
              </span>
            </Toggle>
          ))}
        </div>
      ) : null}

      <Field className="mt-3 gap-1.5">
        <InputGroup role="none">
          <InputGroupInput
            ref={newTagRef}
            aria-label="New tag"
            aria-keyshortcuts="t"
            placeholder="new tag, then Enter"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onNewTagKey}
          />
          {draft === "" ? (
            <InputGroupAddon role="none" align="inline-end">
              <KeyHint>t</KeyHint>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
        <FieldDescription className="text-xs">
          {editing
            ? "Adds the tag to the list without applying it."
            : "Name the failure in your own words, the way you would say it to a colleague. Tagging marks the item bad."}
        </FieldDescription>
      </Field>
    </section>
  );
}

interface TagEditRowProps {
  tag: TagDef;
  count: number;
  onRename(name: string): void;
  onDelete(): void;
}

function TagEditRow({ tag, count, onRename, onDelete }: TagEditRowProps) {
  const [confirming, setConfirming] = useState(false);
  const deleteRef = useRef<HTMLButtonElement>(null);

  const commit = (input: HTMLInputElement) => {
    const name = input.value.trim();
    if (name === "" || name === tag.name) {
      input.value = tag.name;
      return;
    }
    onRename(name);
  };

  return (
    <li className="grid gap-1.5">
      <div className="flex items-center gap-1">
        <Input
          // Remounts with the new name after a rename, an undo or a redo.
          key={tag.name}
          aria-label={`Name of tag ${tag.name}`}
          defaultValue={tag.name}
          onBlur={(event) => commit(event.currentTarget)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === "Escape") {
              event.currentTarget.value = tag.name;
            }
          }}
        />
        <Button
          ref={deleteRef}
          variant="ghost"
          size="icon-sm"
          aria-label={`Delete tag ${tag.name}`}
          onClick={() => setConfirming(true)}
        >
          <Trash2 aria-hidden />
        </Button>
      </div>
      {confirming ? (
        <Card role="group" aria-label={`Delete tag ${tag.name}?`} size="sm" className="gap-2 px-2.5 py-2.5 text-xs">
          <div>
            Delete “{tag.name}”?{" "}
            {count === 0
              ? "No item carries it."
              : `${count} ${count === 1 ? "item loses" : "items lose"} this tag and stay${count === 1 ? "s" : ""} bad.`}
          </div>
          <div className="flex gap-2">
            <Button variant="destructive" size="sm" onClick={onDelete}>
              Delete
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                deleteRef.current?.focus();
                setConfirming(false);
              }}
            >
              Keep
            </Button>
          </div>
        </Card>
      ) : null}
    </li>
  );
}
