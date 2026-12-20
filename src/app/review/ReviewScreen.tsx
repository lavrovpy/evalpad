// The review screen: the queue, the open item and the decision rail. It owns what spans the
// three: the keyboard, the text selection and the comment drafts, the undo toast, and the
// one-column layout below 900px, where the queue is a panel opened from a bar at the top.
// A scoring round uses the same screen with a score rail and the sentence in place of the
// prompt and response; its keys score instead of judging (keys.ts).

import "./review.css";

import { ChevronLeft, ChevronRight, ListFilter, Redo2, Undo2 } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import type { Comment, ReviewAction, ReviewState, TagDef } from "../../contracts/review";
import { makeComment } from "../../core/review/anchor";
import { reduce } from "../../core/review/reducer";
import { countReviews, nextId, prevId, reviewOf, visibleIds } from "../../core/review/selectors";
import { conversationIndex, placeInConversation } from "../../core/session/conversation";
import { useToast } from "../../ui/Toast";
import { useApp } from "../AppContext";
import { newId, now } from "../ids";
import { navigate } from "../route";
import { useSessionApi } from "../SessionContext";
import { canForbid } from "./commentScope";
import type { CommentDraft } from "./Comments";
import { DecisionRail } from "./DecisionRail";
import { readDrafts, withDraft, withoutDraft, writeDrafts, type Draft, type Drafts } from "./drafts";
import { readGuideOpen, writeGuideOpen } from "./guideState";
import { ItemView } from "./ItemView";
import { KeyHint } from "./KeyHint";
import { commandFor, type Command } from "./keys";
import { useNarrow } from "./layout";
import { QUEUE_ID, QueuePane } from "./Queue";
import { placePopover } from "./popover";
import { ScoreItemView } from "./ScoreItemView";
import { ScoreRail } from "./ScoreRail";
import { endRect, selectionInFields, type Field, type FieldTarget } from "./selection";
import { everyItemDecided } from "./status";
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

const storage = () => window.localStorage;

export function ReviewScreen() {
  const { session, dispatch } = useSessionApi();
  const { provider, openSettings } = useApp();
  const toast = useToast();
  const { corpus, state } = session;
  const scoring = corpus.scoring;

  const searchRef = useRef<HTMLInputElement>(null);
  const newTagRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const promptRef = useRef<HTMLDivElement>(null);
  const responseRef = useRef<HTMLDivElement>(null);
  const itemScrollRef = useRef<HTMLElement>(null);
  const workRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const queueButtonRef = useRef<HTMLButtonElement>(null);
  /** Focus to move once the next render is on screen: the element it needs may not exist yet. */
  const focusAfterRender = useRef<(() => void) | null>(null);
  const guideId = useId();
  const narrow = useNarrow();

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

  const sessionId = session.meta.id;
  const [guideOpen, setGuideOpen] = useState(() => readGuideOpen(storage));
  const [drafts, setDrafts] = useState<Drafts>(() => readDrafts(storage, sessionId));
  const [selectionState, setSelection] = useState<SelectionState | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const overlay = narrow && queueOpen;
  // Drafts are per item, so one waits while another item is open. An edit draft whose comment
  // is gone (deleted, or undone) shows no composer.
  const draft = item ? drafts[item.id] : undefined;
  const composer = useMemo(() => (draft && isLive(draft, review?.comments ?? []) ? draft : null), [draft, review]);
  // A selection belongs to the item it was made on, and lapses when another item opens.
  const selection = selectionState && item && selectionState.itemId === item.id && !composer ? selectionState : null;

  useEffect(() => writeDrafts(storage, sessionId, drafts), [sessionId, drafts]);

  useLayoutEffect(() => {
    const run = focusAfterRender.current;
    focusAfterRender.current = null;
    run?.();
  });

  // Each item opens at its top. Keyed on the item alone, so a verdict or a comment does not jump.
  const itemId = item?.id;
  useEffect(() => {
    if (itemScrollRef.current) itemScrollRef.current.scrollTop = 0;
    if (workRef.current) workRef.current.scrollTop = 0;
  }, [itemId]);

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

  /** g, s and a score: decide, then open the next item, or stay on the last one and say so. */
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

  const fieldRegion = (field: Field) => (field === "prompt" ? promptRef.current : responseRef.current);
  const focusComposer = () =>
    itemScrollRef.current?.querySelector<HTMLTextAreaElement>("[data-composer] textarea")?.focus();

  const startDraft = (itemId: string, next: Draft) => {
    setDrafts((current) => withDraft(current, itemId, next));
    focusAfterRender.current = focusComposer;
  };

  const dropDraft = () => {
    if (item) setDrafts((current) => withoutDraft(current, item.id));
  };

  const openComposer = () => {
    if (!selection) return;
    const { itemId, field, start, end } = selection;
    startDraft(itemId, { field, mode: "new", start, end, body: "", suggestion: "", forbid: false });
    setSelection(null);
  };

  /** The keyboard's way to a comment: c on a focused prompt or response quotes all of it. */
  const commentOnWholeField = (field: Field) => {
    if (!item) return;
    const text = field === "prompt" ? item.prompt : item.response;
    startDraft(item.id, { field, mode: "new", start: 0, end: text.length, body: "", suggestion: "", forbid: false });
  };

  const changeDraft = (value: CommentDraft) => {
    if (!item) return;
    setDrafts((current) => {
      const existing = current[item.id];
      return existing ? withDraft(current, item.id, { ...existing, ...pickDraft(value) }) : current;
    });
  };

  const saveComment = (): string | null => {
    if (!item || !composer) return null;
    const at = now();
    const text = composer.field === "prompt" ? item.prompt : item.response;
    let savedId: string;
    if (composer.mode === "new") {
      const comment = makeComment({
        id: newId(),
        field: composer.field,
        text,
        start: composer.start,
        end: composer.end,
        body: composer.body,
        suggestion: composer.suggestion,
        forbid: composer.forbid && canForbid(composer.field, composer.start, composer.end, text),
        now: at,
      });
      if (!comment) {
        return composer.body.trim() === ""
          ? "Say what is wrong here before saving."
          : "The selected passage is empty. Select the text again.";
      }
      perform({ type: "addComment", itemId: item.id, comment, at });
      savedId = comment.id;
    } else {
      const body = composer.body.trim();
      if (body === "") return "Say what is wrong here before saving.";
      const edited = review?.comments.find((c) => c.id === composer.commentId);
      const forbid = composer.forbid && edited !== undefined && canForbid(edited.field, edited.start, edited.end, text);
      perform({
        type: "editComment",
        itemId: item.id,
        commentId: composer.commentId,
        changes: { body, suggestion: composer.suggestion, forbid },
        at,
      });
      savedId = composer.commentId;
    }
    dropDraft();
    window.getSelection()?.removeAllRanges();
    // The saved card replaces the composer, which held the focus.
    focusAfterRender.current = () =>
      itemScrollRef.current?.querySelector<HTMLElement>(`[data-comment-id="${CSS.escape(savedId)}"]`)?.focus();
    return null;
  };

  const cancelComment = () => {
    if (composer) fieldRegion(composer.field)?.focus();
    dropDraft();
  };

  const editComment = (comment: Comment) => {
    if (!item) return;
    startDraft(item.id, {
      field: comment.field,
      mode: "edit",
      commentId: comment.id,
      body: comment.body,
      suggestion: comment.suggestion ?? "",
      forbid: comment.forbid === true,
    });
  };

  const deleteComment = (comment: Comment) => {
    if (!item) return;
    fieldRegion(comment.field)?.focus();
    if (composer?.mode === "edit" && composer.commentId === comment.id) dropDraft();
    perform({ type: "deleteComment", itemId: item.id, commentId: comment.id, at: now() });
  };

  // --- The queue panel (one-column layout) -------------------------------------------------

  const openQueue = () => {
    setQueueOpen(true);
    focusAfterRender.current = () =>
      (navRef.current?.querySelector<HTMLElement>('[aria-current="true"]') ?? searchRef.current)?.focus();
  };

  const closeQueue = useCallback(() => {
    setQueueOpen(false);
    focusAfterRender.current = () => queueButtonRef.current?.focus();
  }, []);

  const afterQueueChoice = useCallback(() => {
    if (narrow) closeQueue();
  }, [narrow, closeQueue]);

  // --- Tags --------------------------------------------------------------------------------

  const toggleTag = (tag: TagDef) => {
    if (item) perform({ type: "toggleTag", itemId: item.id, tagId: tag.id, at: now() });
  };

  // The reducer moves or clears the queue's tag filter as part of the undoable step.
  const renameTag = (tag: TagDef, name: string) => {
    perform({ type: "renameTag", tagId: tag.id, name, at: now() });
  };

  const deleteTag = (tag: TagDef) => {
    perform({ type: "deleteTag", tagId: tag.id, at: now() });
  };

  // --- Keyboard ----------------------------------------------------------------------------

  const focusSearch = () => {
    searchRef.current?.focus();
    searchRef.current?.select();
  };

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
      case "score": {
        if (!item || !scoring) return;
        const { min, max } = scoring.scale;
        if (command.value < min || command.value > max) {
          toast({ message: `Scores run from ${String(min)} to ${String(max)}.` });
          return;
        }
        decideAndMove({ type: "score", itemId: item.id, score: command.value, at: now() });
        return;
      }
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
      case "comment": {
        const focused = (["prompt", "response"] as const).find((field) => document.activeElement === fieldRegion(field));
        if (composer) focusComposer();
        else if (selection) openComposer();
        else if (focused) commentOnWholeField(focused);
        // A round has one sentence to comment on, so c needs no focus first.
        else if (scoring) commentOnWholeField("response");
        else toast({ message: "Select text in the prompt or the response first, or Tab to one and press c." });
        return;
      }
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
        if (narrow && !queueOpen) {
          setQueueOpen(true);
          focusAfterRender.current = focusSearch;
        } else {
          focusSearch();
        }
        return;
      case "guide":
        toggleGuide();
        return;
      case "export":
        navigate({ screen: "export", sessionId });
        return;
    }
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    if (document.querySelector('[data-slot="dialog-content"]')) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    // Base UI's checkbox is a span with role="checkbox", not an input, but takes keys like one.
    const inField =
      target !== null && (target.isContentEditable || target.matches('input, textarea, select, [role="checkbox"]'));

    if (event.key === "Escape") {
      if (inField) target.blur();
      else if (overlay) closeQueue();
      else if (composer) cancelComment();
      else if (selection) window.getSelection()?.removeAllRanges();
      return;
    }
    if (inField) return;

    const command = commandFor(event, scoring ? "score" : "verdict");
    // The queue panel covers the item: only its own search key works while it is open.
    if (!command || (overlay && command.type !== "search")) return;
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
  const position =
    placeInView >= 0 ? `${placeInView + 1} of ${visible.length}` : `not in this view · ${visible.length} shown`;

  const stepButton = (direction: 1 | -1) => {
    const previous = direction === -1;
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={(previous ? steps.prev : steps.next) === null}
        aria-keyshortcuts={previous ? "k ArrowLeft" : "j ArrowRight"}
        onClick={() => move(direction)}
      >
        {previous ? <ChevronLeft aria-hidden /> : null}
        {previous ? "Previous" : "Next"}
        <KeyHint>{previous ? "k" : "j"}</KeyHint>
        {previous ? null : <ChevronRight aria-hidden />}
      </Button>
    );
  };

  return (
    <div className="review">
      <h1 className="sr-only">Review of {session.meta.name}</h1>
      {narrow ? (
        <div className="queue-bar" inert={overlay}>
          <Button
            ref={queueButtonRef}
            variant="outline"
            size="sm"
            aria-expanded={overlay}
            aria-controls={QUEUE_ID}
            onClick={openQueue}
          >
            <ListFilter aria-hidden />
            Queue
          </Button>
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground tabular-nums">{position}</span>
          {stepButton(-1)}
          {stepButton(1)}
        </div>
      ) : null}

      <QueuePane
        corpus={corpus}
        state={state}
        itemsById={itemsById}
        visible={visible}
        openId={item?.id}
        counts={counts}
        scoring={scoring !== undefined}
        provider={provider}
        searchRef={searchRef}
        navRef={navRef}
        narrow={narrow}
        open={overlay}
        onChoose={afterQueueChoice}
        onClose={closeQueue}
        dispatch={dispatch}
        openSettings={openSettings}
      />

      <div ref={workRef} className="work" inert={overlay}>
        <main ref={itemScrollRef} className="item-scroll">
          <div className="item-inner">
            {item && scoring ? (
              <ScoreItemView
                item={item}
                total={corpus.items.length}
                comments={review?.comments ?? []}
                composer={composer}
                responseRef={responseRef}
                onDraftComment={changeDraft}
                onSaveComment={saveComment}
                onCancelComment={cancelComment}
                onEditComment={editComment}
                onDeleteComment={deleteComment}
              />
            ) : item && place ? (
              <ItemView
                item={item}
                conversation={item.conversationId === undefined ? undefined : corpus.conversations[item.conversationId]}
                place={place}
                comments={review?.comments ?? []}
                composer={composer}
                promptRef={promptRef}
                responseRef={responseRef}
                onDraftComment={changeDraft}
                onSaveComment={saveComment}
                onCancelComment={cancelComment}
                onEditComment={editComment}
                onDeleteComment={deleteComment}
              />
            ) : (
              <div className="text-sm text-muted-foreground">This session has no items.</div>
            )}
          </div>
        </main>

        <aside className="rail" aria-label="Decision">
          {item && review && scoring ? (
            <ScoreRail
              scoring={scoring}
              review={review}
              warnings={corpus.warnings}
              onScore={(score) => perform({ type: "score", itemId: item.id, score, at: now() })}
            />
          ) : item && review ? (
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
              onCreateTag={(name, apply) =>
                perform({ type: "createTag", tagId: newId(), name, ...(apply ? { itemId: item.id } : {}), at: now() })
              }
              onRenameTag={renameTag}
              onDeleteTag={deleteTag}
              onNote={(note) => dispatch({ type: "setNote", itemId: item.id, note, at: now() })}
            />
          ) : null}
        </aside>

        <div className="item-footer">
          {narrow ? null : (
            <>
              {stepButton(-1)}
              {stepButton(1)}
              <span className="ml-2 truncate text-xs text-muted-foreground tabular-nums">{position}</span>
            </>
          )}
          <div className="flex min-w-0 flex-1 justify-center">
            {everyItemDecided(counts) ? (
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <span className="truncate">
                  {scoring ? "every sentence is scored" : "every item has a verdict or is set aside"}
                </span>
                <Button
                  variant="link"
                  className="h-auto shrink-0 p-0 text-xs underline"
                  onClick={() => navigate({ screen: "export", sessionId })}
                >
                  Open the export
                </Button>
              </span>
            ) : null}
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={state.undo.length === 0}
            aria-keyshortcuts="z Meta+z Control+z"
            onClick={() => perform({ type: "undo" })}
          >
            <Undo2 aria-hidden />
            Undo
            <KeyHint>z</KeyHint>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={state.redo.length === 0}
            aria-keyshortcuts="Shift+z Meta+Shift+z Control+Shift+z"
            onClick={() => perform({ type: "redo" })}
          >
            <Redo2 aria-hidden />
            Redo
            <KeyHint>⇧Z</KeyHint>
          </Button>
        </div>
      </div>

      {selection && !overlay ? (
        <Button
          size="sm"
          className="fixed z-40 shadow-md"
          style={{ top: selection.top, left: selection.left }}
          aria-keyshortcuts="c"
          // Keeps the selection: a mousedown on a button would otherwise clear it.
          onMouseDown={(event) => event.preventDefault()}
          // A tap can clear the selection before its click arrives, so a touch opens on release.
          onPointerUp={(event) => {
            if (event.pointerType !== "mouse") openComposer();
          }}
          onClick={openComposer}
        >
          Comment
          <KeyHint>c</KeyHint>
        </Button>
      ) : null}
    </div>
  );
}

function isLive(draft: Draft, comments: Comment[]): boolean {
  return draft.mode === "new" || comments.some((comment) => comment.id === draft.commentId);
}

function pickDraft({ body, suggestion, forbid }: CommentDraft): CommentDraft {
  return { body, suggestion, forbid };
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
