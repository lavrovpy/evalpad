import { describe, expect, it } from "vitest";

import type { Session } from "../contracts/session";
import { initialReviewState } from "../core/review/initialState";
import { createMemoryStore } from "../core/storage/memoryStore";
import { CHANGED_ELSEWHERE, createSessionSaver } from "./sessionSaver";

// Invented: a review of the chat assistant of Quillmere Ferries, which does not exist.
const LOADED_AT = "2026-12-01T09:00:00.000Z";

function ferrySession(): Session {
  return {
    meta: {
      id: "ferry",
      name: "Quillmere ferries, December",
      createdAt: LOADED_AT,
      updatedAt: LOADED_AT,
      format: "csv",
      counts: { total: 1, reviewed: 0, good: 0, bad: 0, parked: 0, commented: 0 },
    },
    corpus: {
      sessionId: "ferry",
      items: [{ id: "i1", n: 1, prompt: "Does the 9:40 run on Sunday?", response: "Yes, every day." }],
      conversations: {},
      warnings: [],
    },
    state: initialReviewState("ferry"),
  };
}

/** The session as one tab holds it after a label made at `at`. */
function labelled(session: Session, verdict: "good" | "bad", at: string): Session {
  return {
    ...session,
    meta: { ...session.meta, updatedAt: at },
    state: { ...session.state, reviews: { i1: { verdict, tags: [], comments: [], reviewedAt: at } } },
  };
}

describe("createSessionSaver", () => {
  it("writes one change after another from the same tab", async () => {
    const store = createMemoryStore();
    const session = ferrySession();
    await store.create(session);
    const saver = createSessionSaver(store, LOADED_AT);

    await saver.save(labelled(session, "bad", "2026-12-01T09:01:00.000Z"));
    await saver.save(labelled(session, "good", "2026-12-01T09:02:00.000Z"));

    expect((await store.load("ferry"))?.state.reviews.i1?.verdict).toBe("good");
  });

  it("does not take a write that is still under way for another tab's", async () => {
    const store = createMemoryStore();
    const session = ferrySession();
    await store.create(session);
    const saver = createSessionSaver(store, LOADED_AT);

    await Promise.all([
      saver.save(labelled(session, "bad", "2026-12-01T09:01:00.000Z")),
      saver.save(labelled(session, "good", "2026-12-01T09:02:00.000Z")),
    ]);

    expect((await store.load("ferry"))?.state.reviews.i1?.verdict).toBe("good");
    expect(saver.conflicted).toBe(false);
  });

  it("refuses to write over a change another tab saved since this tab loaded", async () => {
    const store = createMemoryStore();
    const session = ferrySession();
    await store.create(session);
    const tabA = createSessionSaver(store, LOADED_AT);
    const tabB = createSessionSaver(store, LOADED_AT);

    await tabB.save(labelled(session, "bad", "2026-12-01T09:01:00.000Z"));
    await expect(tabA.save(labelled(session, "good", "2026-12-01T09:02:00.000Z"))).rejects.toThrow(
      CHANGED_ELSEWHERE,
    );

    expect((await store.load("ferry"))?.state.reviews.i1?.verdict).toBe("bad");
    expect(tabA.conflicted).toBe(true);
  });

  it("writes nothing more once it has found another tab's change", async () => {
    const store = createMemoryStore();
    const session = ferrySession();
    await store.create(session);
    const tabA = createSessionSaver(store, LOADED_AT);

    await createSessionSaver(store, LOADED_AT).save(labelled(session, "bad", "2026-12-01T09:01:00.000Z"));
    await tabA.save(labelled(session, "good", "2026-12-01T09:02:00.000Z")).catch(() => undefined);
    await expect(tabA.save(labelled(session, "good", "2026-12-01T09:03:00.000Z"))).rejects.toThrow(
      CHANGED_ELSEWHERE,
    );

    expect((await store.load("ferry"))?.state.reviews.i1?.verdict).toBe("bad");
  });
});
