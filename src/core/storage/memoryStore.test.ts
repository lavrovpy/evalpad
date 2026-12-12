import { describe, expect, it } from "vitest";
import { createMemoryStore } from "./memoryStore";
import { describeSessionStore, makeSession } from "./storeContract";

describeSessionStore("memoryStore", createMemoryStore);

describe("memoryStore isolation", () => {
  it("is not changed by a caller mutating the session it passed to create", async () => {
    const store = createMemoryStore();
    const session = makeSession("a", "2026-12-01T10:00:00.000Z");
    await store.create(session);
    session.meta.name = "mutated";
    session.corpus.items.length = 0;
    const loaded = await store.load("a");
    expect(loaded?.meta.name).toBe("Session a");
    expect(loaded?.corpus.items).toHaveLength(2);
  });

  it("is not changed by a caller mutating what load returned", async () => {
    const store = createMemoryStore();
    await store.create(makeSession("a", "2026-12-01T10:00:00.000Z"));
    const first = await store.load("a");
    if (!first) throw new Error("expected a session");
    first.state.tags.push({ id: "t", name: "x", createdAt: "2026-12-01T10:00:00.000Z" });
    first.corpus.items.length = 0;
    const second = await store.load("a");
    expect(second?.state.tags).toEqual([]);
    expect(second?.corpus.items).toHaveLength(2);
  });

  it("is not changed by a caller mutating a listed meta, or the state it saved", async () => {
    const store = createMemoryStore();
    const session = makeSession("a", "2026-12-01T10:00:00.000Z");
    await store.create(session);
    const [meta] = await store.list();
    if (meta) meta.name = "mutated";
    expect((await store.list())[0]?.name).toBe("Session a");

    const state = { ...session.state, target: "prompt v1" };
    await store.saveState(session.meta, state);
    state.target = "changed after save";
    expect((await store.load("a"))?.state.target).toBe("prompt v1");
  });
});
