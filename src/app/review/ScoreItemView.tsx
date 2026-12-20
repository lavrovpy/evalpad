// The open item of a scoring round: the context in muted text, then the sentence, large. The
// sentence is the item's response, so comments on it work exactly as on a response.

import type { Ref } from "react";

import type { Item } from "../../contracts/items";
import type { Comment } from "../../contracts/review";
import type { CommentDraft } from "./Comments";
import type { Draft } from "./drafts";
import { FieldText } from "./FieldText";

interface ScoreItemViewProps {
  item: Item;
  total: number;
  comments: Comment[];
  composer: Draft | null;
  responseRef: Ref<HTMLDivElement>;
  onDraftComment(value: CommentDraft): void;
  onSaveComment(): string | null;
  onCancelComment(): void;
  onEditComment(comment: Comment): void;
  onDeleteComment(comment: Comment): void;
}

export function ScoreItemView(props: ScoreItemViewProps) {
  const { item, total, comments, composer } = props;
  const own = comments.filter((c) => c.field === "response");
  const find = (id: string) => own.find((c) => c.id === id);

  return (
    <article>
      <header className="mb-6">
        <h2 className="text-xl leading-tight font-semibold tracking-tight tabular-nums">
          {item.n} / {total}
        </h2>
      </header>

      {item.prompt !== "" ? (
        <div data-testid="score-context" className="context-text mb-3 text-base">
          {item.prompt}
        </div>
      ) : null}

      <div className="score-sentence">
        {/* Verbatim: a sentence about style is judged by its exact characters, asterisks included. */}
        <FieldText
          field="response"
          label="Sentence"
          text={item.response}
          comments={own}
          composer={composer?.field === "response" ? composer : null}
          containerRef={props.responseRef}
          forbiddable={false}
          onDraft={props.onDraftComment}
          onSave={props.onSaveComment}
          onCancel={props.onCancelComment}
          onEdit={(id) => {
            const comment = find(id);
            if (comment) props.onEditComment(comment);
          }}
          onDelete={(id) => {
            const comment = find(id);
            if (comment) props.onDeleteComment(comment);
          }}
        />
      </div>
    </article>
  );
}
