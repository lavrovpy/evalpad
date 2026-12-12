import { Pencil, Trash2 } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import type { Comment } from "../../contracts/review";
import { oneLine } from "./format";
import { KeyHint } from "./KeyHint";

export interface CommentDraft {
  body: string;
  suggestion: string;
  forbid: boolean;
}

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const QUOTE_MAX = 160;

interface CommentCardProps {
  comment: Comment;
  domId: string;
  flash: boolean;
  onHot(commentId: string | null): void;
  onEdit(): void;
  onDelete(): void;
}

export function CommentCard({ comment, domId, flash, onHot, onEdit, onDelete }: CommentCardProps) {
  return (
    <div
      id={domId}
      data-testid="comment"
      // The review screen moves focus here after the comment is saved.
      data-comment-id={comment.id}
      tabIndex={-1}
      className="comment-card"
      data-flash={flash ? "true" : undefined}
      onMouseEnter={() => onHot(comment.id)}
      onMouseLeave={() => onHot(null)}
      onFocus={() => onHot(comment.id)}
      onBlur={() => onHot(null)}
    >
      <div className="flex items-center gap-1">
        <div className="comment-quote min-w-0 flex-1">“{oneLine(comment.quote, QUOTE_MAX)}”</div>
        {comment.forbid ? <span className="chip shrink-0">never say this</span> : null}
        <div className="comment-actions">
          <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Edit comment" onClick={onEdit}>
            <Pencil aria-hidden />
          </button>
          <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Delete comment" onClick={onDelete}>
            <Trash2 aria-hidden />
          </button>
        </div>
      </div>
      <div className="comment-text mt-1">{comment.body}</div>
      {comment.suggestion ? (
        <div className="mt-1.5">
          <span className="text-fg-3">should have said: </span>
          <span className="comment-text">{comment.suggestion}</span>
        </div>
      ) : null}
    </div>
  );
}

interface ComposerProps {
  quote: string;
  /** Only a passage of a response can be a string a good answer must never contain. */
  allowForbid: boolean;
  /** The draft lives with the review screen, so it outlives this composer. */
  value: CommentDraft;
  onChange(value: CommentDraft): void;
  /** Returns what is missing, or null once the comment is saved. */
  onSave(): string | null;
  onCancel(): void;
}

export function Composer({ quote, allowForbid, value, onChange, onSave, onCancel }: ComposerProps) {
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();

  const save = () => setProblem(onSave());

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // Handled here, before the screen's own Escape, which would only leave the field.
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      save();
    }
  };

  return (
    <div className="composer" data-composer="" onKeyDown={onKeyDown}>
      <div className="comment-quote">“{oneLine(quote, QUOTE_MAX)}”</div>

      <label className="field-label mt-3" htmlFor={`${id}-body`}>
        What is wrong here
      </label>
      <textarea
        id={`${id}-body`}
        className="field"
        rows={2}
        value={value.body}
        onChange={(event) => {
          onChange({ ...value, body: event.target.value });
          if (problem) setProblem(null);
        }}
      />

      <label className="field-label mt-3" htmlFor={`${id}-suggestion`}>
        What it should have said
      </label>
      <textarea
        id={`${id}-suggestion`}
        className="field"
        rows={2}
        placeholder="optional"
        value={value.suggestion}
        onChange={(event) => onChange({ ...value, suggestion: event.target.value })}
      />

      {allowForbid ? (
        <div className="mt-3">
          <label className="flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              checked={value.forbid}
              onChange={(event) => onChange({ ...value, forbid: event.target.checked })}
            />
            <span>This exact text must never appear</span>
          </label>
          <div className="field-help">Exported as a string a good answer must not contain.</div>
        </div>
      ) : null}

      {problem ? (
        <div role="alert" className="mt-3 text-xs text-bad">
          {problem}
        </div>
      ) : null}

      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={save}
          aria-keyshortcuts="Meta+Enter Control+Enter"
        >
          Save comment
          <KeyHint>{IS_MAC ? "⌘↵" : "Ctrl ↵"}</KeyHint>
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel} aria-keyshortcuts="Escape">
          Cancel
          <KeyHint>esc</KeyHint>
        </button>
      </div>
    </div>
  );
}
