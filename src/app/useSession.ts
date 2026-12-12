// Loads one session and keeps it saved. Every review action goes through the pure
// reducer; the new state is written to the store shortly after, and at once when the tab
// is hidden or the screen unmounts, so a reload never loses a label or an undo step.

import { useCallback, useEffect, useRef, useState } from "react";

import type { ReviewAction } from "../contracts/review";
import type { Session, SessionStore } from "../contracts/session";
import { reduce } from "../core/review/reducer";
import { countReviews } from "../core/review/selectors";
import { now } from "./ids";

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

export function useSession(store: SessionStore, sessionId: string): SessionHandle {
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // The latest session, readable from event handlers and timers without a stale closure.
  const latest = useRef<Session | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const current = latest.current;
    if (!current || !dirty.current) return;
    dirty.current = false;
    store.saveState(current.meta, current.state).then(
      () => setSaveError(null),
      (error: unknown) => {
        dirty.current = true;
        setSaveError(error instanceof Error ? error.message : "The browser refused to save.");
      },
    );
  }, [store]);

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
        latest.current = loaded;
        setSession(loaded);
        setStatus(loaded ? "ready" : "missing");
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
    const onHide = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flush);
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
