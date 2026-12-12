// Failure tags in the reviewer's own words: apply with a click or keys 1-9, create by
// typing, and rename or delete in a light edit mode. The edit controls stay out of the
// normal view so each chip is the only button that carries its tag's name.

import { Trash2 } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent, type Ref } from "react";

import type { TagDef } from "../../contracts/review";
import { KeyHint } from "./KeyHint";

interface TagPanelProps {
  tags: TagDef[];
  /** Tag ids the open item carries. */
  applied: string[];
  counts: Record<string, number>;
  newTagRef: Ref<HTMLInputElement>;
  onToggle(tag: TagDef): void;
  onCreate(name: string): void;
  /** False when the name is taken by another tag. */
  onRename(tag: TagDef, name: string): boolean;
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
    onCreate(name);
    setDraft("");
    // Back to the keyboard flow: the next key is a decision, not a letter of a tag.
    event.currentTarget.blur();
  };

  return (
    <section className="rail-section" aria-labelledby={headingId}>
      <div className="mb-2 flex min-h-7 items-center justify-between">
        <h3 id={headingId} className="eyebrow">
          failure tags
        </h3>
        {/* Stays while editing, even with no tag left: it is where focus goes after a delete. */}
        {tags.length > 0 || editing ? (
          <button
            ref={toggleRef}
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setEditing((value) => !value)}
          >
            {editing ? "Done" : "edit tags"}
          </button>
        ) : null}
      </div>

      {editing ? (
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
      ) : tags.length > 0 ? (
        <div className="tag-chips">
          {tags.map((tag, index) => (
            <button
              key={tag.id}
              type="button"
              className="chip"
              aria-pressed={applied.includes(tag.id)}
              aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
              onClick={() => onToggle(tag)}
            >
              {index < 9 ? <KeyHint>{String(index + 1)}</KeyHint> : null}
              <span className="chip-name">{tag.name}</span>
              <span aria-hidden="true" className="tnum opacity-70">
                {counts[tag.id] ?? 0}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="search-field mt-3">
        <input
          ref={newTagRef}
          className="field"
          aria-label="New tag"
          aria-keyshortcuts="t"
          placeholder="new tag, then Enter"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onNewTagKey}
        />
        {draft === "" ? <KeyHint>t</KeyHint> : null}
      </div>
      <div className="field-help">
        Name the failure in your own words, the way you would say it to a colleague. Tagging marks the item bad.
      </div>
    </section>
  );
}

interface TagEditRowProps {
  tag: TagDef;
  count: number;
  onRename(name: string): boolean;
  onDelete(): void;
}

function TagEditRow({ tag, count, onRename, onDelete }: TagEditRowProps) {
  const [confirming, setConfirming] = useState(false);
  const [taken, setTaken] = useState(false);
  const deleteRef = useRef<HTMLButtonElement>(null);

  const commit = (input: HTMLInputElement) => {
    const name = input.value.trim();
    if (name === "" || name === tag.name) {
      input.value = tag.name;
      return;
    }
    const renamed = onRename(name);
    setTaken(!renamed);
    if (!renamed) input.value = tag.name;
  };

  return (
    <li className="grid gap-1.5">
      <div className="flex items-center gap-1">
        <input
          // Remounts with the new name after a rename, an undo or a redo.
          key={tag.name}
          className="field"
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
        <button
          ref={deleteRef}
          type="button"
          className="btn btn-ghost btn-sm btn-icon"
          aria-label={`Delete tag ${tag.name}`}
          onClick={() => setConfirming(true)}
        >
          <Trash2 aria-hidden />
        </button>
      </div>
      {taken ? <div className="text-xs text-fg-3">Another tag already has that name.</div> : null}
      {confirming ? (
        <div role="group" aria-label={`Delete tag ${tag.name}?`} className="panel grid gap-2 p-2.5 text-xs text-fg-2">
          <div>
            Delete “{tag.name}”?{" "}
            {count === 0
              ? "No item carries it."
              : `${count} ${count === 1 ? "item loses" : "items lose"} this tag and stay${count === 1 ? "s" : ""} bad.`}
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onDelete}>
              Delete
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                deleteRef.current?.focus();
                setConfirming(false);
              }}
            >
              Keep
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}
