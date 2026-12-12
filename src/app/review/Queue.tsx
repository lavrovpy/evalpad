// The queue: filters, the order (with triage), and one row per visible item. A row never
// shows a rank, a score or a reason: the order of the list is triage's only trace here.

import { Check, MessageSquare, X } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, type Ref } from "react";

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

const STATUSES: { value: StatusFilter; label: string; count(c: ReviewCounts): number }[] = [
  { value: "all", label: "all", count: (c) => c.total },
  { value: "unreviewed", label: "unreviewed", count: (c) => c.total - c.reviewed - c.parked },
  { value: "good", label: "good", count: (c) => c.good },
  { value: "bad", label: "bad", count: (c) => c.bad },
  { value: "parked", label: "not sure", count: (c) => c.parked },
  { value: "commented", label: "commented", count: (c) => c.commented },
];

interface QueuePaneProps {
  corpus: Corpus;
  state: ReviewState;
  itemsById: Map<string, Item>;
  visible: string[];
  openId: string | undefined;
  counts: ReviewCounts;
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
          <span className="eyebrow">queue</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            <X aria-hidden />
            Close
          </button>
        </div>
      ) : null}
      <div className="queue-head">
        <div className="search-field">
          <input
            ref={searchRef}
            type="search"
            className="field"
            aria-label="Search"
            aria-keyshortcuts="/"
            placeholder="search prompts and responses"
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
          {view.search === "" ? <KeyHint>/</KeyHint> : null}
        </div>

        <div role="group" aria-label="Status" className="flex flex-wrap gap-1.5">
          {STATUSES.map((status) => (
            <button
              key={status.value}
              type="button"
              className="chip"
              aria-pressed={view.status === status.value}
              onClick={() => dispatch({ type: "setView", view: { status: status.value } })}
            >
              {status.label}
              <span aria-hidden="true" className="tnum opacity-70">
                {status.count(counts)}
              </span>
            </button>
          ))}
        </div>

        {state.tags.length > 0 ? (
          <label className="flex items-center gap-2 text-xs text-fg-3">
            tag
            <select
              aria-label="Tag"
              className="select min-w-0 flex-1"
              value={view.tag ?? ""}
              {...tagSelect}
            >
              <option value="">any tag</option>
              {state.tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <OrderControls
          corpus={corpus}
          state={state}
          provider={provider}
          dispatch={dispatch}
          openSettings={openSettings}
        />
      </div>

      {visible.length === 0 ? (
        <div className="flex-1 px-3 py-4 text-sm text-fg-2">
          Nothing matches these filters.{" "}
          <button type="button" className="link" onClick={clearFilters}>
            Clear filters
          </button>
        </div>
      ) : (
        <QueueList
          visible={visible}
          itemsById={itemsById}
          reviews={state.reviews}
          openId={openId}
          dispatch={dispatch}
          onChoose={onChoose}
        />
      )}

      <QueueFoot counts={counts} />
    </nav>
  );
}

interface QueueListProps {
  visible: string[];
  itemsById: Map<string, Item>;
  reviews: Record<string, Review>;
  openId: string | undefined;
  dispatch(action: ReviewAction): void;
  onChoose(): void;
}

function QueueList({ visible, itemsById, reviews, openId, dispatch, onChoose }: QueueListProps) {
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
            prompt={item.prompt}
            mark={review?.verdict ?? (review?.parked ? "parked" : undefined)}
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
  prompt: string;
  mark: RowMark;
  comments: number;
  current: boolean;
  onOpen(itemId: string): void;
}

const QueueRow = memo(function QueueRow({ id, n, prompt, mark, comments, current, onOpen }: QueueRowProps) {
  const snippet = useMemo(() => oneLine(prompt, ROW_TEXT_MAX), [prompt]);
  return (
    <li>
      <button
        type="button"
        className="queue-row"
        aria-label={queueRowName({ n, snippet, mark, comments })}
        aria-current={current ? "true" : undefined}
        onClick={() => onOpen(id)}
      >
        <span className="queue-row-n tnum">{n}</span>
        <VerdictMark mark={mark} />
        <span className="queue-row-text">{snippet}</span>
        {comments > 0 ? (
          <span className="queue-row-comments tnum">
            <MessageSquare size={12} strokeWidth={1.5} aria-hidden />
            {comments}
          </span>
        ) : null}
      </button>
    </li>
  );
});

/** good and bad differ in shape as well as colour: a tick and a cross. */
function VerdictMark({ mark }: { mark: RowMark }) {
  if (mark === "good") return <Check className="verdict-glyph" data-verdict="good" aria-hidden />;
  if (mark === "bad") return <X className="verdict-glyph" data-verdict="bad" aria-hidden />;
  return (
    <span className="verdict-glyph" aria-hidden="true">
      <span className="dot" data-verdict={mark} />
    </span>
  );
}

function QueueFoot({ counts }: { counts: ReviewCounts }) {
  const share = counts.total === 0 ? 0 : (counts.reviewed / counts.total) * 100;
  return (
    <div className="queue-foot">
      <div className="progress-track" aria-hidden="true">
        <div className="progress-fill" style={{ width: `${share}%` }} />
      </div>
      <div className="tnum mt-2 text-xs text-fg-2">
        {counts.reviewed} of {counts.total} reviewed
      </div>
      <div className="tnum mt-0.5 text-xs text-fg-3">
        {counts.good} good · {counts.bad} bad · {counts.parked} not sure
      </div>
    </div>
  );
}
