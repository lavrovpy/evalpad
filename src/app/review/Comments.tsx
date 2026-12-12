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
      className="comment-card"
      data-flash={flash ? "true" : undefined}
      onMouseEnter={() => onHot(comment.id)}
      onMouseLeave={() => onHot(null)}
      onFocus={() => onHot(comment.id)}
      onBlur={() => onHot(null)}
    >
      <div className="comment-quote">“{oneLine(comment.quote, QUOTE_MAX)}”</div>
      <div className="comment-text mt-1">{comment.body}</div>
      {comment.suggestion ? (
        <div className="mt-1.5">
          <span className="text-fg-3">should have said: </span>
          <span className="comment-text">{comment.suggestion}</span>
        </div>
      ) : null}
      <div className="mt-2 flex items-center gap-1">
        {comment.forbid ? <span className="chip">never say this</span> : null}
        <div className="flex-1" />
        <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Edit comment" onClick={onEdit}>
          <Pencil aria-hidden />
        </button>
        <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label="Delete comment" onClick={onDelete}>
          <Trash2 aria-hidden />
        </button>
      </div>
    </div>
  );
}

interface ComposerProps {
  quote: string;
  /** Only a response can hold a string a good answer must never contain. */
  allowForbid: boolean;
  initial?: CommentDraft;
  /** Returns what is missing, or null once the comment is saved. */
  onSave(draft: CommentDraft): string | null;
  onCancel(): void;
}

export function Composer({ quote, allowForbid, initial, onSave, onCancel }: ComposerProps) {
  const [body, setBody] = useState(initial?.body ?? "");
  const [suggestion, setSuggestion] = useState(initial?.suggestion ?? "");
  const [forbid, setForbid] = useState(initial?.forbid ?? false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();

  const save = () => setProblem(onSave({ body, suggestion, forbid }));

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
        autoFocus
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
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
        value={suggestion}
        onChange={(event) => setSuggestion(event.target.value)}
      />

      {allowForbid ? (
        <div className="mt-3">
          <label className="flex items-center gap-2 text-sm text-fg">
            <input type="checkbox" checked={forbid} onChange={(event) => setForbid(event.target.checked)} />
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
