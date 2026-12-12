// An in-memory SessionStore for tests and for a browser with no IndexedDB. Copies on the way
// in and out so a caller that mutates a session cannot change what is stored.

import { SessionChangedError, type Session, type SessionMeta, type SessionStore } from "../../contracts/session";

export function createMemoryStore(): SessionStore {
  const sessions = new Map<string, Session>();

  return {
    list() {
      const metas = [...sessions.values()].map((s) => structuredClone(s.meta));
      return Promise.resolve(metas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
    },
    load(id) {
      const session = sessions.get(id);
      return Promise.resolve(session ? structuredClone(session) : null);
    },
    create(session) {
      sessions.set(session.meta.id, structuredClone(session));
      return Promise.resolve();
    },
    saveState(meta: SessionMeta, state, expectedUpdatedAt) {
      const existing = sessions.get(meta.id);
      if (!existing) return Promise.reject(new Error(`Cannot save state: no session "${meta.id}".`));
      if (expectedUpdatedAt !== undefined && existing.meta.updatedAt !== expectedUpdatedAt) {
        return Promise.reject(new SessionChangedError(meta.id));
      }
      sessions.set(meta.id, {
        meta: structuredClone(meta),
        corpus: existing.corpus,
        state: structuredClone(state),
      });
      return Promise.resolve();
    },
    remove(id) {
      sessions.delete(id);
      return Promise.resolve();
    },
  };
}
