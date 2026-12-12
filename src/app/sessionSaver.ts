// Writes one tab's review state to the store. Two tabs can hold the same session, and each
// save writes the whole state, so a write names the version this tab loaded or last wrote and
// the store refuses it once another tab has saved: that would erase the other tab's work.

import { SessionChangedError, type Session, type SessionStore } from "../contracts/session";

export const CHANGED_ELSEWHERE = "This session changed in another tab. Reload to continue.";

export interface SessionSaver {
  /** Rejects when the write fails, or with CHANGED_ELSEWHERE once another tab wrote first. */
  save(session: Pick<Session, "meta" | "state">): Promise<void>;
  /** True once another tab's change was found. Nothing is written after that. */
  readonly conflicted: boolean;
  /**
   * The stored versions (meta.updatedAt) this tab's work rests on: the one it loaded or last
   * wrote, and the ones its pending writes will leave.
   */
  readonly versions: string[];
}

/** `loadedAt` is the stored meta.updatedAt this tab loaded, before any unsaved work it restored. */
export function createSessionSaver(store: SessionStore, loadedAt: string): SessionSaver {
  let known = loadedAt;
  let conflicted = false;
  let tail: Promise<unknown> | null = null;
  let pending: string[] = [];

  const write = async ({ meta, state }: Pick<Session, "meta" | "state">) => {
    if (conflicted) throw new Error(CHANGED_ELSEWHERE);
    try {
      await store.saveState(meta, state, known);
    } catch (error) {
      if (!(error instanceof SessionChangedError)) throw error;
      conflicted = true;
      throw new Error(CHANGED_ELSEWHERE, { cause: error });
    }
    known = meta.updatedAt;
  };

  return {
    save(session) {
      // One write at a time, or the second would name a version the first is replacing.
      // With none in flight the write starts now, not a tick later: the home screen lists
      // sessions in the same commit that unmounts the review, and must read this write.
      const version = session.meta.updatedAt;
      pending = [...pending, version];
      const run = tail ? tail.then(() => write(session)) : write(session);
      const settled = run.catch(() => undefined);
      tail = settled;
      void settled.then(() => {
        pending = pending.filter((v) => v !== version);
        if (tail === settled) tail = null;
      });
      return run;
    },
    get conflicted() {
      return conflicted;
    },
    get versions() {
      return [known, ...pending];
    },
  };
}
