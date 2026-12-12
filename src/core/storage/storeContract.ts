// Behaviour every SessionStore must have. Imported by the test files of both stores.

import { describe, expect, it } from "vitest";
import type { ParseResult } from "../../contracts/items";
import { SessionChangedError, type Session, type SessionStore } from "../../contracts/session";
import { createSession } from "../session/create";

const result: ParseResult = {
  format: "openai-messages",
  conversations: [{ id: "c1", title: "Refund policy", system: "You are a support agent." }],
  items: [
    { prompt: "Can I get a refund?", response: "Within 30 days.", conversationId: "c1" },
    { prompt: "And after 30 days?", response: "Store credit only.", conversationId: "c1" },
  ],
  warnings: [{ code: "bad-record", message: "Skipped 1 record.", count: 1 }],
};

export function makeSession(id: string, now: string): Session {
  return createSession({ id, name: `Session ${id}`, now, result });
}

export function describeSessionStore(name: string, makeStore: () => SessionStore): void {
  describe(`${name} as a SessionStore`, () => {
    it("loads a created session exactly as it was written", async () => {
      const store = makeStore();
      const session = makeSession("a", "2026-12-01T10:00:00.000Z");
      await store.create(session);
      expect(await store.load("a")).toEqual(session);
    });

    it("returns null for an unknown id", async () => {
      expect(await makeStore().load("missing")).toBeNull();
    });

    it("saveState replaces the state and meta and leaves the corpus alone", async () => {
      const store = makeStore();
      const session = makeSession("a", "2026-12-01T10:00:00.000Z");
      await store.create(session);

      const itemId = session.corpus.items[0]?.id ?? "";
      const meta = {
        ...session.meta,
        updatedAt: "2026-12-01T11:00:00.000Z",
        counts: { ...session.meta.counts, reviewed: 1, bad: 1 },
      };
      const state = {
        ...session.state,
        reviews: { [itemId]: { verdict: "bad" as const, tags: [], comments: [] } },
      };
      await store.saveState(meta, state);

      const loaded = await store.load("a");
      expect(loaded?.meta).toEqual(meta);
      expect(loaded?.state).toEqual(state);
      expect(loaded?.corpus).toEqual(session.corpus);
    });

    it("saveState rejects with an Error for an unknown session", async () => {
      const store = makeStore();
      const session = makeSession("ghost", "2026-12-01T10:00:00.000Z");
      await expect(store.saveState(session.meta, session.state)).rejects.toBeInstanceOf(Error);
      expect(await store.load("ghost")).toBeNull();
    });

    it("saveState with an expected updatedAt writes only over that version, and rejects otherwise", async () => {
      const store = makeStore();
      const session = makeSession("a", "2026-12-01T10:00:00.000Z");
      await store.create(session);

      // Another tab saved first, from the version both tabs loaded.
      const theirs = { ...session.meta, updatedAt: "2026-12-01T10:05:00.000Z" };
      await store.saveState(theirs, session.state, "2026-12-01T10:00:00.000Z");
      const mine = { ...session.meta, name: "Renamed in a stale tab", updatedAt: "2026-12-01T10:06:00.000Z" };
      await expect(store.saveState(mine, session.state, "2026-12-01T10:00:00.000Z")).rejects.toBeInstanceOf(
        SessionChangedError,
      );

      expect((await store.load("a"))?.meta).toEqual(theirs);
    });

    it("lists metas with the most recently updated first", async () => {
      const store = makeStore();
      await store.create(makeSession("old", "2026-12-01T10:00:00.000Z"));
      await store.create(makeSession("new", "2026-12-03T10:00:00.000Z"));
      await store.create(makeSession("mid", "2026-12-02T10:00:00.000Z"));
      expect((await store.list()).map((m) => m.id)).toEqual(["new", "mid", "old"]);
    });

    it("moves a session to the top of the list when its state is saved", async () => {
      const store = makeStore();
      const first = makeSession("first", "2026-12-01T10:00:00.000Z");
      await store.create(first);
      await store.create(makeSession("second", "2026-12-02T10:00:00.000Z"));
      await store.saveState({ ...first.meta, updatedAt: "2026-12-05T10:00:00.000Z" }, first.state);
      expect((await store.list()).map((m) => m.id)).toEqual(["first", "second"]);
    });

    it("removes a session and only that session", async () => {
      const store = makeStore();
      await store.create(makeSession("a", "2026-12-01T10:00:00.000Z"));
      await store.create(makeSession("b", "2026-12-02T10:00:00.000Z"));
      await store.remove("a");
      expect(await store.load("a")).toBeNull();
      expect((await store.list()).map((m) => m.id)).toEqual(["b"]);
      expect(await store.load("b")).not.toBeNull();
    });

    it("removing an unknown id is not an error", async () => {
      await expect(makeStore().remove("missing")).resolves.toBeUndefined();
    });
  });
}
