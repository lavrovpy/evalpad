import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { createIdbStore } from "./idbStore";
import { describeSessionStore, makeSession } from "./storeContract";

describeSessionStore("idbStore", () => createIdbStore(new IDBFactory()));

describe("idbStore persistence", () => {
  it("keeps saved review state for a second store on the same database (undo survives a reload)", async () => {
    const factory = new IDBFactory();
    const session = makeSession("a", "2026-12-01T10:00:00.000Z");
    const itemId = session.corpus.items[0]?.id ?? "";
    await createIdbStore(factory).create(session);

    const state = {
      ...session.state,
      reviews: { [itemId]: { verdict: "bad" as const, tags: [], comments: [] } },
      undo: [
        {
          label: "Marked #1 bad",
          at: "2026-12-01T11:00:00.000Z",
          before: { reviews: { [itemId]: null } },
          after: { reviews: { [itemId]: { verdict: "bad" as const, tags: [], comments: [] } } },
          itemId,
        },
      ],
    };
    await createIdbStore(factory).saveState(session.meta, state);

    const reopened = await createIdbStore(factory).load("a");
    expect(reopened?.state).toEqual(state);
  });

  it("keeps sessions in separate databases when the names differ", async () => {
    const factory = new IDBFactory();
    await createIdbStore(factory, "one").create(makeSession("a", "2026-12-01T10:00:00.000Z"));
    expect(await createIdbStore(factory, "two").list()).toEqual([]);
  });

  it("returns null when a session is missing one of its three parts", async () => {
    const factory = new IDBFactory();
    const store = createIdbStore(factory);
    await store.create(makeSession("a", "2026-12-01T10:00:00.000Z"));

    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open("evalpad", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error("open failed"));
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("corpus", "readwrite");
      tx.objectStore("corpus").delete("a");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error("delete failed"));
    });
    db.close();

    expect(await store.load("a")).toBeNull();
  });

  it("rejects with an Error that says what failed when the database cannot be opened", async () => {
    const broken = {
      open() {
        throw new Error("blocked by browser settings");
      },
    } as unknown as IDBFactory;
    await expect(createIdbStore(broken).list()).rejects.toThrow(/open|database/i);
  });
});
