import { useMemo, useState, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";

import { TOOL_TEXT_MAX, type Conversation, type Item, type ToolEvent } from "../../contracts/items";
import type { Comment } from "../../contracts/review";
import type { CommentDraft } from "./Comments";
import { Disclosure } from "./Disclosure";
import type { Draft } from "./drafts";
import { FieldText } from "./FieldText";
import { clipText, formatDate } from "./format";
import { useResponseView, type ResponseView } from "./responseView";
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
  const [view, setView] = useResponseView();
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
        <h2 className="text-xl leading-tight font-semibold tracking-tight tabular-nums">#{item.n}</h2>
        {meta.length > 0 ? (
          <div className="mt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]">{meta.join(" · ")}</div>
        ) : null}
      </header>

      {conversation?.system ? (
        <Disclosure label="system prompt" className="mb-3">
          <div className="context-text">{conversation.system}</div>
        </Disclosure>
      ) : null}

      {place.earlier.length > 0 ? (
        <Disclosure label={`earlier in this conversation (${place.earlier.length})`} className="mb-3">
          <div className="grid gap-3">
            {place.earlier.map((earlier) => (
              <EarlierTurn key={earlier.id} item={earlier} />
            ))}
          </div>
        </Disclosure>
      ) : null}

      <div className="mt-6">
        <div className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">prompt</div>
        <FieldText {...fieldProps("prompt")} label="Prompt" text={item.prompt} containerRef={props.promptRef} />
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">response</div>
          <div role="group" aria-label="Show the response" className="flex gap-1">
            {(["formatted", "source"] as ResponseView[]).map((option) => (
              <Toggle
                key={option}
                size="sm"
                className="h-6 px-2 text-xs"
                pressed={view === option}
                onPressedChange={() => setView(option)}
              >
                {option}
              </Toggle>
            ))}
          </div>
        </div>
        <FieldText
          {...fieldProps("response")}
          label="Response"
          text={item.response}
          formatted={view === "formatted"}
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
      <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase tabular-nums">#{item.n} · prompt</div>
      <div className="context-text">{whole ? item.prompt : prompt.text + (prompt.clipped ? "…" : "")}</div>
      <div className="text-xs font-medium tracking-wide text-muted-foreground uppercase">response</div>
      <div className="context-text">{whole ? item.response : response.text + (response.clipped ? "…" : "")}</div>
      {prompt.clipped || response.clipped ? (
        <div className="text-xs">
          <Button
            variant="link"
            className="h-auto p-0 text-xs text-muted-foreground underline hover:text-foreground"
            aria-expanded={whole}
            onClick={() => setWhole((value) => !value)}
          >
            {whole ? "show less" : "show all"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function ToolEvents({ tools }: { tools: ToolEvent[] }) {
  return (
    <Disclosure label={`tool calls (${tools.length})`} className="mt-4">
      <ol className="grid gap-3">
        {tools.map((tool, index) => (
          <li key={index}>
            <div className="flex items-baseline gap-2 text-xs">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{tool.kind}</span>
              {tool.name ? <code className="font-mono">{tool.name}</code> : null}
            </div>
            <pre className="mt-1 max-h-80 overflow-auto rounded-md bg-muted px-2.5 py-2 font-mono text-xs leading-normal whitespace-pre-wrap wrap-anywhere">{tool.text}</pre>
            {tool.truncated ? (
              <div className="mt-1.5 text-xs text-muted-foreground">Cut at {TOOL_TEXT_MAX} characters when it was imported.</div>
            ) : null}
          </li>
        ))}
      </ol>
    </Disclosure>
  );
}
