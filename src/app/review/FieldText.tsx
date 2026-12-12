// A prompt or a response, verbatim, with the reviewer's comments on passages of it. The DOM
// shape here is what selection.ts reads back into offsets: change one, change the other.

import { useEffect, useId, useMemo, useRef, useState, type Ref } from "react";

import type { Comment } from "../../contracts/review";
import { anchorComments, segmentText } from "../../core/review/anchor";
import { CommentCard, Composer, type CommentDraft } from "./Comments";
import type { Field } from "./selection";
import { lineIndexAt, linePieces, splitLines, type LineSpan } from "./textLines";

/** Not an id newId() can produce, so the passage being commented on can be segmented like a comment. */
const PENDING_ID = "pending:";
const FLASH_MS = 1200;

export type ComposerTarget = { mode: "new"; start: number; end: number } | { mode: "edit"; commentId: string };

interface FieldTextProps {
  field: Field;
  label: "Prompt" | "Response";
  text: string;
  comments: Comment[];
  /** The composer, when it is open in this field. */
  composer: ComposerTarget | null;
  containerRef: Ref<HTMLDivElement>;
  onSave(draft: CommentDraft): string | null;
  onCancel(): void;
  onEdit(commentId: string): void;
  onDelete(commentId: string): void;
}

export function FieldText(props: FieldTextProps) {
  const { field, label, text, comments, composer, containerRef } = props;
  const baseId = useId();
  const [hot, setHot] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (flashTimer.current) clearTimeout(flashTimer.current);
    },
    [],
  );

  const lines = useMemo(() => splitLines(text), [text]);
  const anchored = useMemo(() => anchorComments(comments, text), [comments, text]);

  const pendingStart = composer?.mode === "new" ? composer.start : null;
  const pendingEnd = composer?.mode === "new" ? composer.end : null;
  const pieces = useMemo(() => {
    const marked =
      pendingStart === null || pendingEnd === null
        ? anchored.live
        : [...anchored.live, pendingComment(field, text, pendingStart, pendingEnd)];
    return linePieces(lines, segmentText(text, marked));
  }, [anchored, field, text, lines, pendingStart, pendingEnd]);

  const cardsByLine = useMemo(() => {
    const byLine = new Map<number, Comment[]>();
    for (const comment of anchored.live) {
      const index = endLine(lines, comment.start, comment.end);
      byLine.set(index, [...(byLine.get(index) ?? []), comment]);
    }
    return byLine;
  }, [anchored, lines]);

  const editingId = composer?.mode === "edit" ? composer.commentId : null;
  const composerLine = composer?.mode === "new" ? endLine(lines, composer.start, composer.end) : null;
  const cardId = (commentId: string) => `${baseId}-comment-${commentId}`;

  const showCard = (commentIds: string[]) => {
    // A drag that starts on a mark is a selection, not a click on the mark.
    if (window.getSelection()?.isCollapsed === false) return;
    const id = [...commentIds].reverse().find((candidate) => candidate !== PENDING_ID);
    if (!id) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(cardId(id))?.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setFlash(id);
    flashTimer.current = setTimeout(() => setFlash(null), FLASH_MS);
  };

  const renderComment = (comment: Comment) =>
    comment.id === editingId ? (
      <Composer
        key={`edit-${comment.id}`}
        quote={comment.quote}
        allowForbid={field === "response"}
        initial={{ body: comment.body, suggestion: comment.suggestion ?? "", forbid: comment.forbid === true }}
        onSave={props.onSave}
        onCancel={props.onCancel}
      />
    ) : (
      <CommentCard
        key={comment.id}
        comment={comment}
        domId={cardId(comment.id)}
        flash={flash === comment.id}
        onHot={setHot}
        onEdit={() => props.onEdit(comment.id)}
        onDelete={() => props.onDelete(comment.id)}
      />
    );

  return (
    <div ref={containerRef} role="region" aria-label={label} data-field-text={field} className="field-box">
      {lines.map((line, index) => (
        <div key={index} data-line={index}>
          <div data-line-text="" data-start={line.start} data-end={line.end} className="chat-text line-text">
            {(pieces[index] ?? []).map((piece) => {
              if (piece.commentIds.length === 0) {
                return (
                  <span key={piece.start} data-start={piece.start}>
                    {piece.text}
                  </span>
                );
              }
              const isHot = piece.commentIds.some((id) => id === hot || id === editingId || id === PENDING_ID);
              return (
                <mark
                  key={piece.start}
                  data-start={piece.start}
                  data-hot={isHot ? "true" : undefined}
                  data-pending={piece.commentIds.includes(PENDING_ID) ? "true" : undefined}
                  onClick={() => showCard(piece.commentIds)}
                >
                  {piece.text}
                </mark>
              );
            })}
          </div>
          {composer?.mode === "new" && composerLine === index ? (
            <Composer
              key={`new-${composer.start}-${composer.end}`}
              quote={text.slice(composer.start, composer.end)}
              allowForbid={field === "response"}
              onSave={props.onSave}
              onCancel={props.onCancel}
            />
          ) : null}
          {cardsByLine.get(index)?.map(renderComment)}
        </div>
      ))}

      {anchored.orphaned.length > 0 ? (
        <div data-orphans="" className="mt-4 border-t border-border pt-3">
          <div className="text-xs text-fg-3">
            {anchored.orphaned.length === 1
              ? "The passage this comment was on is no longer in the text."
              : "The passages these comments were on are no longer in the text."}
          </div>
          {anchored.orphaned.map(renderComment)}
        </div>
      ) : null}
    </div>
  );
}

/** The line a passage ends on: the line of its last character. */
function endLine(lines: LineSpan[], start: number, end: number): number {
  return lineIndexAt(lines, Math.max(start, end - 1));
}

function pendingComment(field: Field, text: string, start: number, end: number): Comment {
  return { id: PENDING_ID, field, start, end, quote: text.slice(start, end), body: "", createdAt: "" };
}
