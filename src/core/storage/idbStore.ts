// The browser's SessionStore. Three object stores keep a label change from rewriting the
// chat text: saveState touches meta and state only. Requests are wrapped in promises by hand.

import { SessionChangedError, type Corpus, type Session, type SessionMeta, type SessionStore } from "../../contracts/session";
import type { ReviewState } from "../../contracts/review";
import { APP_NAME } from "../../brand";

const DB_VERSION = 1;

type StoreName = "meta" | "corpus" | "state";

function requestResult<T>(request: IDBRequest<T>, what: string): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(new Error(`${what} failed: ${request.error?.message ?? "unknown error"}`));
  });
}

function transactionDone(tx: IDBTransaction, what: string): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(new Error(`${what} failed: ${tx.error?.message ?? "unknown error"}`));
    tx.onabort = () =>
      reject(new Error(`${what} was aborted: ${tx.error?.message ?? "unknown reason"}`));
  });
}

export function createIdbStore(factory?: IDBFactory, dbName: string = APP_NAME): SessionStore {
  let connection: Promise<IDBDatabase> | undefined;

  function open(): Promise<IDBDatabase> {
    if (connection) return connection;
    const attempt = new Promise<IDBDatabase>((resolve, reject) => {
      const idb = factory ?? globalThis.indexedDB;
      let request: IDBOpenDBRequest;
      try {
        request = idb.open(dbName, DB_VERSION);
      } catch (error) {
        reject(new Error(`Could not open the database: ${error instanceof Error ? error.message : String(error)}`));
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("meta", { keyPath: "id" });
        db.createObjectStore("corpus", { keyPath: "sessionId" });
        db.createObjectStore("state", { keyPath: "sessionId" });
      };
      request.onsuccess = () => {
        const db = request.result;
        // Another tab upgrading or deleting the database needs this connection closed.
        db.onversionchange = () => {
          db.close();
          connection = undefined;
        };
        resolve(db);
      };
      request.onerror = () =>
        reject(new Error(`Could not open the database: ${request.error?.message ?? "unknown error"}`));
      request.onblocked = () => reject(new Error("Could not open the database: another tab is blocking it."));
    });
    // A failed open must not be cached, or every later call would fail the same way.
    attempt.catch(() => {
      connection = undefined;
    });
    connection = attempt;
    return attempt;
  }

  async function begin(stores: StoreName[], mode: IDBTransactionMode): Promise<IDBTransaction> {
    const db = await open();
    return db.transaction(stores, mode);
  }

  return {
    async list() {
      const tx = await begin(["meta"], "readonly");
      const metas = await requestResult<SessionMeta[]>(tx.objectStore("meta").getAll(), "Listing sessions");
      return metas.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    async load(id) {
      const tx = await begin(["meta", "corpus", "state"], "readonly");
      const [meta, corpus, state] = await Promise.all([
        requestResult<SessionMeta | undefined>(tx.objectStore("meta").get(id), "Loading session"),
        requestResult<Corpus | undefined>(tx.objectStore("corpus").get(id), "Loading session"),
        requestResult<ReviewState | undefined>(tx.objectStore("state").get(id), "Loading session"),
      ]);
      if (!meta || !corpus || !state) return null;
      const session: Session = { meta, corpus, state };
      return session;
    },

    async create(session) {
      const tx = await begin(["meta", "corpus", "state"], "readwrite");
      const done = transactionDone(tx, "Saving the session");
      tx.objectStore("meta").put(session.meta);
      tx.objectStore("corpus").put(session.corpus);
      tx.objectStore("state").put(session.state);
      await done;
    },

    async saveState(meta, state, expectedUpdatedAt) {
      const tx = await begin(["meta", "state"], "readwrite");
      const done = transactionDone(tx, "Saving review state");
      const existing = await requestResult<SessionMeta | undefined>(
        tx.objectStore("meta").get(meta.id),
        "Saving review state",
      );
      if (!existing) {
        tx.abort();
        await done.catch(() => undefined);
        throw new Error(`Cannot save state: no session "${meta.id}".`);
      }
      // Checked in the same transaction as the write, so no other tab's write can land between.
      if (expectedUpdatedAt !== undefined && existing.updatedAt !== expectedUpdatedAt) {
        tx.abort();
        await done.catch(() => undefined);
        throw new SessionChangedError(meta.id);
      }
      tx.objectStore("meta").put(meta);
      tx.objectStore("state").put(state);
      await done;
    },

    async remove(id) {
      const tx = await begin(["meta", "corpus", "state"], "readwrite");
      const done = transactionDone(tx, "Removing the session");
      tx.objectStore("meta").delete(id);
      tx.objectStore("corpus").delete(id);
      tx.objectStore("state").delete(id);
      await done;
    },
  };
}
