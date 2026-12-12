// The review screen: the queue, the open item and the decision rail. It owns what spans the
// three: the keyboard, the text selection and the comment composer, and the undo toast.

import "./review.css";

import { ChevronLeft, ChevronRight, Redo2, Undo2 } from "lucide-react";
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from "react";

import type { Comment, ReviewAction, ReviewState, TagDef } from "../../contracts/review";
import { makeComment } from "../../core/review/anchor";
import { reduce } from "../../core/review/reducer";
import { countReviews, nextId, prevId, reviewOf, visibleIds } from "../../core/review/selectors";
import { useToast } from "../../ui/Toast";
import { useApp } from "../AppContext";
import { newId, now } from "../ids";
import { navigate } from "../route";
import { useSessionApi } from "../SessionContext";
import type { CommentDraft } from "./Comments";
import { conversationIndex, placeInConversation } from "./conversation";
import { DecisionRail } from "./DecisionRail";
import { readGuideOpen, writeGuideOpen } from "./guideState";
import { ItemView, type FieldComposer } from "./ItemView";
import { KeyHint } from "./KeyHint";
import { commandFor, type Command } from "./keys";
import { QueuePane } from "./Queue";
import { placePopover } from "./popover";
import { endRect, selectionInFields, type Field, type FieldTarget } from "./selection";
import { toastFor } from "./undoToast";

/** The floating Comment button, measured: it is placed before it renders. */
const POPOVER_SIZE = { width: 112, height: 28 };

interface SelectionState {
  itemId: string;
  field: Field;
  start: number;
  end: number;
  top: number;
  left: number;
}

type ComposerState = FieldComposer & { itemId: string };

const storage = () => window.localStorage;

export function ReviewScreen() {
  const { session, dispatch } = useSessionApi();
  const { provider, openSettings } = useApp();
  const toast = useToast();
  const { corpus, state } = session;

  const searchRef = useRef<HTMLInputElement>(null);
  const newTagRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const responseRef = useRef<HTMLDivElement>(null);
  const guideId = useId();

  const itemsById = useMemo(() => new Map(corpus.items.map((item) => [item.id, item])), [corpus]);
  const conversations = useMemo(() => conversationIndex(corpus.items), [corpus]);
  const visible = useMemo(() => visibleIds(corpus, state), [corpus, state]);
  const counts = useMemo(() => countReviews(corpus, state), [corpus, state]);

  // The open item: the cursor, or the first visible item when the cursor is missing or unknown.
  const cursorItem = state.cursor === undefined ? undefined : itemsById.get(state.cursor);
  const fallbackId = visible[0] ?? corpus.items[0]?.id;
  const item = cursorItem ?? (fallbackId === undefined ? undefined : itemsById.get(fallbackId));

  useEffect(() => {
    if (!cursorItem && fallbackId !== undefined) dispatch({ type: "setCursor", itemId: fallbackId });
  }, [cursorItem, fallbackId, dispatch]);

  const review = item ? reviewOf(state, item.id) : undefined;
  const steps = useMemo(
    () => ({
      next: item ? nextId(corpus, state, item.id) : null,
      prev: item ? prevId(corpus, state, item.id) : null,
    }),
    [corpus, state, item],
  );
  const place = useMemo(() => (item ? placeInConversation(conversations, item) : null), [conversations, item]);

  const [guideOpen, setGuideOpen] = useState(() => readGuideOpen(storage));
  const [composerState, setComposer] = useState<ComposerState | null>(null);
  const [selectionState, setSelection] = useState<SelectionState | null>(null);
  // Both belong to the item they were made on, and lapse when another item opens.
  const composer = composerState && item && composerState.itemId === item.id ? composerState : null;
  const selection = selectionState && item && selectionState.itemId === item.id && !composer ? selectionState : null;

  // --- Review steps and the undo toast ---------------------------------------------------

  const numberOf = (itemId: string) => itemsById.get(itemId)?.n;

  /** Dispatches, and reads what the step did from the undo entry the reducer records for it. */
  const step = (action: ReviewAction): { next: ReviewState; message: string | null } => {
    const next = reduce(state, action);
    dispatch(action);
    return { next, message: toastFor(state, next, action, numberOf) };
  };

  const announce = (message: string | null, action: ReviewAction, extra?: string) => {
    const text = [message, extra].filter(Boolean).join(". ");
    if (text === "") return;
    if (message === null) {
      toast({ message: text });
      return;
    }
    toast({
      message: text,
      action:
        action.type === "undo"
          ? { label: "Redo", run: () => dispatch({ type: "redo" }) }
          : { label: "Undo", run: () => dispatch({ type: "undo" }) },
    });
  };

  const perform = (action: ReviewAction): ReviewState => {
    const { next, message } = step(action);
    announce(message, action);
    return next;
  };

  /** g and s: decide, then open the next item, or stay on the last one and say so. */
  const decideAndMove = (action: ReviewAction) => {
    if (!item) return;
    const { next, message } = step(action);
    const following = nextId(corpus, next, item.id);
    if (following !== null) dispatch({ type: "setCursor", itemId: following });
    announce(message, action, following === null ? "That was the last item." : undefined);
  };

  const move = (direction: 1 | -1) => {
    const target = direction === 1 ? steps.next : steps.prev;
    if (target !== null) dispatch({ type: "setCursor", itemId: target });
    else toast({ message: direction === 1 ? "That was the last item." : "This is the first item." });
  };

  const toggleGuide = () => {
    const open = !guideOpen;
    setGuideOpen(open);
    writeGuideOpen(storage, open);
    if (open) requestAnimationFrame(() => document.getElementById(guideId)?.scrollIntoView({ block: "nearest" }));
  };

  // --- Comments --------------------------------------------------------------------------

  const openComposer = () => {
    if (!selection) return;
    const { itemId, field, start, end } = selection;
    setComposer({ itemId, field, mode: "new", start, end });
    setSelection(null);
  };

  const saveComment = (draft: CommentDraft): string | null => {
    if (!item || !composer) return null;
    const at = now();
    const forbid = composer.field === "response" && draft.forbid;
    if (composer.mode === "new") {
      const comment = makeComment({
        id: newId(),
        field: composer.field,
        text: composer.field === "prompt" ? item.prompt : item.response,
        start: composer.start,
        end: composer.end,
        body: draft.body,
        suggestion: draft.suggestion,
        forbid,
        now: at,
      });
      if (!comment) {
        return draft.body.trim() === ""
          ? "Say what is wrong here before saving."
          : "The selected passage is empty. Select the text again.";
      }
      perform({ type: "addComment", itemId: item.id, comment, at });
    } else {
      const body = draft.body.trim();
      if (body === "") return "Say what is wrong here before saving.";
      perform({
        type: "editComment",
        itemId: item.id,
        commentId: composer.commentId,
        changes: { body, suggestion: draft.suggestion, forbid },
        at,
      });
    }
    setComposer(null);
    window.getSelection()?.removeAllRanges();
    return null;
  };

  const editComment = (comment: Comment) => {
    if (item) setComposer({ itemId: item.id, field: comment.field, mode: "edit", commentId: comment.id });
  };

  const deleteComment = (comment: Comment) => {
    if (!item) return;
    if (composer?.mode === "edit" && composer.commentId === comment.id) setComposer(null);
    perform({ type: "deleteComment", itemId: item.id, commentId: comment.id, at: now() });
  };

  // --- Tags --------------------------------------------------------------------------------

  const toggleTag = (tag: TagDef) => {
    if (item) perform({ type: "toggleTag", itemId: item.id, tagId: tag.id, at: now() });
  };

  const deleteTag = (tag: TagDef) => {
    perform({ type: "deleteTag", tagId: tag.id, at: now() });
    if (state.view.tag === tag.id) dispatch({ type: "setView", view: { tag: null } });
  };

  // --- Keyboard ----------------------------------------------------------------------------

  const runCommand = (command: Command) => {
    switch (command.type) {
      case "good":
        if (item) decideAndMove({ type: "verdict", itemId: item.id, verdict: "good", at: now() });
        return;
      case "bad":
        if (item) perform({ type: "verdict", itemId: item.id, verdict: "bad", at: now() });
        return;
      case "notSure":
        if (item) decideAndMove({ type: "park", itemId: item.id, parked: true, at: now() });
        return;
      case "tag": {
        const tag = state.tags[command.index];
        if (tag) toggleTag(tag);
        else toast({ message: `There is no tag ${command.index + 1} yet. Press t to name one.` });
        return;
      }
      case "newTag":
        newTagRef.current?.focus();
        return;
      case "note":
        noteRef.current?.focus();
        return;
      case "comment":
        if (composer) document.querySelector<HTMLTextAreaElement>("[data-composer] textarea")?.focus();
        else if (selection) openComposer();
        else toast({ message: "Select text in the prompt or the response first." });
        return;
      case "next":
        move(1);
        return;
      case "prev":
        move(-1);
        return;
      case "undo":
      case "redo":
        perform({ type: command.type });
        return;
      case "search":
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      case "guide":
        toggleGuide();
        return;
      case "export":
        navigate({ screen: "export", sessionId: session.meta.id });
        return;
    }
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (document.querySelector("dialog[open]")) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    const inField = target !== null && (target.isContentEditable || target.matches("input, textarea, select"));

    if (event.key === "Escape") {
      if (inField) target.blur();
      else if (composer) setComposer(null);
      else if (selection) window.getSelection()?.removeAllRanges();
      return;
    }
    if (inField) return;

    const command = commandFor(event);
    if (!command) return;
    event.preventDefault();
    // Holding a key down walks the queue; it must not label item after item.
    if (event.repeat && command.type !== "next" && command.type !== "prev") return;
    runCommand(command);
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // --- Selection ---------------------------------------------------------------------------

  const readSelection = useEffectEvent(() => {
    const targets: FieldTarget[] = [];
    if (item && promptRef.current) targets.push({ field: "prompt", container: promptRef.current, text: item.prompt });
    if (item && responseRef.current) {
      targets.push({ field: "response", container: responseRef.current, text: item.response });
    }
    const found = item && !composer ? selectionInFields(document.getSelection(), targets) : null;
    if (!item || !found) {
      setSelection(null);
      return;
    }
    const position = placePopover(endRect(found.range), POPOVER_SIZE, { width: window.innerWidth, height: window.innerHeight });
    const next: SelectionState = { itemId: item.id, field: found.field, start: found.start, end: found.end, ...position };
    setSelection((previous) => (previous && sameSelection(previous, next) ? previous : next));
  });

  useEffect(() => {
    // While the mouse is down the selection is still being dragged: show the button on release.
    let pointerDown = false;
    const onDown = (event: MouseEvent) => {
      if (event.button === 0) pointerDown = true;
    };
    const onUp = () => {
      pointerDown = false;
      readSelection();
    };
    const onChange = () => {
      if (!pointerDown || document.getSelection()?.isCollapsed) readSelection();
    };
    const onMove = () => readSelection();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("mouseup", onUp);
    document.addEventListener("selectionchange", onChange);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("mouseup", onUp);
      document.removeEventListener("selectionchange", onChange);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, []);

  // --- Layout ------------------------------------------------------------------------------

  const placeInView = item ? visible.indexOf(item.id) : -1;

  return (
    <div className="review">
      <QueuePane
        corpus={corpus}
        state={state}
        itemsById={itemsById}
        visible={visible}
        openId={item?.id}
        counts={counts}
        provider={provider}
        searchRef={searchRef}
        dispatch={dispatch}
        openSettings={openSettings}
      />

      <div className="work">
        <main className="item-scroll">
          <div className="item-inner">
            {item && place ? (
              <ItemView
                item={item}
                conversation={item.conversationId === undefined ? undefined : corpus.conversations[item.conversationId]}
                place={place}
                comments={review?.comments ?? []}
                composer={composer}
                promptRef={promptRef}
                responseRef={responseRef}
                onSaveComment={saveComment}
                onCancelComment={() => setComposer(null)}
                onEditComment={editComment}
                onDeleteComment={deleteComment}
              />
            ) : (
              <div className="text-sm text-fg-2">This session has no items.</div>
            )}
          </div>
        </main>

        <aside className="rail" aria-label="Decision">
          {item && review ? (
            <DecisionRail
              item={item}
              review={review}
              corpus={corpus}
              state={state}
              newTagRef={newTagRef}
              noteRef={noteRef}
              guideId={guideId}
              guideOpen={guideOpen}
              onToggleGuide={toggleGuide}
              onVerdict={(verdict) => perform({ type: "verdict", itemId: item.id, verdict, at: now() })}
              onPark={(parked) => perform({ type: "park", itemId: item.id, parked, at: now() })}
              onToggleTag={toggleTag}
              onCreateTag={(name) => perform({ type: "createTag", tagId: newId(), name, itemId: item.id, at: now() })}
              onRenameTag={(tag, name) => {
                const before = state;
                return perform({ type: "renameTag", tagId: tag.id, name, at: now() }) !== before;
              }}
              onDeleteTag={deleteTag}
              onNote={(note) => dispatch({ type: "setNote", itemId: item.id, note, at: now() })}
            />
          ) : null}
        </aside>

        <div className="item-footer">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={steps.prev === null}
            aria-keyshortcuts="k ArrowLeft"
            onClick={() => move(-1)}
          >
            <ChevronLeft aria-hidden />
            Previous
            <KeyHint>k</KeyHint>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={steps.next === null}
            aria-keyshortcuts="j ArrowRight"
            onClick={() => move(1)}
          >
            Next
            <KeyHint>j</KeyHint>
            <ChevronRight aria-hidden />
          </button>
          <span className="tnum ml-2 truncate text-xs text-fg-3">
            {placeInView >= 0 ? `${placeInView + 1} of ${visible.length}` : `not in this view · ${visible.length} shown`}
          </span>
          <div className="flex-1" />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={state.undo.length === 0}
            aria-keyshortcuts="z Meta+z Control+z"
            onClick={() => perform({ type: "undo" })}
          >
            <Undo2 aria-hidden />
            Undo
            <KeyHint>z</KeyHint>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={state.redo.length === 0}
            aria-keyshortcuts="Shift+z Meta+Shift+z Control+Shift+z"
            onClick={() => perform({ type: "redo" })}
          >
            <Redo2 aria-hidden />
            Redo
            <KeyHint>⇧Z</KeyHint>
          </button>
        </div>
      </div>

      {selection ? (
        <button
          type="button"
          className="btn btn-primary btn-sm comment-pop"
          style={{ top: selection.top, left: selection.left }}
          aria-keyshortcuts="c"
          // Keeps the selection: a mousedown on a button would otherwise clear it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={openComposer}
        >
          Comment
          <KeyHint>c</KeyHint>
        </button>
      ) : null}
    </div>
  );
}

function sameSelection(a: SelectionState, b: SelectionState): boolean {
  return (
    a.itemId === b.itemId &&
    a.field === b.field &&
    a.start === b.start &&
    a.end === b.end &&
    a.top === b.top &&
    a.left === b.left
  );
}
