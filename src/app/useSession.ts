// Loads one session and keeps it saved. Every review action goes through the pure
// reducer; the new state is written to the store shortly after, and at once when the tab
// is hidden or the screen unmounts, so a reload never loses a label or an undo step.

import { useCallback, useEffect, useRef, useState } from "react";

import { APP_NAME } from "../brand";
import type { ReviewAction } from "../contracts/review";
import type { Session, SessionStore } from "../contracts/session";
import { reduce } from "../core/review/reducer";
import { countReviews } from "../core/review/selectors";
import { now } from "./ids";
import { createSessionSaver, type SessionSaver } from "./sessionSaver";

export type SessionStatus = "loading" | "ready" | "missing" | "error";

export interface SessionHandle {
  status: SessionStatus;
  session: Session | null;
  dispatch(action: ReviewAction): void;
  rename(name: string): void;
  /** Set when the last save failed, for example when the browser's storage is full. */
  saveError: string | null;
}

const SAVE_DELAY_MS = 200;

const unsavedKey = (sessionId: string) => `${APP_NAME}:unsaved:${sessionId}`;

/** What the page keeps on leaving: its latest work, and the stored versions that work rests on. */
interface Stash extends Pick<Session, "meta" | "state"> {
  versions: string[];
}

/**
 * A page that is being unloaded loses any IndexedDB write it starts, so a change made just
 * before a reload or a closed tab would never reach the store. It is kept in localStorage,
 * which writes at once, and the next load takes it back while the store still holds a
 * version the work rests on, or the stash's own. Any other version means another tab saved
 * in between, and the stash would erase that tab's work.
 */
function stashUnsaved(session: Session, versions: string[]): void {
  try {
    const stash: Stash = { meta: session.meta, state: session.state, versions };
    localStorage.setItem(unsavedKey(session.meta.id), JSON.stringify(stash));
  } catch {
    /* storage full or blocked: the store's own write is the only attempt */
  }
}

/** Removes a session's stash. A deleted session must not leave its quotes and notes behind. */
export function discardUnsaved(sessionId: string): void {
  try {
    localStorage.removeItem(unsavedKey(sessionId));
  } catch {
    /* storage blocked: there is no stash to remove */
  }
}

function takeUnsaved(loaded: Session): Session {
  try {
    const key = unsavedKey(loaded.meta.id);
    const raw = localStorage.getItem(key);
    if (raw === null) return loaded;
    localStorage.removeItem(key);
    const stashed = JSON.parse(raw) as Stash;
    const stored = loaded.meta.updatedAt;
    return stashed.meta.updatedAt === stored || stashed.versions.includes(stored)
      ? { ...loaded, meta: stashed.meta, state: stashed.state }
      : loaded;
  } catch {
    return loaded;
  }
}

export function useSession(store: SessionStore, sessionId: string): SessionHandle {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The latest session, readable from event handlers and timers without a stale closure.
  const latest = useRef<Session | null>(null);
  const dirty = useRef(false);
  /** Writes started and not yet settled: an unload loses them too. */
  const saving = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saver = useRef<SessionSaver | null>(null);

  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const current = latest.current;
    const writer = saver.current;
    if (!current || !writer || !dirty.current) return;
    dirty.current = false;
    saving.current += 1;
    writer
      .save(current)
      .then(
        () => setSaveError(null),
        (error: unknown) => {
          // After another tab's change, a retry would fail the same way.
          if (!writer.conflicted) dirty.current = true;
          setSaveError(error instanceof Error ? error.message : "The browser refused to save.");
        },
      )
      .finally(() => {
        saving.current -= 1;
      });
  }, []);

  const commit = useCallback(
    (next: Session) => {
      latest.current = next;
      dirty.current = true;
      setSession(next);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );

  // The caller mounts this hook once per session id (a keyed component), so the state
  // starts at "loading" for every session and the effect only has to load.
  useEffect(() => {
    let cancelled = false;
    store.load(sessionId).then(
      (loaded) => {
        if (cancelled) return;
        const restored = loaded ? takeUnsaved(loaded) : null;
        if (loaded) saver.current = createSessionSaver(store, loaded.meta.updatedAt);
        latest.current = restored;
        setSession(restored);
        setStatus(restored ? "ready" : "missing");
        if (restored !== loaded) {
          dirty.current = true;
          flush();
        }
      },
      () => {
        if (!cancelled) setStatus("error");
      },
    );
    return () => {
      cancelled = true;
      flush();
    };
  }, [store, sessionId, flush]);

  useEffect(() => {
    const leave = () => {
      const current = latest.current;
      if (current && saver.current && (dirty.current || saving.current > 0)) {
        stashUnsaved(current, saver.current.versions);
      }
      flush();
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") leave();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", leave);
    };
  }, [flush]);

  const dispatch = useCallback(
    (action: ReviewAction) => {
      const current = latest.current;
      if (!current) return;
      const state = reduce(current.state, action);
      if (state === current.state) return;
      commit({
        ...current,
        state,
        meta: { ...current.meta, updatedAt: now(), counts: countReviews(current.corpus, state) },
      });
    },
    [commit],
  );

  const rename = useCallback(
    (name: string) => {
      const current = latest.current;
      const trimmed = name.trim();
      if (!current || trimmed === "" || trimmed === current.meta.name) return;
      commit({ ...current, meta: { ...current.meta, name: trimmed, updatedAt: now() } });
    },
    [commit],
  );

  return { status, session, dispatch, rename, saveError };
}
