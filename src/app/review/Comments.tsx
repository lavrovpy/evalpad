import { Pencil, Trash2 } from "lucide-react";
import { useId, useState, type KeyboardEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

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
const CARD = "comment-card mt-1.5 mb-3 gap-0 overflow-visible px-3 py-2.5 leading-normal whitespace-normal";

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
    <Card
      id={domId}
      data-testid="comment"
      // The review screen moves focus here after the comment is saved.
      data-comment-id={comment.id}
      tabIndex={-1}
      className={CARD}
      data-flash={flash ? "true" : undefined}
      onMouseEnter={() => onHot(comment.id)}
      onMouseLeave={() => onHot(null)}
      onFocus={() => onHot(comment.id)}
      onBlur={() => onHot(null)}
    >
      <div className="flex items-center gap-1">
        <div className="comment-quote min-w-0 flex-1">“{oneLine(comment.quote, QUOTE_MAX)}”</div>
        {comment.forbid ? (
          <Badge variant="outline" className="shrink-0">
            never say this
          </Badge>
        ) : null}
        <div className="comment-actions">
          <Button variant="ghost" size="icon-sm" aria-label="Edit comment" onClick={onEdit}>
            <Pencil aria-hidden />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Delete comment" onClick={onDelete}>
            <Trash2 aria-hidden />
          </Button>
        </div>
      </div>
      <div className="comment-text mt-1">{comment.body}</div>
      {comment.suggestion ? (
        <div className="mt-1.5">
          <span className="text-muted-foreground">should have said: </span>
          <span className="comment-text">{comment.suggestion}</span>
        </div>
      ) : null}
    </Card>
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
    <Card className={CARD} data-composer="" onKeyDown={onKeyDown}>
      <div className="comment-quote">“{oneLine(quote, QUOTE_MAX)}”</div>

      <FieldGroup className="mt-3 gap-3">
        <Field className="gap-1.5">
          <FieldLabel htmlFor={`${id}-body`}>What is wrong here</FieldLabel>
          <Textarea
            id={`${id}-body`}
            rows={2}
            value={value.body}
            onChange={(event) => {
              onChange({ ...value, body: event.target.value });
              if (problem) setProblem(null);
            }}
          />
        </Field>

        <Field className="gap-1.5">
          <FieldLabel htmlFor={`${id}-suggestion`}>What it should have said</FieldLabel>
          <Textarea
            id={`${id}-suggestion`}
            rows={2}
            placeholder="optional"
            value={value.suggestion}
            onChange={(event) => onChange({ ...value, suggestion: event.target.value })}
          />
        </Field>

        {allowForbid ? (
          <Field orientation="horizontal">
            <Checkbox
              id={`${id}-forbid`}
              checked={value.forbid}
              onCheckedChange={(checked) => onChange({ ...value, forbid: checked })}
            />
            <FieldContent>
              <FieldLabel htmlFor={`${id}-forbid`} className="font-normal">
                This exact text must never appear
              </FieldLabel>
              <FieldDescription className="text-xs">Exported as a string a good answer must not contain.</FieldDescription>
            </FieldContent>
          </Field>
        ) : null}

        {problem ? <FieldError className="text-xs">{problem}</FieldError> : null}
      </FieldGroup>

      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" onClick={save} aria-keyshortcuts="Meta+Enter Control+Enter">
          Save comment
          <KeyHint>{IS_MAC ? "⌘↵" : "Ctrl ↵"}</KeyHint>
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel} aria-keyshortcuts="Escape">
          Cancel
          <KeyHint>esc</KeyHint>
        </Button>
      </div>
    </Card>
  );
}
