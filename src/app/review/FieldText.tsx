// A prompt or a response, verbatim, with the reviewer's comments on passages of it; formatted,
// its Markdown markers are hidden but stay in place. The DOM shape here is what selection.ts
// reads back into offsets: change one, change the other.

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type Ref } from "react";

import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import type { Comment } from "../../contracts/review";
import { anchorComments, segmentText } from "../../core/review/anchor";
import { markdownView, withFormats, type BlockFormat, type InlineKind } from "../../core/review/markdownView";
import { canForbid } from "./commentScope";
import { CommentCard, Composer, type CommentDraft } from "./Comments";
import type { Draft } from "./drafts";
import type { Field } from "./selection";
import { lineIndexAt, linePieces, splitLines, type LineSpan } from "./textLines";

/** Not an id newId() can produce, so the passage being commented on can be segmented like a comment. */
const PENDING_ID = "pending:";
const FLASH_MS = 1200;

interface FieldTextProps {
  field: Field;
  /** "Sentence": a scoring round's sentence, held in the item's response. */
  label: "Prompt" | "Response" | "Sentence";
  text: string;
  comments: Comment[];
  /** The comment being written, when it is in this field. */
  composer: Draft | null;
  containerRef: Ref<HTMLDivElement>;
  /** Read the text as Markdown: markers hidden, every character still in place. */
  formatted?: boolean;
  /** False where no eval case is built, so "must never appear" means nothing: a scoring round. */
  forbiddable?: boolean;
  onDraft(value: CommentDraft): void;
  onSave(): string | null;
  onCancel(): void;
  onEdit(commentId: string): void;
  onDelete(commentId: string): void;
}

export function FieldText(props: FieldTextProps) {
  const { field, label, text, comments, composer, containerRef, formatted = false, forbiddable = true } = props;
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
  const view = useMemo(() => (formatted ? markdownView(text) : null), [formatted, text]);
  const anchored = useMemo(() => anchorComments(comments, text), [comments, text]);

  const pendingStart = composer?.mode === "new" ? composer.start : null;
  const pendingEnd = composer?.mode === "new" ? composer.end : null;
  const pieces = useMemo(() => {
    const marked =
      pendingStart === null || pendingEnd === null
        ? anchored.live
        : [...anchored.live, pendingComment(field, text, pendingStart, pendingEnd)];
    return linePieces(lines, withFormats(segmentText(text, marked), view?.spans ?? []));
  }, [anchored, field, text, lines, view, pendingStart, pendingEnd]);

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
        allowForbid={forbiddable && canForbid(field, comment.start, comment.end, text)}
        value={composer ?? { body: "", suggestion: "", forbid: false }}
        onChange={props.onDraft}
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
    // Focusable, so the keyboard can comment on the whole field with c (ReviewScreen).
    <Card
      ref={containerRef}
      role="region"
      aria-label={label}
      data-field-text={field}
      tabIndex={0}
      className={cn(
        "field-box block overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-ring",
        field === "prompt" && "bg-muted",
      )}
    >
      {lines.map((line, index) => {
        const block = view?.blocks[index];
        return (
          <div key={index} data-line={index}>
            <div
              data-line-text=""
              data-start={line.start}
              data-end={line.end}
              className={cn("line-text", blockClass(block))}
              style={block?.indent ? ({ "--md-indent": block.indent } as CSSProperties) : undefined}
            >
              {(pieces[index] ?? []).map((piece) => {
                if (piece.commentIds.length === 0) {
                  return (
                    <span key={piece.start} data-start={piece.start} className={formatClass(piece.formats)}>
                      {piece.text}
                    </span>
                  );
                }
                const isHot = piece.commentIds.some((id) => id === hot || id === editingId || id === PENDING_ID);
                return (
                  <mark
                    key={piece.start}
                    data-start={piece.start}
                    className={formatClass(piece.formats)}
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
                allowForbid={forbiddable && canForbid(field, composer.start, composer.end, text)}
                value={composer}
                onChange={props.onDraft}
                onSave={props.onSave}
                onCancel={props.onCancel}
              />
            ) : null}
            {cardsByLine.get(index)?.map(renderComment)}
          </div>
        );
      })}

      {anchored.orphaned.length > 0 ? (
        <div data-orphans="" className="mt-4 border-t border-border pt-3">
          <div className="text-xs text-muted-foreground">
            {anchored.orphaned.length === 1
              ? "The passage this comment was on is no longer in the text."
              : "The passages these comments were on are no longer in the text."}
          </div>
          {anchored.orphaned.map(renderComment)}
        </div>
      ) : null}
    </Card>
  );
}

function blockClass(block: BlockFormat | undefined): string | undefined {
  if (!block || block.kind === "text") return undefined;
  return block.kind === "heading" ? `md-heading md-h${block.level ?? 1}` : `md-${block.kind}`;
}

function formatClass(formats: InlineKind[]): string | undefined {
  return formats.length === 0 ? undefined : formats.map((kind) => `md-${kind}`).join(" ");
}

/** The line a passage ends on: the line of its last character. */
function endLine(lines: LineSpan[], start: number, end: number): number {
  return lineIndexAt(lines, Math.max(start, end - 1));
}

function pendingComment(field: Field, text: string, start: number, end: number): Comment {
  return { id: PENDING_ID, field, start, end, quote: text.slice(start, end), body: "", createdAt: "" };
}
