import { useMemo, useState, type Ref } from "react";

import { TOOL_TEXT_MAX, type Conversation, type Item, type ToolEvent } from "../../contracts/items";
import type { Comment } from "../../contracts/review";
import type { CommentDraft } from "./Comments";
import type { Draft } from "./drafts";
import { FieldText } from "./FieldText";
import { clipText, formatDate } from "./format";
import type { Field } from "./selection";

const EARLIER_MAX = 600;

interface ItemViewProps {
  item: Item;
  conversation: Conversation | undefined;
  place: { earlier: Item[]; turn: number; of: number };
  comments: Comment[];
  composer: Draft | null;
  promptRef: Ref<HTMLDivElement>;
  responseRef: Ref<HTMLDivElement>;
  onDraftComment(value: CommentDraft): void;
  onSaveComment(): string | null;
  onCancelComment(): void;
  onEditComment(comment: Comment): void;
  onDeleteComment(comment: Comment): void;
}

export function ItemView(props: ItemViewProps) {
  const { item, conversation, place, comments, composer } = props;
  const date = formatDate(item.timestamp ?? conversation?.startedAt);
  const meta = [
    conversation?.title,
    place.of > 1 ? `turn ${place.turn} of ${place.of}` : undefined,
    item.model ?? conversation?.model,
    date ?? undefined,
  ].filter((part): part is string => Boolean(part));

  const byField = useMemo(
    () => ({
      prompt: comments.filter((c) => c.field === "prompt"),
      response: comments.filter((c) => c.field === "response"),
    }),
    [comments],
  );

  const fieldProps = (field: Field) => {
    const own = byField[field];
    return {
      field,
      comments: own,
      composer: composer?.field === field ? composer : null,
      onDraft: props.onDraftComment,
      onSave: props.onSaveComment,
      onCancel: props.onCancelComment,
      onEdit: (id: string) => {
        const comment = own.find((c) => c.id === id);
        if (comment) props.onEditComment(comment);
      },
      onDelete: (id: string) => {
        const comment = own.find((c) => c.id === id);
        if (comment) props.onDeleteComment(comment);
      },
    };
  };

  return (
    <article>
      <header className="mb-5">
        <h2 className="item-heading tnum">#{item.n}</h2>
        {meta.length > 0 ? (
          <div className="mt-1 text-sm text-fg-3 [overflow-wrap:anywhere]">{meta.join(" · ")}</div>
        ) : null}
      </header>

      {conversation?.system ? (
        <details className="disclosure mb-3">
          <summary>system prompt</summary>
          <div className="disclosure-body">
            <div className="context-text">{conversation.system}</div>
          </div>
        </details>
      ) : null}

      {place.earlier.length > 0 ? (
        <details className="disclosure mb-3">
          <summary>earlier in this conversation ({place.earlier.length})</summary>
          <div className="disclosure-body">
            {place.earlier.map((earlier) => (
              <EarlierTurn key={earlier.id} item={earlier} />
            ))}
          </div>
        </details>
      ) : null}

      <div className="mt-6">
        <div className="eyebrow mb-2">prompt</div>
        <FieldText {...fieldProps("prompt")} label="Prompt" text={item.prompt} containerRef={props.promptRef} />
      </div>

      <div className="mt-6">
        <div className="eyebrow mb-2">response</div>
        <FieldText
          {...fieldProps("response")}
          label="Response"
          text={item.response}
          containerRef={props.responseRef}
        />
      </div>

      {item.tools && item.tools.length > 0 ? <ToolEvents tools={item.tools} /> : null}
    </article>
  );
}

function EarlierTurn({ item }: { item: Item }) {
  const [whole, setWhole] = useState(false);
  const prompt = clipText(item.prompt, EARLIER_MAX);
  const response = clipText(item.response, EARLIER_MAX);

  return (
    <div className="earlier-turn">
      <div className="eyebrow tnum">#{item.n} · prompt</div>
      <div className="context-text">{whole ? item.prompt : prompt.text + (prompt.clipped ? "…" : "")}</div>
      <div className="eyebrow">response</div>
      <div className="context-text">{whole ? item.response : response.text + (response.clipped ? "…" : "")}</div>
      {prompt.clipped || response.clipped ? (
        <div className="text-xs">
          <button
            type="button"
            className="link-quiet"
            aria-expanded={whole}
            onClick={() => setWhole((value) => !value)}
          >
            {whole ? "show less" : "show all"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ToolEvents({ tools }: { tools: ToolEvent[] }) {
  return (
    <details className="disclosure mt-4">
      <summary>tool calls ({tools.length})</summary>
      <ol className="disclosure-body">
        {tools.map((tool, index) => (
          <li key={index}>
            <div className="flex items-baseline gap-2 text-xs">
              <span className="eyebrow">{tool.kind}</span>
              {tool.name ? <code>{tool.name}</code> : null}
            </div>
            <pre className="tool-text">{tool.text}</pre>
            {tool.truncated ? (
              <div className="field-help">Cut at {TOOL_TEXT_MAX} characters when it was imported.</div>
            ) : null}
          </li>
        ))}
      </ol>
    </details>
  );
}
