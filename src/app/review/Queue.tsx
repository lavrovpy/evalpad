// The queue: filters, the order (with triage), and one row per visible item. A row never
// shows a rank, a score or a reason: the order of the list is triage's only trace here.

import { Check, MessageSquare, X } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Toggle } from "@/components/ui/toggle";

import type { Item } from "../../contracts/items";
import type { ProviderConfig } from "../../contracts/llm";
import type { Review, ReviewAction, ReviewCounts, ReviewState, StatusFilter } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";
import { oneLine } from "./format";
import { KeyHint } from "./KeyHint";
import { OrderControls } from "./OrderControls";
import { queueRowName, type RowMark } from "./status";
import { useReleaseAfterPointerChange } from "./pointerChange";

const ROW_TEXT_MAX = 90;

/** The compact queue bar's toggle points at the panel with this id. One queue per page. */
export const QUEUE_ID = "review-queue";

type StatusChoice = { value: StatusFilter; label: string; count(c: ReviewCounts): number };

const STATUSES: StatusChoice[] = [
  { value: "all", label: "all", count: (c) => c.total },
  { value: "unreviewed", label: "unreviewed", count: (c) => c.total - c.reviewed - c.parked },
  { value: "good", label: "good", count: (c) => c.good },
  { value: "bad", label: "bad", count: (c) => c.bad },
  { value: "parked", label: "not sure", count: (c) => c.parked },
  { value: "commented", label: "commented", count: (c) => c.commented },
];

/** A scoring round has no verdicts: an item is scored or not. */
const SCORE_STATUSES: StatusChoice[] = [
  { value: "all", label: "all", count: (c) => c.total },
  { value: "unreviewed", label: "unscored", count: (c) => c.total - c.reviewed },
  { value: "commented", label: "commented", count: (c) => c.commented },
];

interface QueuePaneProps {
  corpus: Corpus;
  state: ReviewState;
  itemsById: Map<string, Item>;
  visible: string[];
  openId: string | undefined;
  counts: ReviewCounts;
  /** A scoring round: rows show the sentence and its score, and there is nothing to rank. */
  scoring: boolean;
  provider: ProviderConfig | null;
  searchRef: Ref<HTMLInputElement>;
  navRef: Ref<HTMLElement>;
  /** One-column layout: the queue is a panel over the item, shown while `open`. */
  narrow: boolean;
  open: boolean;
  /** After a row opens its item. */
  onChoose(): void;
  onClose(): void;
  dispatch(action: ReviewAction): void;
  openSettings(): void;
}

export function QueuePane({
  corpus,
  state,
  itemsById,
  visible,
  openId,
  counts,
  scoring,
  provider,
  searchRef,
  navRef,
  narrow,
  open,
  onChoose,
  onClose,
  dispatch,
  openSettings,
}: QueuePaneProps) {
  const { view } = state;
  const clearFilters = () => dispatch({ type: "setView", view: { status: "all", tag: null, search: "" } });
  const tagSelect = useReleaseAfterPointerChange((value) =>
    dispatch({ type: "setView", view: { tag: value || null } }),
  );

  return (
    <nav ref={navRef} id={QUEUE_ID} aria-label="Queue" className="queue" data-open={open ? "true" : undefined}>
      {narrow ? (
        <div className="queue-overlay-head">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">queue</span>
          <Button variant="ghost" size="sm" onClick={onClose}>
            <X aria-hidden />
            Close
          </Button>
        </div>
      ) : null}
      <div className="queue-head">
        <InputGroup role="none">
          <InputGroupInput
            ref={searchRef}
            type="search"
            aria-label="Search"
            aria-keyshortcuts="/"
            placeholder={scoring ? "search sentences" : "search prompts and responses"}
            value={view.search}
            onChange={(event) => dispatch({ type: "setView", view: { search: event.target.value } })}
            onKeyDown={(event) => {
              // Escape leaves the box. A search field's default Escape would also empty it.
              if (event.key === "Escape") {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
          />
          {view.search === "" ? (
            <InputGroupAddon role="none" align="inline-end">
              <KeyHint>/</KeyHint>
            </InputGroupAddon>
          ) : null}
        </InputGroup>

        <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
          {(scoring ? SCORE_STATUSES : STATUSES).map((status) => (
            <Toggle
              key={status.value}
              variant="outline"
              size="sm"
              pressed={view.status === status.value}
              onPressedChange={() => dispatch({ type: "setView", view: { status: status.value } })}
            >
              {status.label}
              <span aria-hidden="true" className="tabular-nums opacity-70">
                {status.count(counts)}
              </span>
            </Toggle>
          ))}
        </div>

        {state.tags.length > 0 ? (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            tag
            <NativeSelect size="sm" aria-label="Tag" className="min-w-0 flex-1" value={view.tag ?? ""} {...tagSelect}>
              <NativeSelectOption value="">any tag</NativeSelectOption>
              {state.tags.map((tag) => (
                <NativeSelectOption key={tag.id} value={tag.id}>
                  {tag.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        ) : null}

        {/* Ranking a round by likely problems would put a guess about the sentences in front of the reviewer. */}
        {scoring ? null : (
          <OrderControls
            corpus={corpus}
            state={state}
            provider={provider}
            dispatch={dispatch}
            openSettings={openSettings}
          />
        )}
      </div>

      {visible.length === 0 ? (
        <div className="flex-1 px-3 py-4 text-sm text-muted-foreground">
          Nothing matches these filters.{" "}
          <Button variant="link" className="h-auto p-0 underline" onClick={clearFilters}>
            Clear filters
          </Button>
        </div>
      ) : (
        <QueueList
          visible={visible}
          itemsById={itemsById}
          reviews={state.reviews}
          scoring={scoring}
          openId={openId}
          dispatch={dispatch}
          onChoose={onChoose}
        />
      )}

      <QueueFoot counts={counts} scoring={scoring} />
    </nav>
  );
}

interface QueueListProps {
  visible: string[];
  itemsById: Map<string, Item>;
  reviews: Record<string, Review>;
  scoring: boolean;
  openId: string | undefined;
  dispatch(action: ReviewAction): void;
  onChoose(): void;
}

function QueueList({ visible, itemsById, reviews, scoring, openId, dispatch, onChoose }: QueueListProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const open = useCallback(
    (itemId: string) => {
      dispatch({ type: "setCursor", itemId });
      onChoose();
    },
    [dispatch, onChoose],
  );

  useEffect(() => {
    listRef.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [openId]);

  return (
    <ol ref={listRef} className="queue-list">
      {visible.map((id) => {
        const item = itemsById.get(id);
        if (!item) return null;
        const review = reviews[id];
        return (
          <QueueRow
            key={id}
            id={id}
            n={item.n}
            text={scoring ? item.response : item.prompt}
            mark={review?.verdict ?? (review?.parked ? "parked" : undefined)}
            score={review?.score}
            comments={review?.comments.length ?? 0}
            current={id === openId}
            onOpen={open}
          />
        );
      })}
    </ol>
  );
}

interface QueueRowProps {
  id: string;
  n: number;
  /** The prompt, or in a scoring round the sentence. */
  text: string;
  mark: RowMark;
  score: number | undefined;
  comments: number;
  current: boolean;
  onOpen(itemId: string): void;
}

const QueueRow = memo(function QueueRow({ id, n, text, mark, score, comments, current, onOpen }: QueueRowProps) {
  const snippet = useMemo(() => oneLine(text, ROW_TEXT_MAX), [text]);
  return (
    <li>
      <Button
        variant="ghost"
        className="queue-row relative h-auto w-full justify-start gap-2 py-[7px] pr-2 pl-2.5 text-left font-normal text-muted-foreground aria-[current=true]:bg-muted aria-[current=true]:text-foreground max-[899px]:py-[11px]"
        aria-label={queueRowName({ n, snippet, mark, comments, ...(score === undefined ? {} : { score }) })}
        aria-current={current ? "true" : undefined}
        onClick={() => onOpen(id)}
      >
        <span className="min-w-[3ch] shrink-0 text-xs text-muted-foreground tabular-nums">{n}</span>
        {score === undefined ? (
          <VerdictMark mark={mark} />
        ) : (
          <span className="verdict-glyph text-xs font-semibold text-foreground tabular-nums" aria-hidden="true">
            {score}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate">{snippet}</span>
        {comments > 0 ? (
          <span className="inline-flex shrink-0 items-center gap-[3px] text-xs text-muted-foreground tabular-nums">
            <MessageSquare className="size-3" strokeWidth={1.5} aria-hidden />
            {comments}
          </span>
        ) : null}
      </Button>
    </li>
  );
});

/** good and bad differ in shape as well as colour: a tick and a cross. */
function VerdictMark({ mark }: { mark: RowMark }) {
  if (mark === "good") return <Check className="verdict-glyph" data-verdict="good" aria-hidden />;
  if (mark === "bad") return <X className="verdict-glyph" data-verdict="bad" aria-hidden />;
  return (
    <span className="verdict-glyph" aria-hidden="true">
      <span className="verdict-dot" data-verdict={mark} />
    </span>
  );
}

function QueueFoot({ counts, scoring }: { counts: ReviewCounts; scoring: boolean }) {
  const share = counts.total === 0 ? 0 : (counts.reviewed / counts.total) * 100;
  return (
    <div className="queue-foot">
      <div className="h-[3px] overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div className="h-full bg-primary" style={{ width: `${share}%` }} />
      </div>
      <div className="mt-2 text-xs text-foreground tabular-nums">
        {counts.reviewed} of {counts.total} {scoring ? "scored" : "reviewed"}
      </div>
      {scoring ? null : (
        <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
          {counts.good} good · {counts.bad} bad · {counts.parked} not sure
        </div>
      )}
    </div>
  );
}
